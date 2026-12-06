import { QueryClientProvider } from '@tanstack/react-query'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  deleteNote,
  deleteTopic,
  getNote,
  moveNote,
  moveTopic,
  requestNoteAnalysis,
  requestRecommendationJob,
  sendRecommendationFeedback,
  streamRecommendationChat,
  updateNote,
  updateTopic,
  type RecommendationChatEvent,
} from '../../api'
import {
  createTutorialState,
  TUTORIAL_NOTE_IDS,
  TUTORIAL_RECOMMENDATION_IDS,
  TUTORIAL_TOPIC_IDS,
  TUTORIAL_CARDS,
  TUTORIAL_CHAT_ANSWER,
  type TutorialState,
} from './tutorialData'
import { EXAMPLE } from '../landing/content'
import {
  useCancelConversion,
  useConfirmConversion,
  useCreateNoteLink,
  useCreateTopic,
  useCreateUntitledNote,
  useDeleteAccount,
  useDeleteExampleNotes,
  useDeleteNote,
  useDeleteNoteLink,
  useDeleteTopic,
  useDismissReminderKeyword,
  useExportAccountNotes,
  useFinishNoteLinkSync,
  useImportNote,
  useInstallExampleNotes,
  useMoveNote,
  useMoveTopic,
  useRecordReminderEvent,
  useRenameTopic,
  useRequestAnalysisBatch,
  useRequestNoteAnalysis,
  useSendNoteLinkSyncFiles,
  useSetDeveloperFeature,
  useSetTopicColor,
  useSetTopicTerm,
  useStartConversionFromFile,
  useStartNoteLinkSync,
  useSwapTopicOrder,
} from '../../data/queries'
import { insertedKnowledgeMarkdown } from '../../lib/insertedKnowledge'
import { createTutorialQueryClient } from './tutorialQueryClient'
import { createTutorialTransport } from './tutorialTransport'
import type { TutorialEvent } from './types'

let fetchMock: ReturnType<typeof vi.fn>
let state: TutorialState
let events: TutorialEvent[]
let unregister: () => void

beforeEach(() => {
  vi.stubEnv('VITE_API_BASE_URL', 'http://api.test/api')
  fetchMock = vi.fn(async () => new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', fetchMock)
  state = createTutorialState()
  events = []
  unregister = createTutorialTransport(state, (e) => events.push(e)).register()
})

afterEach(() => {
  unregister()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

async function readChat(gen: AsyncGenerator<RecommendationChatEvent>) {
  const out: RecommendationChatEvent[] = []
  for await (const e of gen) out.push(e)
  return out
}

describe('튜토리얼 가로채기', () => {
  it('튜토리얼이 쓰는 모든 쓰기 경로가 전역 fetch를 한 번도 부르지 않는다', async () => {
    const noteId = TUTORIAL_NOTE_IDS.bufferPool
    const before = state.notes.get(noteId)!
    const saved = await updateNote(noteId, {
      title: before.title,
      body: `${before.body}\n\n${EXAMPLE.conclusion}`,
      version: before.version,
    })
    expect(saved.version).toBe(before.version + 1)
    expect(state.notes.get(noteId)!.body).toContain(EXAMPLE.conclusion)

    const card = TUTORIAL_RECOMMENDATION_IDS['buffer-cache']
    await sendRecommendationFeedback(card, 'understood')
    await sendRecommendationFeedback(TUTORIAL_RECOMMENDATION_IDS['row-major'], 'confused')

    const chat = await readChat(
      streamRecommendationChat(TUTORIAL_RECOMMENDATION_IDS['row-major'], {
        messages: [{ role: 'user', content: '무슨 뜻인가요?' }],
      }),
    )
    const text = chat.flatMap((e) => (e.type === 'delta' ? [e.text] : [])).join('')
    expect(text).toBe(TUTORIAL_CHAT_ANSWER)
    expect(chat.at(-1)?.type).toBe('done')

    const job = await requestRecommendationJob(TUTORIAL_NOTE_IDS.array2d)
    expect(job.status).toBe('completed')
    expect(job.recommendations.map((r) => r.id)).toEqual([TUTORIAL_RECOMMENDATION_IDS['row-major']])

    const topic = await updateTopic(TUTORIAL_TOPIC_IDS.os, { colorSlot: 5 })
    expect(topic.colorSlot).toBe(5)
    expect(await getNote(noteId)).toMatchObject({ version: saved.version })

    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('저장 뒤 온 이해함은 카드 넣기로, 이해가 안 됨과 챗봇은 한 번만 알린다', async () => {
    const r = TUTORIAL_RECOMMENDATION_IDS['row-major']
    await sendRecommendationFeedback(r, 'confused')
    await readChat(streamRecommendationChat(r, { messages: [{ role: 'user', content: '?' }] }))
    expect(events).toEqual([{ kind: 'confused-chat-opened', card: 'row-major' }])

    const note = state.notes.get(TUTORIAL_NOTE_IDS.bufferPool)!
    // 결론 없이 저장한 뒤의 '이해함'은 넣기가 아니다
    await updateNote(note.id, { title: note.title, body: note.body, version: note.version })
    await sendRecommendationFeedback(TUTORIAL_RECOMMENDATION_IDS['buffer-cache'], 'understood')
    expect(events.at(-1)).toEqual({ kind: 'card-answered', card: 'buffer-cache' })
    await updateNote(note.id, {
      title: note.title,
      // 실제 넣기처럼 카드 블록으로 넣는다 (결론의 O_DIRECT가 O\\_DIRECT로 이스케이프된다)
      body: `${note.body}\n\n${insertedKnowledgeMarkdown(TUTORIAL_CARDS[0]!.recommendation)}`,
      version: note.version + 1,
    })
    await sendRecommendationFeedback(TUTORIAL_RECOMMENDATION_IDS['buffer-cache'], 'understood')
    expect(events.at(-1)).toEqual({ kind: 'card-inserted', card: 'buffer-cache' })
  })

  it('저장 없이 누른 이해함·알고 있던 내용 버튼은 카드 넣기가 아니라 답으로 알린다', async () => {
    await sendRecommendationFeedback(TUTORIAL_RECOMMENDATION_IDS['row-major'], 'known')
    await sendRecommendationFeedback(TUTORIAL_RECOMMENDATION_IDS['buffer-cache'], 'understood')
    expect(events).toEqual([
      { kind: 'card-answered', card: 'row-major' },
      { kind: 'card-answered', card: 'buffer-cache' },
    ])
    expect(state.answers.get(TUTORIAL_RECOMMENDATION_IDS['buffer-cache'])?.action).toBe(
      'understood',
    )
  })

  it('튜토리얼 id가 없는 요청은 그대로 서버로 보낸다', async () => {
    await sendRecommendationFeedback('8a1d2f60-3c4b-4d8e-9f10-2b3c4d5e6f70', 'known')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0]![0])).toBe(
      'http://api.test/api/recommendations/8a1d2f60-3c4b-4d8e-9f10-2b3c4d5e6f70/feedback',
    )
    unregister()
    await sendRecommendationFeedback('8a1d2f60-3c4b-4d8e-9f10-2b3c4d5e6f70', 'known')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('닫은 뒤 남은 예시 요청(닫을 때의 저장, 추천 트리거)은 서버로 나가지 않고 404로 끝난다', async () => {
    unregister()
    const note = state.notes.get(TUTORIAL_NOTE_IDS.bufferPool)!
    await expect(
      updateNote(note.id, { title: note.title, body: `${note.body}가`, version: note.version }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(requestRecommendationJob(note.id)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(
      sendRecommendationFeedback(TUTORIAL_RECOMMENDATION_IDS['buffer-cache'], 'known'),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(fetchMock).not.toHaveBeenCalled()
    // 닫힌 작업 공간의 상태는 바뀌지 않는다
    expect(state.notes.get(note.id)).toBe(note)
    expect(events).toEqual([])
    // 다시 열면 새 작업 공간이 맡는다
    const reopened = createTutorialState()
    const again = createTutorialTransport(reopened, () => {}).register()
    await updateNote(note.id, { title: note.title, body: `${note.body}가`, version: note.version })
    expect(reopened.notes.get(note.id)!.version).toBe(note.version + 1)
    again()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('챗봇 답은 중지(signal)하면 남은 조각을 보내지 않고 끊는다', async () => {
    const controller = new AbortController()
    const out: RecommendationChatEvent[] = []
    const r = TUTORIAL_RECOMMENDATION_IDS['row-major']
    const reading = (async () => {
      for await (const e of streamRecommendationChat(
        r,
        { messages: [{ role: 'user', content: '?' }] },
        controller.signal,
      )) {
        out.push(e)
        if (e.type === 'delta') controller.abort()
      }
    })()
    await expect(reading).rejects.toMatchObject({ name: 'AbortError' })
    const deltas = out.filter((e) => e.type === 'delta')
    expect(deltas).toHaveLength(1)
    expect(out.some((e) => e.type === 'done')).toBe(false)
  })
})

// src/api/*.ts의 GET이 아닌 호출 가운데 경로에 튜토리얼 id가 드는 것은 전부 가로채기가 맡아 서버로 나가지 않는다.
// 호출: notes(PUT·DELETE, /topic PUT, /analysis POST, /recommendation-jobs POST), topics(PATCH·DELETE, /parent PUT),
// recommendations(/feedback·/chat POST). 위 첫 테스트가 저장·추천 답·챗봇·추천 요청·주제 고치기를 이미 본다
describe('튜토리얼 id가 경로에 든 나머지 쓰기', () => {
  it('노트 지우기·옮기기·분석 요청과 주제 지우기·옮기기도 fetch를 부르지 않는다', async () => {
    await deleteNote(TUTORIAL_NOTE_IDS.bufferPool)
    await moveNote(TUTORIAL_NOTE_IDS.bufferPool, null)
    await requestNoteAnalysis(TUTORIAL_NOTE_IDS.bufferPool).catch(() => undefined)
    await deleteTopic(TUTORIAL_TOPIC_IDS.os)
    await moveTopic(TUTORIAL_TOPIC_IDS.os, null).catch(() => undefined)
    expect(fetchMock).not.toHaveBeenCalled()
    // 지운 것처럼 보이지 않고 상태도 그대로다 (튜토리얼 안에서 한 일은 저장되지 않는다)
    expect(state.notes.has(TUTORIAL_NOTE_IDS.bufferPool)).toBe(true)
    expect(state.topics.some((t) => t.id === TUTORIAL_TOPIC_IDS.os)).toBe(true)
  })
})

// --- 경로에 튜토리얼 id가 없는 쓰기 ---
// POST /topics, PUT /topics/order, POST /notes, POST /account/delete 등은 가로채기가 보지 않는다.
// 예시 작업 공간에서는 모두 useMutation을 거치고, 튜토리얼 QueryClient가 mutationFn을 대신해 요청을 만들지 않는다.
// 아래는 실제 훅을 튜토리얼 QueryClient 안에서 그려 받은 mutate를 불러 본다 (useMutation이 쓰는 길 그대로).
// 화면에서는 이 동작을 여는 단추·메뉴도 누를 수 없게 해 두었다 (ExampleWorkspace, isTutorialBlockedControl)

type Mutate = (variables: unknown) => void

/** 예시 작업 공간에서 쓰기를 여는 훅. 이름 → 그 훅의 mutate */
function renderMutations(): Record<string, Mutate> {
  const qc = createTutorialQueryClient(createTutorialState())
  let out: Record<string, Mutate> = {}
  function Probe({ report }: { report: (found: Record<string, Mutate>) => void }) {
    const hooks: Record<string, { mutate: unknown }> = {
      useCreateTopic: useCreateTopic(),
      useSwapTopicOrder: useSwapTopicOrder(),
      useImportNote: useImportNote(),
      useDeleteAccount: useDeleteAccount(() => {}),
      useExportAccountNotes: useExportAccountNotes(),
      useCreateUntitledNote: useCreateUntitledNote(),
      useRenameTopic: useRenameTopic(),
      useSetTopicColor: useSetTopicColor(),
      useSetTopicTerm: useSetTopicTerm(),
      useMoveTopic: useMoveTopic(),
      useDeleteTopic: useDeleteTopic(),
      useMoveNote: useMoveNote(),
      useDeleteNote: useDeleteNote(),
      useRequestNoteAnalysis: useRequestNoteAnalysis(TUTORIAL_NOTE_IDS.bufferPool),
      useRequestAnalysisBatch: useRequestAnalysisBatch(),
      useInstallExampleNotes: useInstallExampleNotes(),
      useDeleteExampleNotes: useDeleteExampleNotes(),
      useCreateNoteLink: useCreateNoteLink(),
      useDeleteNoteLink: useDeleteNoteLink(),
      useStartNoteLinkSync: useStartNoteLinkSync(),
      useSendNoteLinkSyncFiles: useSendNoteLinkSyncFiles(),
      useFinishNoteLinkSync: useFinishNoteLinkSync(),
      useStartConversionFromFile: useStartConversionFromFile(),
      useConfirmConversion: useConfirmConversion(),
      useCancelConversion: useCancelConversion(),
      useSetDeveloperFeature: useSetDeveloperFeature('user-1'),
      useDismissReminderKeyword: useDismissReminderKeyword(),
      useRecordReminderEvent: useRecordReminderEvent(),
    }
    report(
      Object.fromEntries(
        Object.entries(hooks).map(([name, hook]) => [name, hook.mutate as Mutate]),
      ),
    )
    return null
  }
  renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: qc },
      createElement(Probe, {
        report: (found) => {
          out = found
        },
      }),
    ),
  )
  return out
}

/** 각 훅에 넣어 볼 값. 원래 mutationFn이 돌았다면 실제 서버로 나갔을 요청이다 */
const SAMPLE_VARIABLES: Record<string, unknown> = {
  useCreateTopic: { name: '새 주제' },
  useSwapTopicOrder: { topic: { id: TUTORIAL_TOPIC_IDS.os, parentId: null }, direction: 'up' },
  useImportNote: { title: '가져온 노트', topicId: null, body: '본문' },
  useDeleteAccount: 'DELETE',
  useExportAccountNotes: { includeLinked: false },
  useCreateUntitledNote: null,
}

describe('경로에 튜토리얼 id가 없는 쓰기', () => {
  it.each([
    ['POST /topics (사이드바 새 주제·하위 주제)', 'useCreateTopic'],
    ['PUT /topics/order (주제 순서 바꾸기)', 'useSwapTopicOrder'],
    ['POST /notes (사이드바 가져오기)', 'useImportNote'],
    ['POST /account/delete (계정 메뉴 탈퇴)', 'useDeleteAccount'],
    ['GET /account/export (계정 메뉴 내보내기)', 'useExportAccountNotes'],
    ['POST /notes (새 노트)', 'useCreateUntitledNote'],
  ])('%s: 훅이 요청을 만들지 않는다', async (_name, hook) => {
    const mutations = renderMutations()
    mutations[hook]!(SAMPLE_VARIABLES[hook])
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('예시 작업 공간에서 닿는 쓰기 훅 모두 요청을 만들지 않는다', async () => {
    const mutations = renderMutations()
    for (const mutate of Object.values(mutations)) mutate({})
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

// --- src/api의 GET이 아닌 호출 전부 ---

type Route =
  /** 경로에 튜토리얼 id가 들어 가로채기가 메모리에서 답한다 */
  | { how: 'intercepted' }
  /** useMutation으로만 부르고, 튜토리얼 QueryClient가 mutationFn을 대신한다 */
  | { how: 'mutation'; hooks: string[] }
  /** 예시 작업 공간에서 부르는 화면이 없다 */
  | { how: 'unreachable'; why: string }

/** 함수 이름과 방법 → 튜토리얼에서 어떻게 막히는지. src/api에 쓰기가 늘면 여기에 넣어야 아래 시험이 통과한다 */
const NON_GET_CALLS: Record<string, Route> = {
  'deleteAccount POST': { how: 'mutation', hooks: ['useDeleteAccount'] },
  'requestAnalysisBatch POST': { how: 'mutation', hooks: ['useRequestAnalysisBatch'] },
  'devLogin POST': { how: 'unreachable', why: '로그인 화면에서만 부른다' },
  'logout POST': {
    how: 'unreachable',
    why: 'AuthGate의 logout에서만 부른다. 예시 작업 공간의 AuthContext는 logout이 아무것도 하지 않는다',
  },
  'refreshSession POST': {
    how: 'unreachable',
    why: '401을 받을 때만 부른다. 튜토리얼 응답에는 401이 없다',
  },
  'uploadSourceFile POST': { how: 'mutation', hooks: ['useStartConversionFromFile'] },
  'startConversion POST': { how: 'mutation', hooks: ['useStartConversionFromFile'] },
  'deleteSourceFile DELETE': {
    how: 'unreachable',
    why: 'PDF 가져오기 창이 올린 파일의 id로만 부르는데, 올리기(mutation)가 일어나지 않고 가져오기 단추도 막혀 있다',
  },
  'cancelConversion DELETE': { how: 'mutation', hooks: ['useCancelConversion'] },
  'confirmConversion POST': { how: 'mutation', hooks: ['useConfirmConversion'] },
  'installExampleNotes POST': { how: 'mutation', hooks: ['useInstallExampleNotes'] },
  'deleteExampleNotes DELETE': { how: 'mutation', hooks: ['useDeleteExampleNotes'] },
  'setDeveloperFeature PUT': { how: 'mutation', hooks: ['useSetDeveloperFeature'] },
  'requestNoteAnalysis POST': { how: 'intercepted' },
  'createNoteLink POST': { how: 'mutation', hooks: ['useCreateNoteLink'] },
  'deleteNoteLink DELETE': { how: 'mutation', hooks: ['useDeleteNoteLink'] },
  'startNoteLinkSync POST': {
    how: 'unreachable',
    why: '폴더 연결 창에서 직접 부르지만, 튜토리얼 features는 folderLinkEnabled가 없어 그 창의 입구가 없다',
  },
  'sendNoteLinkSyncFiles POST': {
    how: 'unreachable',
    why: '폴더 연결 창에서만 부른다 (folderLinkEnabled 꺼짐)',
  },
  'finishNoteLinkSync POST': {
    how: 'unreachable',
    why: '폴더 연결 창에서만 부른다 (folderLinkEnabled 꺼짐)',
  },
  'createNote POST': { how: 'mutation', hooks: ['useImportNote', 'useCreateUntitledNote'] },
  'updateNote PUT': { how: 'intercepted' },
  'deleteNote DELETE': { how: 'intercepted' },
  'moveNote PUT': { how: 'intercepted' },
  'decideConsent POST': { how: 'unreachable', why: 'OAuth 동의 화면에서만 부른다' },
  'requestRecommendationJob POST': { how: 'intercepted' },
  'sendRecommendationFeedback POST': { how: 'intercepted' },
  'streamRecommendationChat POST': { how: 'intercepted' },
  'dismissReminderKeyword POST': { how: 'mutation', hooks: ['useDismissReminderKeyword'] },
  'recordReminderEvent POST': { how: 'mutation', hooks: ['useRecordReminderEvent'] },
  'createTopic POST': { how: 'mutation', hooks: ['useCreateTopic'] },
  'updateTopic PATCH': { how: 'intercepted' },
  'reorderTopics PUT': { how: 'mutation', hooks: ['useSwapTopicOrder'] },
  'moveTopic PUT': { how: 'intercepted' },
  'deleteTopic DELETE': { how: 'intercepted' },
}

/** src/api/*.ts에서 GET이 아닌 request·openStream 호출을 감싼 export 함수 이름과 방법 */
function scanNonGetCalls(): string[] {
  const files = import.meta.glob<string>(
    ['../../api/*.ts', '!../../api/*.test.ts', '!../../api/schema.gen.ts'],
    { query: '?raw', import: 'default', eager: true },
  )
  const found: string[] = []
  for (const [file, src] of Object.entries(files)) {
    for (const m of src.matchAll(
      /(?:request(?:<[^>]*>)?|openStream)\(\s*'(POST|PUT|PATCH|DELETE)'/g,
    )) {
      const fns = [...src.slice(0, m.index).matchAll(/export (?:async )?function\*?\s+(\w+)/g)]
      found.push(`${fns.at(-1)?.[1] ?? file} ${m[1]}`)
    }
  }
  return found.sort()
}

describe('src/api의 GET이 아닌 호출 분류', () => {
  it('빠진 것도 남는 것도 없다', () => {
    expect(scanNonGetCalls()).toEqual(Object.keys(NON_GET_CALLS).sort())
  })

  it('mutation으로 막힌다고 적은 훅은 모두 요청을 만들지 않는 훅 목록에 있다', () => {
    const mutations = renderMutations()
    for (const route of Object.values(NON_GET_CALLS)) {
      if (route.how === 'mutation')
        for (const hook of route.hooks) expect(mutations).toHaveProperty(hook)
    }
  })

  it('가로챈다고 적은 호출은 튜토리얼 id로 불러도 fetch를 부르지 않는다', async () => {
    const note = TUTORIAL_NOTE_IDS.locality
    const topic = TUTORIAL_TOPIC_IDS.architecture
    const card = TUTORIAL_RECOMMENDATION_IDS['row-major']
    const calls: Record<string, () => Promise<unknown>> = {
      'requestNoteAnalysis POST': () => requestNoteAnalysis(note),
      'updateNote PUT': () => updateNote(note, { title: '공간 지역성', body: '본문', version: 1 }),
      'deleteNote DELETE': () => deleteNote(note),
      'moveNote PUT': () => moveNote(note, null),
      'requestRecommendationJob POST': () => requestRecommendationJob(note),
      'sendRecommendationFeedback POST': () => sendRecommendationFeedback(card, 'known'),
      'streamRecommendationChat POST': async () => {
        for await (const e of streamRecommendationChat(card, { messages: [] })) void e
      },
      'updateTopic PATCH': () => updateTopic(topic, { name: '컴퓨터구조' }),
      'moveTopic PUT': () => moveTopic(topic, null),
      'deleteTopic DELETE': () => deleteTopic(topic),
    }
    const intercepted = Object.entries(NON_GET_CALLS)
      .filter(([, r]) => r.how === 'intercepted')
      .map(([k]) => k)
    expect(Object.keys(calls).sort()).toEqual(intercepted.sort())
    for (const call of Object.values(calls)) await call().catch(() => undefined)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
