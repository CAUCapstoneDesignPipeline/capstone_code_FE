import { QueryClientProvider, type QueryClient } from '@tanstack/react-query'
import { useContext } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Features, Me } from '../api'
import { AuthContext } from '../features/auth/authContext'
import { NotePane } from '../features/note/NotePane'
import { StartPaths } from '../features/tutorial/StartPaths'
import { TutorialReplayContext, writeNeverAgain } from '../features/tutorial/tutorialGate'
import { notePairWithConnections, startMock, type MockApi } from '../test/mockSeed'
import { App } from './App'

// 계정 메뉴는 테마 저장소 때문에 서버 렌더링에서 그릴 수 없다 (App.connections.test.tsx와 같다).
// 대신 "튜토리얼 다시 보기" 항목이 생기는 조건(App이 준 값)만 그린다
vi.mock('../features/sidebar/AccountMenu', () => ({
  AccountMenu: function AccountMenu() {
    const replay = useContext(TutorialReplayContext)
    return <span data-testid="account-menu">{replay ? '튜토리얼 다시 보기' : ''}</span>
  },
}))
vi.mock('../features/sidebar/ThemeToggle', () => ({ ThemeToggle: () => null }))
vi.mock('../features/recommend/RecommendPanel', () => ({ RecommendPanel: () => null }))

const user = { id: 'user-1', email: 'fixture@example.test' } as Me

let api: MockApi | undefined
afterEach(async () => {
  await api?.close()
  api = undefined
  vi.unstubAllGlobals()
})

function render(qc: QueryClient, loginAction?: boolean) {
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <AuthContext.Provider
        value={{
          user,
          logout: async () => {},
          accountDeleted: () => {},
          ...(loginAction === undefined ? {} : { loginAction, consumeLoginAction: () => {} }),
        }}
      >
        <App />
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
}

const main = (html: string) => html.slice(html.indexOf('<main'), html.indexOf('</main>'))
const menu = (html: string) => {
  const start = html.indexOf('data-testid="account-menu"')
  return html.slice(start, html.indexOf('</span>', start))
}

async function seeded(flag?: boolean) {
  api = await startMock()
  await notePairWithConnections(api, ['운영체제 노트', '네트워크 노트'])
  const qc = await api.seed()
  if (flag !== undefined)
    qc.setQueryData<Features>(['features'], (f) => f && { ...f, loginTutorialEnabled: flag })
  return qc
}

describe('로그인 튜토리얼 (login_tutorial, FE #168)', () => {
  it('플래그가 꺼진 계정(필드 없음): 빈 화면 문구와 계정 메뉴가 지금과 같다', async () => {
    const qc = await seeded()
    const html = render(qc)
    expect(main(html)).toContain('열린 노트가 없습니다')
    expect(main(html)).not.toContain('내 노트로 시작하기')
    expect(menu(html)).not.toContain('튜토리얼 다시 보기')
    expect(html).not.toContain('tutorialLayer')
    // 로그인 직후 신호가 있어도 화면은 같다
    expect(render(qc, true)).toBe(html)
    // false로 와도 필드가 없을 때와 같다
    qc.setQueryData<Features>(['features'], (f) => f && { ...f, loginTutorialEnabled: false })
    expect(render(qc, true)).toBe(html)
  })

  it('--login-tutorial 서버를 띄웠다가 플래그를 끄면 옵션 없는 서버와 화면이 같다', async () => {
    api = await startMock()
    const plain = render(await api.seed())
    await api.close()
    api = await startMock({ loginTutorial: true })
    const on = await api.seed()
    expect((on.getQueryData(['features']) as Features).loginTutorialEnabled).toBe(true)
    await api.call('PUT', '/developer/features/login_tutorial', { enabled: false })
    const off = await api.seed()
    expect(off.getQueryData(['features'])).not.toHaveProperty('loginTutorialEnabled')
    expect(render(off, true)).toBe(plain)
    expect(render(off)).toBe(plain)
    expect(plain).toContain('열린 노트가 없습니다')
  })

  it('플래그를 받기 전의 화면은 꺼진 계정과 같다', async () => {
    const qc = await seeded()
    const off = render(qc, true)
    qc.removeQueries({ queryKey: ['features'] })
    expect(render(qc, true)).toBe(off)
  })

  it('플래그가 켜진 계정: 계정 메뉴에 "튜토리얼 다시 보기"가 있고 첫 화면은 그대로다', async () => {
    const qc = await seeded(true)
    const html = render(qc)
    expect(menu(html)).toContain('튜토리얼 다시 보기')
    expect(main(html)).toContain('열린 노트가 없습니다')
  })

  it('"다시 보지 않기"를 고른 사용자도 계정 메뉴에서 다시 볼 수 있다', async () => {
    const data = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
    })
    writeNeverAgain(user.id)
    const qc = await seeded(true)
    expect(menu(render(qc, true))).toContain('튜토리얼 다시 보기')
  })
})

describe('빈 화면의 "내 노트로 시작하기"', () => {
  const noop = () => {}

  it('넘겨준 내용이 있으면 "열린 노트가 없습니다" 대신 두 가지 길을 보인다', () => {
    const html = renderToStaticMarkup(
      <NotePane
        noteId={null}
        onCreateNote={noop}
        onCreateTopic={noop}
        onNoteGone={noop}
        emptyContent={<StartPaths onImport={noop} onCreateNote={noop} />}
      />,
    )
    expect(html).toContain('내 노트로 시작하기')
    expect(html).toContain('파일 가져오기')
    expect(html).toContain('새 노트 쓰기')
    expect(html).not.toContain('AI 서비스')
    expect(html.match(/<li>/g)).toHaveLength(2)
    expect(html).not.toContain('열린 노트가 없습니다')
  })

  it('넘겨준 내용이 없으면 지금의 빈 화면이다', () => {
    const html = renderToStaticMarkup(
      <NotePane noteId={null} onCreateNote={noop} onCreateTopic={noop} onNoteGone={noop} />,
    )
    expect(html).toContain('열린 노트가 없습니다')
    expect(html).not.toContain('내 노트로 시작하기')
  })
})
