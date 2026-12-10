import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, type Note, type NoteUpdate } from '../api'
import { leaveReason } from '../features/editor/leaveGuard'
import { NoteSaver } from '../features/editor/noteSaver'
import { checkLeave, logoutAfterLeave } from './leaveFlow'

const base: Note = {
  id: 'n1',
  topicId: null,
  title: '재시도 정책',
  body: '',
  version: 3,
  createdAt: '2026-09-29T00:00:00Z',
  updatedAt: '2026-09-29T00:00:00Z',
}

/** 열린 편집기 하나: 저장 응답을 테스트에서 직접 돌려준다. order에 저장·로그아웃 순서를 적는다 */
function setup() {
  const order: string[] = []
  const pending: { resolve: (n: Note) => void; reject: (e: unknown) => void; input: NoteUpdate }[] =
    []
  const save = vi.fn((_id: string, input: NoteUpdate) => {
    order.push(`save:${input.body}`)
    return new Promise<Note>((resolve, reject) => pending.push({ input, resolve, reject }))
  })
  const saver = new NoteSaver(base, { save })
  const guard = () => leaveReason(saver)
  const ok = async () => {
    const { input, resolve } = pending[pending.length - 1]
    resolve({ ...base, body: input.body, version: input.version + 1 })
    await vi.advanceTimersByTimeAsync(0)
  }
  const fail = async () => {
    pending[pending.length - 1].reject(new ApiError('INTERNAL', '서버 오류가 발생했습니다.', 500))
    await vi.advanceTimersByTimeAsync(0)
  }
  /** 저장 실패 배너가 뜬 뒤 새로 입력한 상태 (QA 재현 절차) */
  const failThenType = async () => {
    saver.edit({ body: 'a' })
    await vi.advanceTimersByTimeAsync(1000)
    await fail()
    saver.edit({ body: 'a QAXYZ' })
  }
  return { saver, save, guard, ok, fail, failThenType, order }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('다른 노트로 옮기기 (QA Q-01)', () => {
  it('열린 노트가 없거나 저장할 것이 없으면 바로(같은 호출 안에서) 옮긴다', () => {
    const decide = vi.fn()
    expect(checkLeave(null, () => true, decide)).toBe(false)
    expect(decide).toHaveBeenCalledWith(null)

    const { guard } = setup()
    const decide2 = vi.fn()
    expect(checkLeave(guard, () => true, decide2)).toBe(false)
    expect(decide2).toHaveBeenCalledWith(null)
  })

  it('저장 실패 중 입력하고 옮기면, 다시 저장이 실패할 때 옮기지 않고 확인을 묻는다', async () => {
    const { guard, fail, failThenType } = setup()
    await failThenType()
    const decide = vi.fn()
    expect(checkLeave(guard, () => true, decide)).toBe(true)
    expect(decide).not.toHaveBeenCalled()
    await fail()
    expect(decide).toHaveBeenCalledWith('저장에 실패했습니다.')
  })

  it('다시 저장이 성공하면 입력이 서버에 남은 뒤 옮긴다', async () => {
    const { guard, ok, failThenType, order } = setup()
    await failThenType()
    const decide = vi.fn(() => order.push('move'))
    checkLeave(guard, () => true, decide)
    await ok()
    expect(decide).toHaveBeenCalledWith(null)
    expect(order).toEqual(['save:a', 'save:a QAXYZ', 'move'])
  })

  it('저장을 기다리는 사이 다른 곳을 골랐으면 앞의 이동은 버린다', async () => {
    const { guard, ok, failThenType } = setup()
    await failThenType()
    let latest = 1
    const decide = vi.fn()
    checkLeave(guard, () => latest === 1, decide)
    latest = 2
    await ok()
    expect(decide).not.toHaveBeenCalled()
  })
})

describe('로그아웃 (QA Q-03)', () => {
  it('"저장 안 됨" 상태에서 로그아웃하면 다시 저장해 보고, 실패하면 로그아웃하지 않고 묻는다', async () => {
    const { guard, fail, failThenType } = setup()
    await failThenType()
    const logout = vi.fn(async () => {})
    const ask = vi.fn()
    const done = logoutAfterLeave(guard, () => true, logout, ask)
    await fail()
    await done
    expect(ask).toHaveBeenCalledWith('저장에 실패했습니다.')
    expect(logout).not.toHaveBeenCalled()
  })

  it('남은 입력은 토큰을 지우기(로그아웃) 전에 저장한다', async () => {
    const { guard, ok, failThenType, order } = setup()
    await failThenType()
    const logout = vi.fn(async () => {
      order.push('logout')
    })
    const ask = vi.fn()
    const done = logoutAfterLeave(guard, () => true, logout, ask)
    expect(logout).not.toHaveBeenCalled()
    await ok()
    await done
    expect(ask).not.toHaveBeenCalled()
    expect(order).toEqual(['save:a', 'save:a QAXYZ', 'logout'])
  })

  it('저장이 멈춰 있으면(제목 오류) 보내지 않고 바로 묻는다', async () => {
    const { saver, guard, save } = setup()
    saver.edit({ title: '' })
    await vi.advanceTimersByTimeAsync(1000)
    const logout = vi.fn(async () => {})
    const ask = vi.fn()
    await logoutAfterLeave(guard, () => true, logout, ask)
    expect(ask).toHaveBeenCalledWith('제목 문제로 저장이 멈춰 있습니다.')
    expect(logout).not.toHaveBeenCalled()
    expect(save).not.toHaveBeenCalled()
  })

  it('열린 노트가 없으면 바로 로그아웃한다', async () => {
    const logout = vi.fn(async () => {})
    await logoutAfterLeave(null, () => true, logout, vi.fn())
    expect(logout).toHaveBeenCalledTimes(1)
  })
})
