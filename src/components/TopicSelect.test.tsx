import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Topic } from '../api'
import { TopicSelect } from './TopicSelect'

const topic = (
  id: string,
  name: string,
  colorSlot: number | null,
  parentId: string | null = null,
) => ({ id, name, parentId, sortOrder: 0, noteCount: 0, colorSlot, createdAt: '' }) as Topic

const topics = [topic('os', '운영체제', 3), topic('vm', '가상 메모리', null, 'os')]

function render(value: string | null) {
  const qc = new QueryClient()
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <TopicSelect
        topics={topics}
        value={value}
        onChange={() => {}}
        header="넣을 주제"
        triggerLabel={(name) => `넣을 주제: ${name}`}
      />
    </QueryClientProvider>,
  )
}

describe('TopicSelect (#147)', () => {
  it('고른 주제는 사이드바와 같은 주제 색 표식으로 보인다 (서버 colorSlot)', () => {
    expect(render('os')).toContain('var(--color-topic-3)')
  })

  it('하위 주제는 최상위 주제의 색을 쓴다', () => {
    expect(render('vm')).toContain('var(--color-topic-3)')
  })

  it('미분류는 지금의 미분류 아이콘 그대로다', () => {
    const html = render(null)
    expect(html).not.toContain('--mark-color')
  })
})
