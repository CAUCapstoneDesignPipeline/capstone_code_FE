import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { Me } from '../../api'
import type { Features } from '../../api/features'
import { keys } from '../../data/queries'
import { AuthContext } from '../auth/authContext'
import { Sidebar } from './Sidebar'

// 테마 저장소(useSyncExternalStore)는 서버 렌더링에서 쓸 수 없어 계정 메뉴·테마 단추는 빼고 그린다
vi.mock('./AccountMenu', () => ({ AccountMenu: () => null }))
vi.mock('./ThemeToggle', () => ({ ThemeToggle: () => null }))

const user = { id: 'user-1', email: 'fixture@example.test' } as Me

function render(features: Features | 'pending' | 'error', graphMode: null | 'v1' | 'v2' = null) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  qc.setQueryData(keys.topics, { topics: [] })
  if (features === 'error') {
    // 받지 못한 상태: 데이터 없이 실패로 둔다
    qc.getQueryCache()
      .build(qc, { queryKey: keys.features })
      .setState({
        status: 'error',
        error: new Error('실패'),
      })
  } else if (features !== 'pending') {
    qc.setQueryData(keys.features, features)
  }
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <AuthContext.Provider value={{ user, logout: async () => {}, accountDeleted: () => {} }}>
        <Sidebar
          selectedNoteId={null}
          onSelectNote={() => {}}
          graphMode={graphMode}
          onOpenGraph={() => {}}
          onOpenGraphV2={() => {}}
          addingTopic={false}
          onAddingTopicChange={() => {}}
          onCreateNote={() => {}}
          creatingNote={false}
          onCollapse={() => {}}
          discoverOpen={false}
          onOpenDiscover={() => {}}
        />
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
}

describe('사이드바의 전체 그래프 v2 항목', () => {
  it('기능 플래그가 켜진 때만 "전체 그래프" 아래에 보인다', () => {
    const html = render({
      graphV2Enabled: true,
      graphV2StarfieldEnabled: false,
      graphV2SandEnabled: false,
    })
    expect(html).toContain('전체 그래프 v2')
    expect(html.indexOf('>전체 그래프<')).toBeLessThan(html.indexOf('>전체 그래프 v2<'))
    expect(html).toContain('--depth:1')
  })

  it('꺼져 있거나, 받는 중이거나, 받지 못했으면 항목이 없다', () => {
    for (const state of [
      { graphV2Enabled: false, graphV2StarfieldEnabled: false, graphV2SandEnabled: false },
      'pending',
      'error',
    ] as const) {
      const html = render(state)
      expect(html).toContain('>전체 그래프<')
      expect(html).not.toContain('전체 그래프 v2')
    }
  })

  it('보고 있는 그래프 항목만 현재 위치로 표시한다', () => {
    const current = (html: string) =>
      html.match(/aria-current="true"[^>]*>.*?<span[^>]*>([^<]+)</)?.[1]
    expect(
      current(
        render(
          { graphV2Enabled: true, graphV2StarfieldEnabled: false, graphV2SandEnabled: false },
          'v1',
        ),
      ),
    ).toBe('전체 그래프')
    expect(
      current(
        render(
          { graphV2Enabled: true, graphV2StarfieldEnabled: false, graphV2SandEnabled: false },
          'v2',
        ),
      ),
    ).toBe('전체 그래프 v2')
    expect(
      render(
        { graphV2Enabled: true, graphV2StarfieldEnabled: false, graphV2SandEnabled: false },
        null,
      ),
    ).not.toContain('aria-current="true"')
  })
})

describe('사이드바 맨 아래 줄 (#143)', () => {
  it('새 주제·새 노트는 아이콘만 남는 너비에서도 이름을 aria-label로 갖는다', () => {
    const html = render('pending')
    expect(html).toContain('aria-label="새 주제"')
    expect(html).toContain('aria-label="새 노트"')
    // 너비를 재기 전(서버 렌더링)에는 글자를 보인다
    expect(html).toContain('data-icon-only="false"')
  })
})

describe('사이드바의 찾은 연결 항목 (connections_home, docs #63)', () => {
  const OFF: Features = {
    graphV2Enabled: false,
    graphV2StarfieldEnabled: false,
    graphV2SandEnabled: false,
  }

  function renderWith(features: Features, connections: boolean) {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    qc.setQueryData(keys.topics, { topics: [] })
    qc.setQueryData(keys.features, features)
    qc.setQueryData(keys.capabilities, {
      analysisEnabled: true,
      graphEnabled: true,
      discoveriesEnabled: true,
    })
    qc.setQueryData(keys.openRecommendations, { recommendations: [] })
    return renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <AuthContext.Provider value={{ user, logout: async () => {}, accountDeleted: () => {} }}>
          <Sidebar
            selectedNoteId={null}
            onSelectNote={() => {}}
            graphMode={null}
            onOpenGraph={() => {}}
            onOpenGraphV2={() => {}}
            addingTopic={false}
            onAddingTopicChange={() => {}}
            onCreateNote={() => {}}
            creatingNote={false}
            onCollapse={() => {}}
            discoverOpen={false}
            onOpenDiscover={() => {}}
            {...(connections && { connectionsOpen: true, onOpenConnections: () => {} })}
          />
        </AuthContext.Provider>
      </QueryClientProvider>,
    )
  }

  it('플래그가 꺼져 있으면 새 속성을 넘겨도 병합 전과 같은 사이드바다', () => {
    const before = renderWith(OFF, false)
    expect(renderWith(OFF, true)).toBe(before)
    expect(before).toContain('aria-label="발견"')
    expect(before).not.toContain('찾은 연결')
  })

  it('켜져 있으면 "발견" 자리에 "찾은 연결" 하나만 둔다', () => {
    const html = renderWith({ ...OFF, connectionsHomeEnabled: true }, true)
    expect(html).toContain('aria-label="찾은 연결"')
    expect(html).not.toContain('aria-label="발견"')
  })
})

describe('사이드바의 폴더 연결 입구 (folder_link, docs #63)', () => {
  const OFF: Features = {
    graphV2Enabled: false,
    graphV2StarfieldEnabled: false,
    graphV2SandEnabled: false,
  }
  /** 가져오기 줄: 사이드바 맨 아래 줄 바로 앞의 div */
  const importArea = (html: string) =>
    html.match(/<div class="_import_[^"]*">(.*?)<\/div><div[^>]*data-icon-only/)?.[1]

  it('꺼진 계정에는 입구가 없고 가져오기 줄은 버튼 하나 그대로다', () => {
    for (const state of [OFF, { ...OFF, connectionsHomeEnabled: true }, 'pending'] as const) {
      const html = render(state)
      expect(html).not.toContain('폴더 연결')
      const area = importArea(html)
      expect(area).toBeDefined()
      expect(area!.match(/<button/g)).toHaveLength(1)
      expect(area).toContain('가져오기</button>')
      expect(area).not.toContain('_importRow_')
    }
  })

  it('켜진 계정은 가져오기 옆에 폴더 연결이 있다', () => {
    const area = importArea(render({ ...OFF, folderLinkEnabled: true }))
    expect(area).toContain('_importRow_')
    expect(area!.match(/<button/g)).toHaveLength(2)
    expect(area).toContain('가져오기</button>')
    expect(area).toContain('폴더 연결</button>')
  })

  it('꺼진 계정의 사이드바는 켜진 계정에서 입구 줄만 뺀 것과 같다', () => {
    const off = render(OFF)
    const on = render({ ...OFF, folderLinkEnabled: true })
    const strip = (html: string) =>
      html.replace(/<div class="_import_[^"]*">.*?<\/div>(?=<div[^>]*data-icon-only)/, '')
    expect(strip(on)).toBe(strip(off))
  })
})
