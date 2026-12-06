import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  getNote,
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
  TUTORIAL_CHAT_ANSWER,
  type TutorialState,
} from './tutorialData'
import { EXAMPLE } from '../landing/content'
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
    expect(events).toHaveLength(1)
    await updateNote(note.id, {
      title: note.title,
      body: `${note.body}\n\n${EXAMPLE.conclusion}`,
      version: note.version + 1,
    })
    await sendRecommendationFeedback(TUTORIAL_RECOMMENDATION_IDS['buffer-cache'], 'understood')
    expect(events.at(-1)).toEqual({ kind: 'card-inserted', card: 'buffer-cache' })
  })

  it('저장 없이 누른 이해함 버튼은 카드 넣기로 보지 않는다', async () => {
    await sendRecommendationFeedback(TUTORIAL_RECOMMENDATION_IDS['buffer-cache'], 'understood')
    expect(events).toEqual([])
    expect(state.answers.get(TUTORIAL_RECOMMENDATION_IDS['buffer-cache'])?.action).toBe(
      'understood',
    )
  })

  it('튜토리얼 id가 없는 요청은 그대로 서버로 보내고, 등록을 풀면 튜토리얼 요청도 fetch로 간다', async () => {
    await sendRecommendationFeedback('8a1d2f60-3c4b-4d8e-9f10-2b3c4d5e6f70', 'known')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0]![0])).toBe(
      'http://api.test/api/recommendations/8a1d2f60-3c4b-4d8e-9f10-2b3c4d5e6f70/feedback',
    )
    unregister()
    await sendRecommendationFeedback(TUTORIAL_RECOMMENDATION_IDS['buffer-cache'], 'known')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})
