import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { setSession } from './client'
import { dismissReminderKeyword, listNoteReminders, recordReminderEvent } from './reminders'

const fetchMock = vi.fn()
beforeEach(() => {
  vi.stubEnv('VITE_API_BASE_URL', 'http://api.test/api')
  vi.stubGlobal('fetch', fetchMock)
  setSession({ accessToken: 'tok', expiresIn: 900 } as never)
})
afterEach(() => {
  setSession(null)
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  fetchMock.mockReset()
})

const call = () => {
  const [raw, options] = fetchMock.mock.calls[0]
  return { url: String(raw), options: options as RequestInit }
}

it('노트의 알림을 GET으로 읽는다', async () => {
  const empty = { noteId: 'n 1', noteVersion: null, items: [] }
  fetchMock.mockResolvedValue(new Response(JSON.stringify(empty)))
  expect(await listNoteReminders('n 1')).toEqual(empty)
  expect(call().url).toBe('http://api.test/api/notes/n%201/reminders')
  expect(call().options.method).toBe('GET')
})

it('그만 보기는 keywordKey만 보내고 204면 아무것도 돌려주지 않는다', async () => {
  fetchMock.mockResolvedValue(new Response(null, { status: 204 }))
  expect(await dismissReminderKeyword('캐시 메모리')).toBeUndefined()
  expect(call().url).toBe('http://api.test/api/reminders/dismissals')
  expect(call().options.method).toBe('POST')
  expect(JSON.parse(String(call().options.body))).toEqual({ keywordKey: '캐시 메모리' })
})

it('열람 기록은 노트·예전 노트·키·종류를 그대로 보낸다', async () => {
  fetchMock.mockResolvedValue(new Response(null, { status: 204 }))
  const event = { noteId: 'n1', sourceNoteId: 'n2', keywordKey: 'tlb', type: 'navigated' } as const
  await recordReminderEvent(event)
  expect(call().url).toBe('http://api.test/api/reminders/events')
  expect(JSON.parse(String(call().options.body))).toEqual(event)
})
