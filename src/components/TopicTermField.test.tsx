import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Topic } from '../api'
import { TopicTermField } from './TopicTermField'

const subject: Topic = {
  id: 'os',
  parentId: null,
  name: '운영체제',
  sortOrder: 0,
  noteCount: 0,
  colorSlot: 1,
  createdAt: '2026-03-02T00:00:00Z',
}

function render(topic: Topic) {
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <TopicTermField topic={topic} thisYear={2026} />
    </QueryClientProvider>,
  )
}

describe('수강 학기 입력 (docs #61)', () => {
  it('연도와 네 학기, 비우기를 보인다. 적지 않은 주제는 아무것도 고르지 않았고 비우기를 누를 수 없다', () => {
    const html = render(subject)
    expect(html).toContain('수강 학기')
    expect(html).toContain('aria-label="연도"')
    expect(html).toContain('<option value="" selected="">연도</option>')
    for (const label of ['1학기', '여름', '2학기', '겨울'])
      expect(html).toContain(`>${label}</button>`)
    expect(html).not.toContain('aria-pressed="true"')
    expect(html).toMatch(/disabled=""[^>]*>비우기</)
  })

  it('적어 둔 학기를 보이고 고칠 수 있다', () => {
    const html = render({ ...subject, termYear: 2025, term: 'summer' })
    expect(html).toContain('<option value="2025" selected="">2025</option>')
    expect(html).toMatch(/aria-pressed="true"[^>]*>여름</)
    expect(html).not.toMatch(/disabled=""[^>]*>비우기</)
  })

  it('연도 목록은 계약 범위 안의 올해 근처 해다', () => {
    const html = render(subject)
    expect(html).toContain('<option value="2027">')
    expect(html).toContain('<option value="2016">')
    expect(html).not.toContain('<option value="2015">')
  })
})
