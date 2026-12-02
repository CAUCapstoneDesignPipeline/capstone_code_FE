import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { FAQ, STATS } from './content'
import LandingScreen from './LandingScreen'

function render() {
  const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } })
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <LandingScreen />
    </QueryClientProvider>,
  )
}

describe('LandingScreen', () => {
  it('스크립트 연출 없이도 히어로 글과 시작 버튼이 보인다', () => {
    const html = render()
    expect(html).toContain('과목 사이의 연결을,')
    expect(html).toContain('묻기 전에 먼저')
    expect(html).toContain('Google 계정으로 시작하기')
  })

  it('수치는 처음부터 최종 값을 화면 읽기 프로그램에 준다', () => {
    const html = render()
    for (const s of STATS) expect(html).toContain(`>${s.value}<`)
  })

  it('정해지지 않은 대괄호 자리를 내보내지 않는다', () => {
    const text = render().replace(/<[^>]+>/g, ' ')
    expect(text).not.toMatch(/\[[^\]]*\]/)
    for (const item of FAQ) expect(item.a).not.toMatch(/\[/)
  })

  it('끌어다 놓기 데모는 키보드로 넣을 수 있는 버튼이다', () => {
    const html = render()
    expect(html).toMatch(/<button[^>]*aria-label="추천 카드:[^"]*Enter를 누르면/)
  })
})
