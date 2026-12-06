import { MutationObserver, QueryClient, QueryObserver } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ApiError,
  dismissReminderKeyword,
  listNoteReminders,
  recordReminderEvent,
  type Features,
  type NoteReminders,
} from '../api'
import {
  dismissReminderKeywordOptions,
  keys,
  noteRemindersOptions,
  recordReminderEventOptions,
} from './queries'

vi.mock('../api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api')>()),
  listNoteReminders: vi.fn(),
  dismissReminderKeyword: vi.fn(),
  recordReminderEvent: vi.fn(),
}))

const list = vi.mocked(listNoteReminders)
const dismiss = vi.mocked(dismissReminderKeyword)
const record = vi.mocked(recordReminderEvent)

const ON: Features = {
  reminderEnabled: true,
  graphV2Enabled: false,
  graphV2StarfieldEnabled: false,
  graphV2SandEnabled: false,
}
const OFF: Features = {
  graphV2Enabled: false,
  graphV2StarfieldEnabled: false,
  graphV2SandEnabled: false,
}

/** 지어낸 노트의 알림 하나 */
const cached: NoteReminders = {
  noteId: 'n1',
  noteVersion: 3,
  items: [
    {
      keyword: '캐시 메모리',
      keywordKey: '캐시 메모리',
      startOffset: 0,
      endOffset: 6,
      surface: '캐시 메모리',
      timing: 'earlier',
      source: {
        noteId: 'n0',
        noteTitle: '기억 장치 정리',
        topicId: null,
        topicName: null,
        noteVersion: 1,
        startOffset: 0,
        endOffset: 10,
        quote: '캐시 메모리는 가깝다.',
      },
    },
  ],
}

describe('노트의 전에 배운 내용 알림 조회', () => {
  let qc: QueryClient
  let unsubscribe = () => {}

  beforeEach(() => {
    qc = new QueryClient()
    list.mockReset()
    list.mockResolvedValue({ noteId: 'n1', noteVersion: 3, items: [] })
  })
  afterEach(() => {
    unsubscribe()
    qc.clear()
  })

  const observe = (features: Features | undefined) => {
    const observer = new QueryObserver(qc, noteRemindersOptions('n1', features))
    unsubscribe = observer.subscribe(() => {})
    return observer
  }

  it.each([
    ['플래그 필드가 없으면', OFF],
    ['기능 플래그를 아직 받지 못했으면', undefined],
  ])('%s 요청하지 않는다', (_, features) => {
    const result = observe(features).getCurrentResult()
    expect(list).not.toHaveBeenCalled()
    expect(result.data).toBeUndefined()
  })

  it('꺼져 있으면 앞서 받아 둔 목록이 캐시에 있어도 data로 주지 않는다', async () => {
    qc.setQueryData(keys.noteReminders('n1'), cached)
    const observer = observe(OFF)
    expect(observer.getCurrentResult().data).toBeUndefined()
    await qc.invalidateQueries({ queryKey: keys.reminders })
    expect(list).not.toHaveBeenCalled()
    expect(observer.getCurrentResult().data).toBeUndefined()
  })

  it('세션 중에 꺼지면 같은 관찰자의 data도 바로 사라진다', async () => {
    list.mockResolvedValue(cached)
    const observer = observe(ON)
    await vi.waitFor(() => expect(observer.getCurrentResult().data).toEqual(cached))
    observer.setOptions(noteRemindersOptions('n1', OFF))
    expect(observer.getCurrentResult().data).toBeUndefined()
    expect(list).toHaveBeenCalledTimes(1)
  })

  it('켜져 있으면 노트의 알림을 받는다', async () => {
    list.mockResolvedValue(cached)
    const observer = observe(ON)
    await vi.waitFor(() => expect(observer.getCurrentResult().data).toEqual(cached))
    expect(list).toHaveBeenCalledWith('n1', expect.anything())
  })

  it('노트가 없으면 켜져 있어도 요청하지 않는다', () => {
    const observer = new QueryObserver(qc, noteRemindersOptions(null, ON))
    unsubscribe = observer.subscribe(() => {})
    expect(list).not.toHaveBeenCalled()
  })
})

describe('그만 보기·열람 기록 뒤 다시 받는 것', () => {
  let qc: QueryClient
  const stale = (key: readonly unknown[]) => qc.getQueryState(key)?.isInvalidated
  const dismissRun = (key: string) =>
    new MutationObserver(qc, dismissReminderKeywordOptions(qc)).mutate(key)
  const recordRun = () =>
    new MutationObserver(qc, recordReminderEventOptions(qc)).mutate({
      noteId: 'n1',
      sourceNoteId: 'n0',
      keywordKey: '캐시 메모리',
      type: 'opened',
    })

  beforeEach(() => {
    // 기본값으로 retry를 켜 두어도 다시 보내지 않아야 한다
    qc = new QueryClient({ defaultOptions: { mutations: { retry: 3, retryDelay: 0 } } })
    qc.setQueryData(keys.features, ON)
    qc.setQueryData(keys.noteReminders('n1'), cached)
    dismiss.mockReset()
    record.mockReset()
  })

  it('그만 보기가 성공하면 알림만 다시 받는다', async () => {
    dismiss.mockResolvedValue(undefined)
    await dismissRun('캐시 메모리')
    expect(dismiss).toHaveBeenCalledWith('캐시 메모리')
    expect(stale(keys.noteReminders('n1'))).toBe(true)
    expect(stale(keys.features)).toBe(false)
  })

  it('그만 보기가 404 NOT_FOUND면(플래그가 꺼짐) 기능 플래그와 알림을 다시 받는다', async () => {
    dismiss.mockRejectedValue(new ApiError('NOT_FOUND', 'off', 404))
    await expect(dismissRun('캐시 메모리')).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(dismiss).toHaveBeenCalledTimes(1)
    expect(stale(keys.features)).toBe(true)
    expect(stale(keys.noteReminders('n1'))).toBe(true)
  })

  it('그만 보기가 다른 이유로 실패하면 아무것도 다시 받지 않는다', async () => {
    dismiss.mockRejectedValue(new ApiError('INTERNAL', '실패', 500))
    await expect(dismissRun('캐시 메모리')).rejects.toThrow()
    expect(dismiss).toHaveBeenCalledTimes(1)
    expect(stale(keys.features)).toBe(false)
    expect(stale(keys.noteReminders('n1'))).toBe(false)
  })

  it('열람 기록이 성공하면 아무것도 다시 받지 않는다', async () => {
    record.mockResolvedValue(undefined)
    await recordRun()
    expect(stale(keys.features)).toBe(false)
    expect(stale(keys.noteReminders('n1'))).toBe(false)
  })

  it('열람 기록이 404 NOT_FOUND면 기능 플래그와 알림을 다시 받는다', async () => {
    record.mockRejectedValue(new ApiError('NOT_FOUND', 'off', 404))
    await expect(recordRun()).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(record).toHaveBeenCalledTimes(1)
    expect(stale(keys.features)).toBe(true)
    expect(stale(keys.noteReminders('n1'))).toBe(true)
  })
})
