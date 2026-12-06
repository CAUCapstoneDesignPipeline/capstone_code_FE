import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { EXAMPLE } from '../landing/content'
import { ExampleWorkspace } from './ExampleWorkspace'

// 서버 렌더링에서 쓸 수 없는 구독(useSyncExternalStore)이 있는 조각은 같은 데이터를 읽는 작은 조각으로 바꿔 그린다
// (Sidebar.test.tsx·App.connections.test.tsx와 같은 이유)
vi.mock('../sidebar/AccountMenu', () => ({ AccountMenu: () => null }))
vi.mock('../sidebar/ThemeToggle', () => ({ ThemeToggle: () => null }))
vi.mock('../editor/NoteEditor', () => ({
  NoteEditor: ({ note }: { note: { title: string; body: string } }) => (
    <article data-testid="editor">
      <h1>{note.title}</h1>
      <p>{note.body}</p>
    </article>
  ),
}))
vi.mock('../recommend/RecommendPanel', async () => {
  const { useRecommendationDeck } = await import('../../data/queries')
  return {
    RecommendPanel: ({ noteId }: { noteId: string | null }) => {
      const { deck } = useRecommendationDeck(noteId)
      return <aside data-testid="panel">{deck.cards[0]?.conclusion}</aside>
    },
  }
})

describe('예시 작업 공간 (정적 렌더)', () => {
  it('「버퍼 풀」 노트와 첫 카드, 주제 넷, 전체 그래프 버튼 하나를 그린다', () => {
    const html = renderToStaticMarkup(
      <ExampleWorkspace onEvent={() => {}} activeTarget="evidence" />,
    )
    const editor = html.slice(html.indexOf('data-testid="editor"'))
    expect(editor).toContain('<h1>버퍼 풀</h1>')
    expect(editor).toContain(EXAMPLE.a.quote)
    expect(html).toContain(`data-testid="panel">${EXAMPLE.conclusion}<`)
    for (const name of ['데이터베이스', '운영체제', '자료구조', '컴퓨터구조'])
      expect(html).toContain(name)
    expect(html).toContain('>전체 그래프<')
    expect(html).not.toContain('전체 그래프 v2')
  })
})
