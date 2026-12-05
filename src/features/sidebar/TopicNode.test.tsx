import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Topic } from '../../api'
import { TopicNode } from './TopicNode'

const topic = {
  id: 't1',
  parentId: null,
  name: '알고리즘',
  sortOrder: 0,
  noteCount: 2,
  colorSlot: 1,
  createdAt: '2026-12-01T00:00:00Z',
} as Topic

function render(props: Partial<Parameters<typeof TopicNode>[0]>) {
  const qc = new QueryClient()
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <ul>
        <TopicNode
          topic={topic}
          label={topic.name}
          count={2}
          expanded={false}
          onToggle={() => {}}
          depth={0}
          onDropNote={() => {}}
          selectedNoteId={null}
          onSelectNote={() => {}}
          {...props}
        />
      </ul>
    </QueryClientProvider>,
  )
}

describe('사이드바 주제 줄의 누르는 규칙 (주제색·라벨 설계서 9장)', () => {
  it('꺾쇠와 이름이 따로 버튼이고 aria-expanded는 꺾쇠에. 주제 화면이 열려 있으면 이름이 현재 화면', () => {
    const html = render({ onOpen: () => {}, open: true })
    expect(html.match(/<button/g)).toHaveLength(2)
    expect(html).toContain('aria-expanded="false" aria-label="알고리즘 노트 목록"')
    expect(html).toContain('aria-current="page"')
    expect(html).toContain('_selected_')
  })

  it('미분류(주제 없음)는 지금처럼 버튼 하나로 접고 펴기만 한다', () => {
    const html = render({ topic: null, label: '미분류' })
    expect(html.match(/<button/g)).toHaveLength(1)
    expect(html).toContain('aria-expanded="false"')
    expect(html).not.toContain('aria-current')
  })
})
