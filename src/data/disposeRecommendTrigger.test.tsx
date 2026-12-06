import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setSession } from '../api'
import { disposeRecommendTrigger, keys, useRecommendTrigger } from './queries'
import { RECOMMEND_IDLE_MS, type RecommendTrigger, type SavedSource } from './recommendTrigger'

let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubEnv('VITE_API_BASE_URL', 'http://api.test/api')
  fetchMock = vi.fn(async () => new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

/** QueryClient의 추천 트리거를 꺼낸다 (편집기가 부르는 것과 같은 훅) */
function triggerOf(qc: QueryClient): RecommendTrigger {
  let trigger: RecommendTrigger | null = null
  function Probe({ report }: { report: (found: RecommendTrigger) => void }) {
    report(useRecommendTrigger())
    return null
  }
  renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <Probe report={(found) => (trigger = found)} />
    </QueryClientProvider>,
  )
  return trigger!
}

const saved: SavedSource = {
  hasUnsavedChanges: () => false,
  hasStuckChanges: () => false,
  getVersion: () => 3,
  flush: () => {},
}

function client() {
  const qc = new QueryClient()
  qc.setQueryData(keys.capabilities, {
    analysisEnabled: true,
    graphEnabled: true,
    discoveriesEnabled: true,
  })
  return qc
}

describe('disposeRecommendTrigger (로그인 튜토리얼의 QueryClient를 닫을 때)', () => {
  it('버리지 않으면 입력 뒤 타이머가 추천을 요청한다', async () => {
    triggerOf(client()).onInput('note-1', saved)
    await vi.advanceTimersByTimeAsync(RECOMMEND_IDLE_MS)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0]![0])).toBe(
      'http://api.test/api/notes/note-1/recommendation-jobs',
    )
  })

  it('버리면 남은 타이머가 요청하지 않고, 같은 QueryClient는 새 트리거를 받는다', async () => {
    const qc = client()
    const trigger = triggerOf(qc)
    trigger.onInput('note-1', saved)
    disposeRecommendTrigger(qc)
    await vi.advanceTimersByTimeAsync(RECOMMEND_IDLE_MS * 10)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(triggerOf(qc)).not.toBe(trigger)
    // 두 번 버려도 괜찮다
    disposeRecommendTrigger(qc)
    disposeRecommendTrigger(qc)
  })

  it('버린 트리거는 로그인 구독도 풀린다 (로그아웃 알림을 받지 않는다)', () => {
    const qc = client()
    const trigger = triggerOf(qc)
    const clear = vi.spyOn(trigger, 'clear')
    disposeRecommendTrigger(qc)
    expect(clear).toHaveBeenCalledTimes(1)
    setSession(null)
    expect(clear).toHaveBeenCalledTimes(1)
  })
})
