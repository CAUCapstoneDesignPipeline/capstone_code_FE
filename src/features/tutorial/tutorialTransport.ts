// 예시 작업 공간의 쓰기 요청을 메모리에서 답한다 (src/api/client.ts의 가로채기).
// 경로에 튜토리얼 id가 든 요청만 맡고, 나머지(아래에 깔린 실제 앱의 요청)는 그대로 fetch로 보낸다.
// 사용자가 한 동작 중 요청으로만 알 수 있는 것(카드 넣기, 이해가 안 됨)은 여기서 TutorialEvent로 알린다.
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
  /** 가로채기를 등록하고, 푸는 함수를 돌려준다 */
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

/** 미리 써 둔 답을 SSE 모양으로. 글자를 몇 조각으로 나눠 실제 답처럼 차례로 보인다 */
function chatStream(): Response {
  const encoder = new TextEncoder()
  const event = (name: string, data: unknown) =>
    encoder.encode(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`)
  const pieces = TUTORIAL_CHAT_ANSWER.match(/[^ ]+ ?/g) ?? [TUTORIAL_CHAT_ANSWER]
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      controller.enqueue(event('start', { conversationId: `${TUTORIAL_ID_PREFIX}chat` }))
      for (const text of pieces) {
        await new Promise((resolve) => setTimeout(resolve, 30))
        controller.enqueue(event('delta', { text }))
      }
      controller.enqueue(event('done', { stopReason: 'end_turn' }))
      controller.close()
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

  function handle({ method, path, body }: InterceptedRequest): Promise<Response> {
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
        return Promise.resolve(chatStream())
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

  return { intercept, register: () => registerRequestInterceptor(intercept) }
}
