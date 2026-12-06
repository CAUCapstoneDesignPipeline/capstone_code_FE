import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Topic } from '../../api'
import { TopicColorPicker } from './TopicColorPicker'

const subject: Topic = {
  id: 'os',
  parentId: null,
  name: '운영체제',
  sortOrder: 0,
  noteCount: 0,
  colorSlot: 3,
  createdAt: '2026-03-02T00:00:00Z',
}

function render(termTopic?: Topic) {
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <TopicColorPicker
        x={0}
        y={0}
        topicName={subject.name}
        current={3}
        usedBy={new Map()}
        onPick={() => {}}
        onClose={() => {}}
        termTopic={termTopic}
      />
    </QueryClientProvider>,
  )
}

describe('주제 색 고르기 창의 수강 학기 입력 (docs #61)', () => {
  it('termTopic이 없으면(꺼진 계정·하위 주제) 색 칸 24개뿐이다', () => {
    const html = render()
    expect(html.match(/<button/g)).toHaveLength(24)
    expect(html).not.toContain('수강 학기')
    expect(html).not.toContain('<select')
    expect(html).toContain('aria-label="운영체제 색 바꾸기"')
  })

  it('termTopic이 있으면 색 칸 아래에 수강 학기 입력이 있다', () => {
    const html = render(subject)
    expect(html).toContain('수강 학기')
    expect(html).toContain('aria-label="연도"')
    expect(html.indexOf('aria-label="색 24"')).toBeLessThan(html.indexOf('수강 학기'))
    // 색 칸 24개 + 비우기 + 학기 넷
    expect(html.match(/<button/g)).toHaveLength(29)
  })
})
