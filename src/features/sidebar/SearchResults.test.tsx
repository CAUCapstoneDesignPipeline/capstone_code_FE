import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { keys } from '../../data/queries'
import { SearchResults } from './SearchResults'

function render(onOpenFound?: (noteId: string, query: string) => void) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  qc.setQueryData(keys.search('재시도'), [
    {
      id: 'n1',
      topicId: null,
      title: '제목에만 재시도',
      snippet: '본문 앞부분',
      version: 1,
      updatedAt: '2026-12-07T00:00:00Z',
    },
    {
      id: 'n2',
      topicId: null,
      title: '다른 노트',
      snippet: '본문의 재시도 정책',
      version: 1,
      updatedAt: '2026-12-07T00:00:00Z',
    },
  ])
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <SearchResults
        q="재시도"
        topicNames={new Map()}
        selectedNoteId={null}
        onSelectNote={() => {}}
        onOpenFound={onOpenFound}
      />
    </QueryClientProvider>,
  )
}

describe('검색 결과 목록', () => {
  it('노트 안에서 찾기로 잇는지와 상관없이 화면이 같다 (플래그가 꺼져 있으면 지금과 같다)', () => {
    const off = render()
    expect(off).toContain('검색 결과 2')
    expect(render(() => {})).toBe(off)
  })
})
