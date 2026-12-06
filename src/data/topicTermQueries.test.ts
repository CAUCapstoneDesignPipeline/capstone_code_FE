import { MutationObserver, QueryClient } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, updateTopic, type Note, type Topic, type TopicList } from '../api'
import {
  afterNoteMoved,
  afterTopicDeleted,
  afterTopicMoved,
  keys,
  setTopicTermOptions,
  type SetTopicTermInput,
} from './queries'

vi.mock('../api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api')>()),
  updateTopic: vi.fn(),
}))

const update = vi.mocked(updateTopic)

/** 지어낸 주제 둘: 학기를 적지 않은 과목과 하위 주제 */
const subject: Topic = {
  id: 'os',
  parentId: null,
  name: '운영체제',
  sortOrder: 0,
  noteCount: 4,
  colorSlot: 2,
  createdAt: '2026-03-02T00:00:00Z',
}
const child: Topic = { ...subject, id: 'vm', parentId: 'os', name: '가상 메모리', colorSlot: 2 }
const list: TopicList = { topics: [subject, child], unassignedNoteCount: 0 }

describe('수강 학기 저장 (PATCH termYear·term)', () => {
  let qc: QueryClient
  const stale = (key: readonly unknown[]) => qc.getQueryState(key)?.isInvalidated
  const run = (input: SetTopicTermInput) =>
    new MutationObserver(qc, setTopicTermOptions(qc)).mutate(input)
  const cachedSubject = () => qc.getQueryData<TopicList>(keys.topics)!.topics[0]

  beforeEach(() => {
    qc = new QueryClient({ defaultOptions: { mutations: { retry: 3, retryDelay: 0 } } })
    qc.setQueryData(keys.topics, list)
    qc.setQueryData(keys.noteReminders('n1'), { noteId: 'n1', noteVersion: 1, items: [] })
    update.mockReset()
  })

  it('주제 고치기 API에 termYear·term만 보낸다', async () => {
    update.mockResolvedValue({ ...subject, termYear: 2026, term: 'first' })
    await run({ topicId: 'os', update: { termYear: 2026, term: 'first' } })
    expect(update).toHaveBeenCalledWith('os', { termYear: 2026, term: 'first' })
  })

  it('비우기는 둘 다 null로 보낸다', async () => {
    qc.setQueryData(keys.topics, {
      ...list,
      topics: [{ ...subject, termYear: 2025, term: 'second' }, child],
    })
    update.mockResolvedValue(subject)
    await run({ topicId: 'os', update: { termYear: null, term: null } })
    expect(update).toHaveBeenCalledWith('os', { termYear: null, term: null })
    expect(cachedSubject()).not.toHaveProperty('termYear')
  })

  it('보내는 동안 목록 캐시에 미리 반영하고, 성공하면 주제 목록과 알림을 다시 받는다', async () => {
    let resolve: (t: Topic) => void = () => {}
    update.mockReturnValue(new Promise((r) => (resolve = r)))
    const done = run({ topicId: 'os', update: { termYear: 2026, term: 'first' } })
    await vi.waitFor(() => expect(cachedSubject()).toMatchObject({ termYear: 2026, term: 'first' }))
    // 노트 수는 목록 값을 그대로 둔다
    resolve({ ...subject, noteCount: 0, termYear: 2026, term: 'first' })
    await done
    expect(cachedSubject()).toMatchObject({ noteCount: 4, termYear: 2026, term: 'first' })
    expect(stale(keys.topics)).toBe(true)
    expect(stale(keys.noteReminders('n1'))).toBe(true)
  })

  it('실패하면 다시 보내지 않고 목록 캐시를 되돌리며 알림은 다시 받지 않는다', async () => {
    update.mockRejectedValue(new ApiError('VALIDATION_FAILED', '입력 오류', 400))
    await expect(
      run({ topicId: 'os', update: { termYear: 2026, term: 'first' } }),
    ).rejects.toThrow()
    expect(update).toHaveBeenCalledTimes(1)
    expect(qc.getQueryData(keys.topics)).toEqual(list)
    expect(cachedSubject()).not.toHaveProperty('termYear')
    expect(stale(keys.noteReminders('n1'))).toBe(false)
  })
})

describe('주제를 옮기거나 지운 뒤의 알림', () => {
  let qc: QueryClient
  const stale = (key: readonly unknown[]) => qc.getQueryState(key)?.isInvalidated

  beforeEach(() => {
    qc = new QueryClient()
    qc.setQueryData(keys.topics, list)
    qc.setQueryData(keys.noteReminders('n1'), { noteId: 'n1', noteVersion: 1, items: [] })
  })

  it('옮기면 알림을 다시 받는다 (옮긴 주제의 노트는 새 최상위 주제의 학기를 따른다)', async () => {
    await afterTopicMoved(qc)
    expect(stale(keys.noteReminders('n1'))).toBe(true)
  })

  it('지우면 알림을 다시 받는다 (하위 주제가 학기 없는 최상위로 올라온다)', () => {
    afterTopicDeleted(qc, { id: 'os', parentId: null })
    expect(stale(keys.noteReminders('n1'))).toBe(true)
  })

  it('노트를 다른 주제로 옮기면 알림을 다시 받는다 (새 최상위 주제의 학기를 따른다)', () => {
    afterNoteMoved(qc, { id: 'n1', topicId: 'os' } as Note)
    expect(stale(keys.noteReminders('n1'))).toBe(true)
  })
})
