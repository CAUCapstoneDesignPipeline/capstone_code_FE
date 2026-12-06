import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Topic } from '../api'
import { TUTORIAL_ID_PREFIX } from './tutorialIds'

const KEY = 'capstone.graph.topicSlots'

function memoryStorage(initial: Record<string, string>) {
  const data = new Map(Object.entries(initial))
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  }
}

const topic = (id: string, colorSlot?: number): Topic => ({
  id,
  name: id,
  parentId: null,
  sortOrder: 0,
  noteCount: 0,
  createdAt: '2026-03-02T00:00:00Z',
  colorSlot: colorSlot ?? null,
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('주제 색 칸 기억 (로그인 튜토리얼 전후)', () => {
  it('예시 작업 공간의 주제는 기억하지 않아 실제 사용자의 칸과 저장소 값이 그대로다', async () => {
    // 실제 사용자: 서버 칸이 없는 주제를 이 브라우저가 7번 칸으로 기억해 두었다
    const real = JSON.stringify({ 'real-topic': 7 })
    const storage = memoryStorage({ [KEY]: real })
    vi.stubGlobal('localStorage', storage)
    const { rememberTopicSlots, useTopicColorKeys } = await import('./useTopicColorKeys')

    // 예시 작업 공간의 사이드바가 예시 주제 넷의 칸을 정한다
    const examples = [1, 2, 3, 4].map((n) => topic(`${TUTORIAL_ID_PREFIX}00000000010${n}`, n))
    rememberTopicSlots(examples, Object.fromEntries(examples.map((t, i) => [t.id, i + 1])))
    expect(storage.data.get(KEY)).toBe(real)

    // 튜토리얼을 닫은 뒤 실제 사이드바: 기억해 둔 7번 칸을 그대로 쓴다
    let keys: ReadonlyMap<string, string> | null = null
    function Probe({ report }: { report: (found: ReadonlyMap<string, string> | null) => void }) {
      report(useTopicColorKeys([topic('real-topic')]))
      return null
    }
    renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}>
        <Probe report={(found) => (keys = found)} />
      </QueryClientProvider>,
    )
    expect(keys!.get('real-topic')).toBe('topic-7')
  })

  it('실제 주제는 지금처럼 기억하고 저장한다', async () => {
    const storage = memoryStorage({})
    vi.stubGlobal('localStorage', storage)
    const { rememberTopicSlots } = await import('./useTopicColorKeys')
    rememberTopicSlots([topic('real-topic')], { 'real-topic': 2 })
    expect(storage.data.get(KEY)).toBe(JSON.stringify({ 'real-topic': 2 }))
  })
})
