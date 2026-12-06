// 예시 작업 공간의 쓰기 요청을 메모리에서 답한다 (src/api/client.ts의 가로채기).
// 경로에 튜토리얼 id가 든 요청만 맡고, 나머지(아래에 깔린 실제 앱의 요청)는 그대로 fetch로 보낸다.
// 처리기는 처음 열 때 한 번 등록하고 풀지 않는다. 닫힌 뒤에 남은 예시 요청(닫을 때의 저장, 추천 타이머)은 404로 답한다.
// 사용자가 한 동작 중 요청으로만 알 수 있는 것(카드 넣기, 답, 이해가 안 됨)은 여기서 TutorialEvent로 알린다.
import {
  registerRequestInterceptor,
  type InterceptedRequest,
  type RequestInterceptor,
} from '../../api/client'
import type { Note, NoteUpdate, RecommendationJob, Topic, TopicUpdate } from '../../api'
import { escapeMarkdown } from '../../lib/insertedKnowledge'
import type { RecommendationAnswer } from '../../lib/recommendations'
import {
  hasTutorialId,
  recommendationsForNote,
  TUTORIAL_CHAT_ANSWER,
  TUTORIAL_ID_PREFIX,
  tutorialCardOf,
  TUTORIAL_CARDS,
  type TutorialState,
} from './tutorialData'
import type { TutorialCardId, TutorialEvent } from './types'

export interface TutorialTransport {
  /** client.ts에 등록할 처리기 */
  intercept: RequestInterceptor
  /** 이 작업 공간이 튜토리얼 요청을 맡게 하고, 그만 맡게 하는 함수를 돌려준다 (그 뒤의 튜토리얼 요청은 404) */
  register: () => () => void
}

const json = (status: number, body: unknown) =>
  Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  )

const noContent = () => Promise.resolve(new Response(null, { status: 204 }))

const notFound = () =>
  json(404, { error: { code: 'NOT_FOUND', message: '찾을 수 없습니다.', details: {} } })

/**
 * 미리 써 둔 답을 SSE 모양으로. 글자를 몇 조각으로 나눠 실제 답처럼 차례로 보인다.
 * 중지·닫기(signal)나 읽는 쪽의 취소가 오면 남은 조각을 보내지 않고 끊는다 (fetch 본문처럼 AbortError로)
 */
function chatStream(signal?: AbortSignal): Response {
  const encoder = new TextEncoder()
  const event = (name: string, data: unknown) =>
    encoder.encode(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`)
  const pieces = TUTORIAL_CHAT_ANSWER.match(/[^ ]+ ?/g) ?? [TUTORIAL_CHAT_ANSWER]
  let stopped = false
  let stop = () => {}
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      stop = () => {
        if (stopped) return
        stopped = true
        controller.error(signal?.reason ?? new DOMException('중지했습니다.', 'AbortError'))
      }
      signal?.addEventListener('abort', stop, { once: true })
      if (signal?.aborted) return stop()
      controller.enqueue(event('start', { conversationId: `${TUTORIAL_ID_PREFIX}chat` }))
      for (const text of pieces) {
        await new Promise((resolve) => setTimeout(resolve, 30))
        if (stopped) return
        controller.enqueue(event('delta', { text }))
      }
      signal?.removeEventListener('abort', stop)
      stopped = true
      controller.enqueue(event('done', { stopReason: 'end_turn' }))
      controller.close()
    },
    cancel() {
      stopped = true
      signal?.removeEventListener('abort', stop)
    },
  })
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
}

/** 본문에 결론이 들었는지. 넣은 블록은 마크다운 특수문자를 이스케이프하므로(O\_DIRECT) 둘 다 본다 */
function hasConclusion(body: string | undefined, conclusion: string): boolean {
  return !!body && (body.includes(conclusion) || body.includes(escapeMarkdown(conclusion)))
}

/** 노트의 추천 작업 id (노트마다 하나) */
const jobIdOf = (noteId: string) => `${TUTORIAL_ID_PREFIX}4${noteId.slice(-11)}`

const segments = (path: string) => path.split('/').filter(Boolean).map(decodeURIComponent)

/**
 * 튜토리얼 상태로 요청에 답하는 처리기를 만든다. emit은 사용자가 한 동작을 알린다.
 * - 카드 넣기: 결론이 든 노트 저장(PUT)이 성공한 뒤 그 카드의 '이해함'이 오면 card-inserted ('이해함' 버튼만 누른 것은 아니다)
 * - 넣기가 아닌 최종 답('이해함'·'알고 있던 내용' 버튼): card-answered (카드가 패널에서 빠진다)
 * - 이해가 안 됨: 그 카드의 confused 답이나 챗봇 요청이 처음 오면 confused-chat-opened
 */
export function createTutorialTransport(
  state: TutorialState,
  emit: (event: TutorialEvent) => void,
): TutorialTransport {
  /** 저장(PUT)이 성공한 노트. '이해함'이 넣기에서 온 것인지 가른다 */
  const savedNotes = new Set<string>()
  const chatOpened = new Set<TutorialCardId>()

  function openChat(card: TutorialCardId) {
    if (chatOpened.has(card)) return
    chatOpened.add(card)
    emit({ kind: 'confused-chat-opened', card })
  }

  function saveNote(noteId: string, input: NoteUpdate) {
    const before = state.notes.get(noteId)
    if (!before) return notFound()
    const saved: Note = {
      ...before,
      title: input.title,
      body: input.body,
      version: before.version + 1,
      updatedAt: new Date().toISOString(),
    }
    state.notes.set(noteId, saved)
    savedNotes.add(noteId)
    return json(200, saved)
  }

  function feedback(recommendationId: string, action: RecommendationAnswer) {
    const card = tutorialCardOf(recommendationId)
    if (!card) return notFound()
    state.answers.set(recommendationId, { action, at: new Date().toISOString() })
    const r = TUTORIAL_CARDS.find((c) => c.card === card)!.recommendation
    // 넣기에서 온 '이해함': 근거 노트 중 하나가 저장됐고 그 본문에 결론이 들어 있다 ('이해함' 버튼만 누른 것과 가른다)
    const inserted = [r.evidenceA.noteId, r.evidenceB.noteId].some(
      (noteId) =>
        savedNotes.has(noteId) && hasConclusion(state.notes.get(noteId)?.body, r.conclusion),
    )
    if (action === 'understood' && inserted) emit({ kind: 'card-inserted', card })
    else if (action === 'understood' || action === 'known') emit({ kind: 'card-answered', card })
    if (action === 'confused') openChat(card)
    return noContent()
  }

  function job(noteId: string): RecommendationJob {
    const now = new Date().toISOString()
    return {
      id: jobIdOf(noteId),
      noteId,
      status: 'completed',
      outcome: 'RECOMMENDED',
      recommendations: recommendationsForNote(state, noteId),
      createdAt: now,
      completedAt: now,
    }
  }

  function updateTopic(topicId: string, input: TopicUpdate) {
    const before = state.topics.find((t) => t.id === topicId)
    if (!before) return notFound()
    const { termYear, term, ...rest } = input
    const updated: Topic = { ...before, ...rest }
    if (termYear !== undefined) {
      if (termYear === null) delete updated.termYear
      else updated.termYear = termYear
    }
    if (term !== undefined) {
      if (term === null) delete updated.term
      else updated.term = term
    }
    state.topics = state.topics.map((t) => (t.id === topicId ? updated : t))
    return json(200, updated)
  }

  function handle({ method, path, body, signal }: InterceptedRequest): Promise<Response> {
    const [head, itemId, sub] = segments(path)
    if (head === 'notes' && itemId) {
      if (sub === undefined && method === 'PUT') return saveNote(itemId, body as NoteUpdate)
      if (sub === undefined && method === 'GET') {
        const note = state.notes.get(itemId)
        return note ? json(200, note) : notFound()
      }
      if (sub === 'recommendation-jobs' && method === 'POST') return json(202, job(itemId))
      if (sub === 'analysis' && method === 'GET') return json(200, null)
      if (sub === 'reminders' && method === 'GET')
        return json(200, { noteVersion: null, items: [] })
    }
    if (head === 'recommendations' && itemId && method === 'POST') {
      if (sub === 'feedback') {
        return feedback(itemId, (body as { action: RecommendationAnswer }).action)
      }
      if (sub === 'chat') {
        const card = tutorialCardOf(itemId)
        if (!card) return notFound()
        openChat(card)
        return Promise.resolve(chatStream(signal))
      }
    }
    if (head === 'recommendation-jobs' && itemId && method === 'GET') {
      const noteId = [...state.notes.keys()].find((n) => jobIdOf(n) === itemId)
      return noteId ? json(200, job(noteId)) : notFound()
    }
    if (head === 'topics' && itemId && sub === undefined && method === 'PATCH') {
      return updateTopic(itemId, body as TopicUpdate)
    }
    // 그 밖의 튜토리얼 요청: 읽기는 없는 것으로, 쓰기는 조용히 받는다 (서버로 보내지 않는다)
    return method === 'GET' ? notFound() : noContent()
  }

  const intercept: RequestInterceptor = (request) =>
    hasTutorialId(request.path) ? handle(request) : null

  return { intercept, register: () => activate(intercept) }
}

/** 지금 열린 예시 작업 공간의 처리기. 닫혀 있으면 null */
let active: RequestInterceptor | null = null

/** client.ts에 남겨 두는 처리기: 튜토리얼 요청은 열린 작업 공간이 맡고, 닫혀 있으면 서버로 보내지 않고 404 */
const interceptTutorialRequests: RequestInterceptor = (request) =>
  hasTutorialId(request.path) ? (active?.(request) ?? notFound()) : null

function activate(intercept: RequestInterceptor): () => void {
  // 등록은 풀지 않는다. 같은 처리기를 다시 등록해도 바뀌는 것은 없다
  registerRequestInterceptor(interceptTutorialRequests)
  active = intercept
  return () => {
    if (active === intercept) active = null
  }
}
