import { MutationObserver, QueryClient } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, deleteAccount } from '../api'
import { deleteAccountOptions } from './queries'

vi.mock('../api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api')>()),
  deleteAccount: vi.fn(),
}))

const remove = vi.mocked(deleteAccount)

describe('탈퇴 mutation', () => {
  let qc: QueryClient
  beforeEach(() => {
    qc = new QueryClient({ defaultOptions: { mutations: { retry: 3, retryDelay: 0 } } })
    remove.mockReset()
  })

  it('지켜보는 화면이 없어도(창이 내려가도) 성공하면 세션 정리를 부른다', async () => {
    remove.mockResolvedValue(undefined)
    const onDeleted = vi.fn()
    // 구독하지 않은 observer: 화면이 내려간 상태와 같다. mutate() 단위 콜백이면 불리지 않는다
    const observer = new MutationObserver(qc, deleteAccountOptions(onDeleted))
    const perCall = vi.fn()
    await observer.mutate('계정 삭제', { onSuccess: perCall })
    expect(onDeleted).toHaveBeenCalledTimes(1)
    expect(perCall).not.toHaveBeenCalled()
  })

  it('실패하면 다시 보내지 않고 세션도 정리하지 않는다', async () => {
    remove.mockRejectedValue(new ApiError('VALIDATION_FAILED' as never, 'x', 400))
    const onDeleted = vi.fn()
    await expect(
      new MutationObserver(qc, deleteAccountOptions(onDeleted)).mutate('계정 삭제'),
    ).rejects.toBeInstanceOf(ApiError)
    expect(remove).toHaveBeenCalledTimes(1)
    expect(onDeleted).not.toHaveBeenCalled()
  })
})
