import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, type Note, type NoteUpdate } from '../../api'
import { leaveReason } from './leaveGuard'
import { NoteSaver } from './noteSaver'

const base: Note = {
  id: 'n1',
  topicId: null,
  title: '재시도 정책',
  body: '',
  version: 3,
  createdAt: '2026-09-29T00:00:00Z',
  updatedAt: '2026-09-29T00:00:00Z',
}

/** 응답을 테스트에서 직접 돌려주는 가짜 save */
function setup() {
  const calls: { input: NoteUpdate; resolve: (n: Note) => void; reject: (e: unknown) => void }[] =
    []
  const save = vi.fn(
    (_id: string, input: NoteUpdate) =>
      new Promise<Note>((resolve, reject) => calls.push({ input, resolve, reject })),
  )
  const saver = new NoteSaver(base, { save })
  const ok = async () => {
    const { input, resolve } = calls[calls.length - 1]
    resolve({ ...base, title: input.title, body: input.body, version: input.version + 1 })
    await vi.advanceTimersByTimeAsync(0)
  }
  const fail = async (e: unknown) => {
    calls[calls.length - 1].reject(e)
    await vi.advanceTimersByTimeAsync(0)
  }
  return { saver, save, calls, ok, fail }
}

const serverError = new ApiError('INTERNAL', '서버 오류가 발생했습니다.', 500)

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('떠나기 전 저장 (QA Q-01)', () => {
  it('저장할 내용이 없으면 기다리지 않고 바로 떠나도 된다', () => {
    const { saver, save } = setup()
    expect(leaveReason(saver)).toBeNull()
    expect(save).not.toHaveBeenCalled()
  })

  it('입력 직후(저장 대기)면 바로 저장하고, 저장되면 떠나도 된다', async () => {
    const { saver, calls, ok } = setup()
    saver.edit({ body: 'QAXYZ' })
    const result = leaveReason(saver)
    expect(result).toBeInstanceOf(Promise)
    expect(calls[0].input.body).toBe('QAXYZ')
    await ok()
    await expect(result).resolves.toBeNull()
  })

  it('저장 실패 중에 새로 입력하고(대기로 보이는 상태) 떠나면, 다시 저장해 보고 실패하면 이유를 돌려준다', async () => {
    const { saver, save, fail } = setup()
    saver.edit({ body: 'a' })
    await vi.advanceTimersByTimeAsync(1000)
    await fail(serverError)
    saver.edit({ body: 'a QAXYZ' })
    // 새 입력이 실패 상태를 대기로 덮어 예전 확인(hasStuckChanges)으로는 묻지 않던 상태다
    expect(saver.getState().status).toBe('pending')
    expect(saver.hasStuckChanges()).toBe(false)

    const result = leaveReason(saver)
    expect(save).toHaveBeenCalledTimes(2)
    await fail(serverError)
    await expect(result).resolves.toBe('저장에 실패했습니다.')
  })

  it('저장 실패로 멈춰 있어도 다시 저장해 보고, 성공하면 떠나도 된다', async () => {
    const { saver, calls, fail, ok } = setup()
    saver.edit({ body: 'QAXYZ' })
    await vi.advanceTimersByTimeAsync(1000)
    await fail(serverError)
    expect(saver.getState().status).toBe('error')

    const result = leaveReason(saver)
    expect(calls[1].input.body).toBe('QAXYZ')
    await ok()
    await expect(result).resolves.toBeNull()
  })

  it('저장 중(응답 대기)이면 그 응답과 그 뒤 입력까지 기다린다', async () => {
    const { saver, calls, ok, fail } = setup()
    saver.edit({ body: 'a' })
    await vi.advanceTimersByTimeAsync(1000)
    saver.edit({ body: 'ab' })
    const result = leaveReason(saver)
    await ok()
    expect(calls[1].input.body).toBe('ab')
    await fail(serverError)
    await expect(result).resolves.toBe('저장에 실패했습니다.')
  })

  it('보낼 수 없게 멈춘 상태(충돌·제목 오류·로그인 만료)면 보내지 않고 바로 이유를 돌려준다', async () => {
    const { saver, save } = setup()
    saver.edit({ title: 'a/b' })
    await vi.advanceTimersByTimeAsync(1000)
    expect(leaveReason(saver)).toBe('제목 문제로 저장이 멈춰 있습니다.')
    expect(save).not.toHaveBeenCalled()

    const login = setup()
    login.saver.edit({ body: 'a' })
    await vi.advanceTimersByTimeAsync(1000)
    await login.fail(new ApiError('UNAUTHENTICATED', '로그인이 필요합니다.', 401))
    expect(leaveReason(login.saver)).toBe('로그인이 만료되어 저장이 멈춰 있습니다.')
    expect(login.save).toHaveBeenCalledTimes(1)
  })
})
