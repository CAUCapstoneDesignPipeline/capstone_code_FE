import { QueryClientProvider, type QueryClient } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Me } from '../api'
import { AuthContext } from '../features/auth/authContext'
import { CONNECTIONS_TITLE, TRY_EXAMPLES_TEXT } from '../lib/connectionsHome'
import { notePairWithConnections, startMock, type MockApi } from '../test/mockSeed'
import { App } from './App'

// 테마 저장소(useSyncExternalStore)는 서버 렌더링에서 쓸 수 없어 계정 메뉴·테마 단추는 빼고 그린다 (Sidebar.test.tsx와 같다)
vi.mock('../features/sidebar/AccountMenu', () => ({ AccountMenu: () => null }))
vi.mock('../features/sidebar/ThemeToggle', () => ({ ThemeToggle: () => null }))
// 오른쪽 패널은 열린 편집기 구독(useSyncExternalStore)이 있어 서버 렌더링에서 그리지 않는다. 이 시험은 가운데 칸과 사이드바를 본다
vi.mock('../features/recommend/RecommendPanel', () => ({ RecommendPanel: () => null }))

const user = { id: 'user-1', email: 'fixture@example.test' } as Me

let api: MockApi | undefined
afterEach(async () => {
  await api?.close()
  api = undefined
})

function render(qc: QueryClient) {
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <AuthContext.Provider value={{ user, logout: async () => {}, accountDeleted: () => {} }}>
        <App />
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
}

/** 가운데 칸 (main) */
const main = (html: string) => html.slice(html.indexOf('<main'), html.indexOf('</main>'))
/** 왼쪽 칸 (aside 첫째) */
const sidebar = (html: string) => html.slice(html.indexOf('<aside'), html.indexOf('</aside>'))

describe('로그인 뒤 첫 화면 (connections_home, docs #63)', () => {
  it('플래그가 꺼진 서버: 첫 화면은 지금의 빈 편집기이고 사이드바는 "발견"이다', async () => {
    api = await startMock()
    await notePairWithConnections(api, ['운영체제 노트', '네트워크 노트'])
    const html = render(await api.seed())
    expect(main(html)).toContain('열린 노트가 없습니다')
    expect(html).not.toContain(CONNECTIONS_TITLE)
    expect(sidebar(html)).toContain('aria-label="발견"')
  })

  it('플래그가 꺼진 서버의 첫 화면은 기능 플래그를 받기 전과 같다', async () => {
    api = await startMock()
    await notePairWithConnections(api, ['운영체제 노트', '네트워크 노트'])
    const qc = await api.seed()
    const off = render(qc)
    // 기능 플래그 응답이 없을 때(받는 중) 그린 화면이 병합 전 화면과 같은 모양이다
    qc.removeQueries({ queryKey: ['features'] })
    expect(off).toBe(render(qc))
  })

  it('플래그가 켜진 계정: 첫 화면이 찾은 연결이고 사이드바의 "발견"은 "찾은 연결"로 바뀐다', async () => {
    api = await startMock({ connectionsHome: true })
    await notePairWithConnections(api, ['운영체제 노트', '네트워크 노트'])
    const html = render(await api.seed())
    expect(main(html)).toContain(`>${CONNECTIONS_TITLE}</h1>`)
    expect(main(html)).not.toContain('열린 노트가 없습니다')
    expect(sidebar(html)).toContain('aria-label="찾은 연결"')
    expect(sidebar(html)).not.toContain('aria-label="발견"')
  })

  it('켜진 계정이라도 플래그를 끄면 다시 지금의 빈 편집기다', async () => {
    api = await startMock({ connectionsHome: true })
    await api.call('PUT', '/developer/features/connections_home', { enabled: false })
    const html = render(await api.seed())
    expect(main(html)).toContain('열린 노트가 없습니다')
    expect(html).not.toContain(CONNECTIONS_TITLE)
    expect(html).not.toContain(TRY_EXAMPLES_TEXT)
  })
})
