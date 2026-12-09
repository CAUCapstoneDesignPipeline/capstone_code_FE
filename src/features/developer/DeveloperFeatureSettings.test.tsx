import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, setSession } from '../../api'
import { setDeveloperFeature, type DeveloperFeature } from '../../api/features'
import { DeveloperFeaturesView, type AnalogyControls } from './DeveloperFeatureSettings'
import {
  ANALOGY_ALL_WARNING,
  CONVERT_HANDWRITING_ALL_WARNING,
  LINK_CARDS_ALL_WARNING,
  analogyConfirmText,
  analogyLevelOf,
  analogyLevelReducer,
  analogyLevelRequest,
  audienceConfirmText,
  audienceLevelRequest,
  audienceLevelsReducer,
  initialAudienceLevelStates,
  reminderConfirmText,
  type AudienceLevelState,
  initialAudienceLevelState,
  initialAnalogyLevelState,
  type AnalogyLevelState,
  featureConfirmText,
  featureSwitchReducer,
  featureSwitchesReducer,
  initialFeatureSwitch,
  initialFeatureSwitches,
  objectParticle,
  type FeatureSwitchState,
} from './developerFeatures'

const off: DeveloperFeature = {
  key: 'graph_v2',
  enabled: false,
  updatedBy: { id: 'dev-1', email: 'dev@example.test' },
  updatedAt: '2026-11-30T05:12:00Z',
}

const starfieldOff: DeveloperFeature = { ...off, key: 'graph_v2_starfield', updatedBy: null }

/** graph_v2 줄의 상태와 값을 정해 카드를 그린다. 별 무리 줄은 꺼진 채 처음 상태다 */
function view(state: FeatureSwitchState, feature: DeveloperFeature | undefined = off) {
  return renderToStaticMarkup(
    <DeveloperFeaturesView
      features={feature ? [feature, starfieldOff] : [starfieldOff]}
      loading={false}
      loadError={null}
      states={{ ...initialFeatureSwitches, graph_v2: state }}
      onRequest={() => {}}
      onConfirm={() => {}}
      onCancel={() => {}}
    />,
  )
}

describe('기능 설정 스위치의 흐름', () => {
  it('누르면 확인 창을 띄우고, 확인하면 저장 중이 되고, 성공하면 처음으로 돌아간다', () => {
    let s = featureSwitchReducer(initialFeatureSwitch, { type: 'request', enabled: true })
    expect(s.confirming).toBe(true)
    s = featureSwitchReducer(s, { type: 'confirm' })
    expect(s).toEqual({ confirming: null, saving: true, error: null })
    // 저장 중에는 다시 묻지 않는다
    expect(featureSwitchReducer(s, { type: 'request', enabled: false })).toBe(s)
    expect(featureSwitchReducer(s, { type: 'saved' })).toEqual(initialFeatureSwitch)
  })

  it('확인 창에서 취소하면 아무것도 저장하지 않는다', () => {
    const s = featureSwitchReducer(initialFeatureSwitch, { type: 'request', enabled: true })
    expect(featureSwitchReducer(s, { type: 'cancel' })).toEqual(initialFeatureSwitch)
    // 확인 창 없이 확인이 와도 저장하지 않는다
    expect(featureSwitchReducer(initialFeatureSwitch, { type: 'confirm' }).saving).toBeNull()
  })

  it('실패하면 오류를 남기고, 스위치는 서버 값(원래 값) 그대로 보인다', () => {
    let s = featureSwitchReducer(initialFeatureSwitch, { type: 'request', enabled: true })
    s = featureSwitchReducer(s, { type: 'confirm' })
    s = featureSwitchReducer(s, { type: 'failed', message: '서버 오류' })
    expect(s).toEqual({ confirming: null, saving: null, error: '서버 오류' })
    const html = view(s)
    expect(html).toContain('aria-checked="false"')
    expect(html).toContain('전체 그래프 v2를 바꾸지 못했습니다. 서버 오류')
    expect(html).toContain('꺼짐')
  })
})

describe('기능 설정 카드', () => {
  it('현재 상태와 마지막으로 바꾼 계정·시각을 보인다', () => {
    const html = view(initialFeatureSwitch)
    expect(html).toContain('기능 설정')
    expect(html).toContain('role="switch"')
    expect(html).toContain('꺼짐 · 사용자에게 보이지 않습니다')
    expect(html).toContain('마지막 변경 dev@example.test')
    const on = view(initialFeatureSwitch, { ...off, enabled: true, updatedBy: null })
    expect(on).toContain('aria-checked="true"')
    expect(on).toContain('켜짐 · 모든 사용자에게 보입니다')
    expect(on).toContain('마지막 변경 없음')
  })

  it('저장 중에는 스위치를 막고 바꾸는 중임을 보인다 (낙관적으로 바꾸지 않는다)', () => {
    const html = view({ confirming: null, saving: true, error: null })
    expect(html).toMatch(/role="switch"[^>]*aria-checked="false"[^>]*disabled/)
    expect(html).toContain('켜는 중…')
  })

  it('켤 값을 고르면 확인 창을 띄운다', () => {
    const html = view({ confirming: true, saving: null, error: null })
    expect(html).toContain('<dialog')
    expect(html).toContain('모든 사용자에게 전체 그래프 v2가 보입니다. 켤까요?')
    expect(html).toContain('>켜기<')
  })

  it('켜고 끌 때의 확인 문구', () => {
    expect(featureConfirmText('graph_v2', true)).toBe(
      '모든 사용자에게 전체 그래프 v2가 보입니다. 켤까요?',
    )
    expect(featureConfirmText('graph_v2', false)).toContain('끌까요?')
    expect(featureConfirmText('graph_v2_sand', true)).toContain('모래알')
    expect(featureConfirmText('graph_v2_sand', false)).toContain('2D 배경으로 돌아갑니다')
    expect(featureConfirmText('graph_v2_starfield', true)).toContain('3D 별 무리')
    expect(featureConfirmText('graph_v2_starfield', false)).toContain('2D 배경으로 돌아갑니다')
  })

  it('별 무리 배경은 v2와 따로 스위치가 있고 따로 저장 중이 된다', () => {
    const html = view(initialFeatureSwitch)
    expect(html.match(/role="switch"/g)).toHaveLength(2)
    expect(html).toContain('전체 그래프 v2 별 무리 배경')
    let s = featureSwitchesReducer(initialFeatureSwitches, {
      key: 'graph_v2_starfield',
      action: { type: 'request', enabled: true },
    })
    s = featureSwitchesReducer(s, { key: 'graph_v2_starfield', action: { type: 'confirm' } })
    expect(s.graph_v2_starfield.saving).toBe(true)
    expect(s.graph_v2).toBe(initialFeatureSwitches.graph_v2)
    s = featureSwitchesReducer(s, {
      key: 'graph_v2_starfield',
      action: { type: 'failed', message: '끊김' },
    })
    const failed = renderToStaticMarkup(
      <DeveloperFeaturesView
        features={[off, starfieldOff]}
        loading={false}
        loadError={null}
        states={s}
        onRequest={() => {}}
        onConfirm={() => {}}
        onCancel={() => {}}
      />,
    )
    expect(failed).toContain('전체 그래프 v2 별 무리 배경을 바꾸지 못했습니다. 끊김')
    expect(objectParticle('전체 그래프 v2')).toBe('를')
  })

  it('불러오는 중·불러오지 못함·권한 없음', () => {
    const props = {
      features: undefined,
      states: initialFeatureSwitches,
      onRequest: () => {},
      onConfirm: () => {},
      onCancel: () => {},
    }
    expect(
      renderToStaticMarkup(<DeveloperFeaturesView {...props} loading loadError={null} />),
    ).toContain('불러오는 중')
    expect(
      renderToStaticMarkup(
        <DeveloperFeaturesView {...props} loading={false} loadError={new Error('끊김')} />,
      ),
    ).toContain('기능 설정을 불러오지 못했습니다. 끊김')
    const forbidden = renderToStaticMarkup(
      <DeveloperFeaturesView
        {...props}
        loading={false}
        loadError={new ApiError('FORBIDDEN', '권한 없음', 403)}
      />,
    )
    expect(forbidden).toContain('개발자 계정만')
    expect(forbidden).not.toContain('role="switch"')
  })
})

const analogyOff: DeveloperFeature = {
  key: 'analogy',
  enabled: false,
  audience: 'developers',
  updatedBy: { id: 'dev-1', email: 'dev@example.test' },
  updatedAt: '2026-12-01T05:12:00Z',
}
const analogyDevelopers: DeveloperFeature = { ...analogyOff, enabled: true }
const analogyAll: DeveloperFeature = { ...analogyOff, enabled: true, audience: 'all' }

const noop: AnalogyControls = {
  state: initialAnalogyLevelState,
  onRequest: () => {},
  onConfirm: () => {},
  onCancel: () => {},
}

function analogyView(
  feature: DeveloperFeature | undefined,
  state: AnalogyLevelState = initialAnalogyLevelState,
) {
  return renderToStaticMarkup(
    <DeveloperFeaturesView
      features={feature ? [off, starfieldOff, feature] : [off, starfieldOff]}
      loading={false}
      loadError={null}
      states={initialFeatureSwitches}
      onRequest={() => {}}
      onConfirm={() => {}}
      onCancel={() => {}}
      analogy={{ ...noop, state }}
    />,
  )
}

describe('비슷한 개념 추천 세 단계', () => {
  it('서버가 analogy 행을 주지 않으면 줄을 그리지 않고 기존 카드와 같다', () => {
    const before = view(initialFeatureSwitch)
    const withControls = analogyView(undefined)
    // 기존 view()는 graph_v2·별 무리 두 줄이다. analogy 컨트롤을 넘겨도 마크업이 같다
    expect(withControls).toBe(before)
    expect(withControls).not.toContain('비슷한 개념')
    expect(withControls).not.toContain('aria-pressed')
    // 행이 있어도 컨트롤을 넘기지 않은 호출(기존 호출)은 그리지 않는다
    const rowOnly = renderToStaticMarkup(
      <DeveloperFeaturesView
        features={[off, starfieldOff, analogyOff]}
        loading={false}
        loadError={null}
        states={initialFeatureSwitches}
        onRequest={() => {}}
        onConfirm={() => {}}
        onCancel={() => {}}
      />,
    )
    expect(rowOnly).toBe(before)
  })

  it('기존 스위치 줄은 analogy 줄이 있어도 같은 마크업으로 남는다', () => {
    const before = view(initialFeatureSwitch)
    const html = analogyView(analogyOff)
    // 기존 줄은 그대로 앞에 있고 analogy 줄은 그 뒤에 이어진다
    expect(html.startsWith(before.replace('</section>', ''))).toBe(true)
    expect(html.match(/role="switch"/g)).toHaveLength(2)
  })

  it('꺼짐·개발자 계정만·전체를 고르는 세 선택지를 보이고 지금 단계만 눌린다', () => {
    for (const [feature, checked] of [
      [analogyOff, '꺼짐'],
      [analogyDevelopers, '개발자 계정만'],
      [analogyAll, '전체'],
    ] as const) {
      const html = analogyView(feature)
      expect(html).toContain('비슷한 개념 추천')
      // 확인 창을 거치는 고르기라 radio가 아니라 눌림 상태를 가진 버튼 묶음이다
      expect(html).toMatch(/role="group" aria-labelledby="developer-feature-analogy"/)
      expect(html).not.toContain('role="radio')
      expect(html.match(/aria-pressed=/g)).toHaveLength(3)
      const levels = [...html.matchAll(/<button[^>]*aria-pressed="(true|false)"[^>]*>([^<]*)</g)]
      expect(levels.map((m) => m[2])).toEqual(['꺼짐', '개발자 계정만', '전체'])
      expect(levels.filter((m) => m[1] === 'true').map((m) => m[2])).toEqual([checked])
    }
    expect(analogyView(analogyOff)).toContain('꺼짐 · 사용자에게 보이지 않습니다')
    expect(analogyView(analogyDevelopers)).toContain('켜짐 · 개발자 계정에만 보입니다')
    expect(analogyView(analogyAll)).toContain('켜짐 · 모든 사용자에게 보입니다')
  })

  it('바꾼 계정과 시각을 기존 줄과 같은 문구로 보인다', () => {
    const html = analogyView(analogyOff)
    expect(html.match(/마지막 변경 dev@example\.test/g)).toHaveLength(2)
    expect(analogyView({ ...analogyOff, updatedBy: null })).toContain('마지막 변경 없음')
  })

  it('전체로 켜면 남을 수 있는 것을 선택지 곁에 늘 보인다', () => {
    expect(analogyView(analogyOff)).toContain(ANALOGY_ALL_WARNING)
    expect(ANALOGY_ALL_WARNING).toContain('되돌릴 수 없는 인용 블록')
  })

  it('저장 중에는 선택지를 막고 낙관적으로 바꾸지 않는다', () => {
    const html = analogyView(analogyOff, { confirming: null, saving: 'all', error: null })
    expect(html.match(/aria-pressed="(true|false)"[^>]*disabled/g)).toHaveLength(3)
    expect(html).toContain('켜는 중…')
    expect(html).toMatch(/aria-pressed="true"[^>]*disabled[^>]*>꺼짐</)
    expect(analogyView(analogyAll, { confirming: null, saving: 'off', error: null })).toContain(
      '끄는 중…',
    )
  })

  it('저장에 실패하면 오류를 남기고 서버 값 그대로 보인다', () => {
    let s = analogyLevelReducer(initialAnalogyLevelState, { type: 'request', level: 'all' })
    s = analogyLevelReducer(s, { type: 'confirm' })
    s = analogyLevelReducer(s, { type: 'failed', message: '서버 오류' })
    const html = analogyView(analogyDevelopers, s)
    expect(html).toContain('비슷한 개념 추천을 바꾸지 못했습니다. 서버 오류')
    expect(html).toMatch(/aria-pressed="true"[^>]*>개발자 계정만</)
  })

  it('단계를 서버 값에서 읽는다: 꺼짐, 켜짐+developers, 켜짐+all, audience가 없으면 개발자 계정만', () => {
    expect(analogyLevelOf(analogyOff)).toBe('off')
    expect(analogyLevelOf(analogyDevelopers)).toBe('developers')
    expect(analogyLevelOf(analogyAll)).toBe('all')
    expect(analogyLevelOf({ enabled: true })).toBe('developers')
    // 꺼져 있으면 audience가 all이어도 꺼짐이다
    expect(analogyLevelOf({ enabled: false, audience: 'all' })).toBe('off')
  })
})

describe('비슷한 개념 추천 단계를 바꾸는 흐름과 요청', () => {
  it('단계를 고르면 확인 창만 띄우고, 확인해야 저장하며, 취소하면 아무것도 보내지 않는다', () => {
    let s = analogyLevelReducer(initialAnalogyLevelState, { type: 'request', level: 'all' })
    expect(s).toEqual({ confirming: 'all', saving: null, error: null })
    expect(analogyLevelReducer(s, { type: 'cancel' })).toEqual(initialAnalogyLevelState)
    // 확인 창 없이 확인이 와도 저장하지 않는다
    expect(analogyLevelReducer(initialAnalogyLevelState, { type: 'confirm' }).saving).toBeNull()
    s = analogyLevelReducer(s, { type: 'confirm' })
    expect(s).toEqual({ confirming: null, saving: 'all', error: null })
    // 저장 중에는 다시 묻지 않는다
    expect(analogyLevelReducer(s, { type: 'request', level: 'off' })).toBe(s)
    expect(analogyLevelReducer(s, { type: 'saved' })).toEqual(initialAnalogyLevelState)
  })

  it('전체를 고르면 되돌릴 수 없는 블록 설명이 든 확인 창이 뜬다', () => {
    const html = analogyView(analogyDevelopers, { confirming: 'all', saving: null, error: null })
    expect(html).toContain('<dialog')
    expect(html).toContain('비슷한 개념 추천 전체로 켜기')
    expect(html).toContain('다른 사용자의 노트에 되돌릴 수 없는 인용 블록이 남을 수 있습니다')
    expect(html).toContain('>전체로 켜기<')
    expect(analogyConfirmText('all')).toContain('전체로 켤까요?')
    expect(analogyConfirmText('off')).toContain('인용 블록은 그대로 남습니다')
    expect(analogyConfirmText('developers')).toContain('개발자 계정에만')
    // 확인 창이 없으면 대화 상자도 없다
    expect(analogyView(analogyDevelopers)).not.toContain('<dialog')
  })

  it('단계마다 보내는 본문: 끄면 enabled만, 켜면 audience를 늘 함께', () => {
    expect(analogyLevelRequest('off')).toEqual({ enabled: false })
    expect(analogyLevelRequest('developers')).toEqual({ enabled: true, audience: 'developers' })
    expect(analogyLevelRequest('all')).toEqual({ enabled: true, audience: 'all' })
  })
})

describe('PUT /developer/features/analogy 본문', () => {
  const fetchMock = vi.fn()
  beforeEach(() => {
    vi.stubEnv('VITE_API_BASE_URL', 'http://api.test/api')
    vi.stubGlobal('fetch', fetchMock)
    fetchMock.mockImplementation(
      async () => new Response(JSON.stringify(analogyAll), { status: 200 }),
    )
    setSession({
      accessToken: 'test-developer',
      tokenType: 'Bearer',
      expiresIn: 1800,
      user: { id: 'dev', email: 'dev@example.test', displayName: 'dev', providers: ['google'] },
    })
  })
  afterEach(() => {
    setSession(null)
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    fetchMock.mockReset()
  })

  /** 화면이 하는 순서 그대로: 단계 고르기 → 확인 → 그 단계의 본문으로 저장 */
  async function choose(level: 'off' | 'developers' | 'all') {
    let s = analogyLevelReducer(initialAnalogyLevelState, { type: 'request', level })
    const confirming = s.confirming!
    s = analogyLevelReducer(s, { type: 'confirm' })
    expect(s.saving).toBe(level)
    const { enabled, audience } = analogyLevelRequest(confirming)
    await setDeveloperFeature('analogy', enabled, audience)
    const [url, options] = fetchMock.mock.calls.at(-1)!
    expect(url).toBe('http://api.test/api/developer/features/analogy')
    expect(options.method).toBe('PUT')
    return JSON.parse(options.body as string) as unknown
  }

  it('꺼짐 · 개발자 계정만 · 전체가 각각 계약의 본문을 보낸다', async () => {
    expect(await choose('off')).toEqual({ enabled: false })
    expect(await choose('developers')).toEqual({ enabled: true, audience: 'developers' })
    expect(await choose('all')).toEqual({ enabled: true, audience: 'all' })
  })

  it('기존 플래그는 audience 없이 enabled만 보낸다', async () => {
    await setDeveloperFeature('graph_v2', true)
    const [, options] = fetchMock.mock.calls[0]
    expect(JSON.parse(options.body as string)).toEqual({ enabled: true })
  })
})

const reminderOff: DeveloperFeature = { ...analogyOff, key: 'reminder' }
const reminderDevelopers: DeveloperFeature = { ...reminderOff, enabled: true }
const reminderAll: DeveloperFeature = { ...reminderOff, enabled: true, audience: 'all' }

function reminderView(
  features: DeveloperFeature[],
  state: AudienceLevelState = initialAudienceLevelState,
) {
  return renderToStaticMarkup(
    <DeveloperFeaturesView
      features={[off, starfieldOff, ...features]}
      loading={false}
      loadError={null}
      states={initialFeatureSwitches}
      onRequest={() => {}}
      onConfirm={() => {}}
      onCancel={() => {}}
      analogy={noop}
      reminder={{ ...noop, state }}
    />,
  )
}

describe('전에 배운 내용 알림 세 단계', () => {
  it('서버가 reminder 행을 주지 않으면 줄을 그리지 않는다', () => {
    const html = reminderView([analogyOff])
    expect(html).not.toContain('전에 배운 내용')
    expect(html).not.toContain('developer-feature-reminder')
    // 컨트롤을 넘기지 않은 호출은 행이 있어도 그리지 않는다
    const rowOnly = renderToStaticMarkup(
      <DeveloperFeaturesView
        features={[off, starfieldOff, analogyOff, reminderOff]}
        loading={false}
        loadError={null}
        states={initialFeatureSwitches}
        onRequest={() => {}}
        onConfirm={() => {}}
        onCancel={() => {}}
        analogy={noop}
      />,
    )
    expect(rowOnly).toBe(html)
  })

  it.each([
    [reminderOff, '꺼짐 · 사용자에게 보이지 않습니다', '꺼짐'],
    [reminderDevelopers, '켜짐 · 개발자 계정에만 보입니다', '개발자 계정만'],
    [reminderAll, '켜짐 · 모든 사용자에게 보입니다', '전체'],
  ])('서버가 준 단계를 눌린 채로 보인다', (feature, caption, pressedLabel) => {
    const html = reminderView([analogyOff, feature])
    expect(html).toContain('전에 배운 내용 알림')
    expect(html).toMatch(/role="group" aria-labelledby="developer-feature-reminder"/)
    const row = html.slice(html.indexOf('id="developer-feature-reminder"'))
    expect(row).toContain(caption)
    expect(row.match(/aria-pressed="true"/g)).toHaveLength(1)
    expect(row).toMatch(new RegExp(`aria-pressed="true"[^>]*>${pressedLabel}<`))
  })

  it('analogy 줄은 reminder 줄이 있어도 같은 마크업으로 남고 경고는 analogy에만 있다', () => {
    const analogyOnly = analogyView(analogyOff)
    const both = reminderView([analogyOff, reminderOff])
    expect(both.startsWith(analogyOnly.replace('</section>', ''))).toBe(true)
    expect(both.split(ANALOGY_ALL_WARNING)).toHaveLength(2)
    expect(both).not.toContain('developer-feature-reminder-warning')
  })

  it('저장 중 문구와 실패 문구를 보인다', () => {
    expect(reminderView([reminderOff], { confirming: null, saving: 'all', error: null })).toContain(
      '켜는 중…',
    )
    const html = reminderView([reminderAll], { confirming: null, saving: 'off', error: null })
    expect(html).toContain('끄는 중…')
    expect(html).toContain('disabled')
    const failed = reminderView([reminderOff], {
      confirming: null,
      saving: null,
      error: '서버 오류',
    })
    expect(failed).toContain('전에 배운 내용 알림을 바꾸지 못했습니다. 서버 오류')
  })

  it('고르면 확인 창에 analogy와 같은 문장 구조로 묻는다', () => {
    const html = reminderView([reminderDevelopers], {
      confirming: 'all',
      saving: null,
      error: null,
    })
    expect(html).toContain('전에 배운 내용 알림 전체로 켜기')
    expect(html).toContain(reminderConfirmText('all'))
    expect(reminderConfirmText('all')).toContain('전체로 켤까요?')
    expect(reminderConfirmText('off')).toContain('끌까요?')
    expect(reminderConfirmText('developers')).toContain('개발자 계정에만')
    expect(reminderView([reminderDevelopers])).not.toContain('<dialog')
  })
})

describe('PUT /developer/features/reminder 본문', () => {
  const fetchMock = vi.fn()
  beforeEach(() => {
    vi.stubEnv('VITE_API_BASE_URL', 'http://api.test/api')
    vi.stubGlobal('fetch', fetchMock)
    fetchMock.mockImplementation(
      async () => new Response(JSON.stringify(reminderAll), { status: 200 }),
    )
    setSession({
      accessToken: 'test-developer',
      tokenType: 'Bearer',
      expiresIn: 1800,
      user: { id: 'dev', email: 'dev@example.test', displayName: 'dev', providers: ['google'] },
    })
  })
  afterEach(() => {
    setSession(null)
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    fetchMock.mockReset()
  })

  it('꺼짐 · 개발자 계정만 · 전체가 각각 계약의 본문을 보낸다', async () => {
    const sent: unknown[] = []
    for (const level of ['off', 'developers', 'all'] as const) {
      const { enabled, audience } = audienceLevelRequest(level)
      await setDeveloperFeature('reminder', enabled, audience)
      const [url, options] = fetchMock.mock.calls.at(-1)!
      expect(url).toBe('http://api.test/api/developer/features/reminder')
      expect(options.method).toBe('PUT')
      sent.push(JSON.parse(options.body as string) as unknown)
    }
    expect(sent).toEqual([
      { enabled: false },
      { enabled: true, audience: 'developers' },
      { enabled: true, audience: 'all' },
    ])
  })
})

const homeOff: DeveloperFeature = { ...analogyOff, key: 'connections_home' }
const folderAll: DeveloperFeature = {
  ...analogyOff,
  key: 'folder_link',
  enabled: true,
  audience: 'all',
}

const tutorialOff: DeveloperFeature = { ...analogyOff, key: 'login_tutorial' }

describe('로그인 튜토리얼 세 단계 (FE #168)', () => {
  function tutorialView(features: DeveloperFeature[], withControls = true) {
    return renderToStaticMarkup(
      <DeveloperFeaturesView
        features={[off, starfieldOff, analogyOff, reminderOff, ...features]}
        loading={false}
        loadError={null}
        states={initialFeatureSwitches}
        onRequest={() => {}}
        onConfirm={() => {}}
        onCancel={() => {}}
        analogy={noop}
        reminder={noop}
        {...(withControls && { loginTutorial: noop })}
      />,
    )
  }

  it('서버가 행을 주면 세 단계 줄 맨 아래에 로그인 튜토리얼 줄을 그린다', () => {
    const html = tutorialView([tutorialOff])
    expect(html).toContain('id="developer-feature-login-tutorial"')
    expect(html.indexOf('전에 배운 내용 알림')).toBeLessThan(html.indexOf('로그인 튜토리얼'))
  })

  it('행이 없거나 컨트롤이 없으면 그리지 않아 화면이 지금과 같다', () => {
    const before = tutorialView([], false)
    expect(tutorialView([])).toBe(before)
    expect(tutorialView([tutorialOff], false)).toBe(before)
    expect(before).not.toContain('로그인 튜토리얼')
  })

  it('흐름은 다른 줄과 따로 돌고 확인 문구가 단계마다 다르다', () => {
    const asked = audienceLevelsReducer(initialAudienceLevelStates, {
      key: 'login_tutorial',
      action: { type: 'request', level: 'all' },
    })
    expect(asked.login_tutorial.confirming).toBe('all')
    expect(asked.reminder).toBe(initialAudienceLevelStates.reminder)
    expect(audienceConfirmText('login_tutorial', 'off')).toContain('끌까요?')
    expect(audienceConfirmText('login_tutorial', 'developers')).toContain('개발자 계정에만')
    expect(audienceConfirmText('login_tutorial', 'all')).toContain('전체로 켤까요?')
  })
})

describe('찾은 연결 첫 화면·폴더 연결 세 단계 (docs #63)', () => {
  function connectionsView(features: DeveloperFeature[], withControls = true) {
    return renderToStaticMarkup(
      <DeveloperFeaturesView
        features={[off, starfieldOff, analogyOff, reminderOff, ...features]}
        loading={false}
        loadError={null}
        states={initialFeatureSwitches}
        onRequest={() => {}}
        onConfirm={() => {}}
        onCancel={() => {}}
        analogy={noop}
        reminder={noop}
        {...(withControls && { connectionsHome: noop, folderLink: noop })}
      />,
    )
  }

  it('서버가 두 행을 주면 기존 세 단계 줄 아래에 두 줄을 더 그린다', () => {
    const html = connectionsView([homeOff, folderAll])
    expect(html).toContain('id="developer-feature-connections-home"')
    expect(html).toContain('id="developer-feature-folder-link"')
    expect(html.indexOf('전에 배운 내용 알림')).toBeLessThan(html.indexOf('찾은 연결 첫 화면'))
    expect(html.indexOf('찾은 연결 첫 화면')).toBeLessThan(html.indexOf('>폴더 연결<'))
    expect(html).toContain('켜짐 · 모든 사용자에게 보입니다')
  })

  it('행이 없거나(옛 서버·옵션 없는 가짜 서버) 컨트롤이 없으면 그리지 않아 화면이 지금과 같다', () => {
    const before = connectionsView([], false)
    expect(connectionsView([])).toBe(before)
    expect(connectionsView([homeOff, folderAll], false)).toBe(before)
    expect(before).not.toContain('찾은 연결')
  })

  it('두 줄의 흐름은 따로 돈다', () => {
    const asked = audienceLevelsReducer(initialAudienceLevelStates, {
      key: 'connections_home',
      action: { type: 'request', level: 'developers' },
    })
    expect(asked.connections_home.confirming).toBe('developers')
    expect(asked.folder_link).toBe(initialAudienceLevelStates.folder_link)
    expect(asked.analogy).toBe(initialAudienceLevelStates.analogy)
  })

  it('끄면 첫 화면이 편집기로 돌아간다고 알린다', () => {
    expect(audienceConfirmText('connections_home', 'off')).toContain(
      '첫 화면이 편집기로 돌아갑니다',
    )
    expect(audienceConfirmText('folder_link', 'off')).toContain('읽기 전용으로 남습니다')
    expect(audienceConfirmText('analogy', 'all')).toBe(analogyConfirmText('all'))
  })
})

const findOff: DeveloperFeature = { ...analogyOff, key: 'in_note_find' }
const handwritingOff: DeveloperFeature = { ...analogyOff, key: 'convert_handwriting' }

describe('노트 안에서 찾기·필기 PDF 변환 세 단계 (docs #73)', () => {
  function newView(features: DeveloperFeature[], withControls = true) {
    return renderToStaticMarkup(
      <DeveloperFeaturesView
        features={[off, starfieldOff, analogyOff, reminderOff, tutorialOff, ...features]}
        loading={false}
        loadError={null}
        states={initialFeatureSwitches}
        onRequest={() => {}}
        onConfirm={() => {}}
        onCancel={() => {}}
        analogy={noop}
        reminder={noop}
        loginTutorial={noop}
        {...(withControls && { inNoteFind: noop, convertHandwriting: noop })}
      />,
    )
  }

  it('서버가 두 행을 주면 로그인 튜토리얼 줄 아래에 두 줄을 이 순서로 그린다', () => {
    const html = newView([findOff, handwritingOff])
    expect(html).toContain('id="developer-feature-in-note-find"')
    expect(html).toContain('id="developer-feature-convert-handwriting"')
    expect(html.indexOf('로그인 튜토리얼')).toBeLessThan(html.indexOf('노트 안에서 찾기'))
    expect(html.indexOf('노트 안에서 찾기')).toBeLessThan(html.indexOf('필기 PDF 변환'))
  })

  it('행이 없거나 컨트롤이 없으면 그리지 않아 화면이 지금과 같다', () => {
    const before = newView([], false)
    expect(newView([])).toBe(before)
    expect(newView([findOff, handwritingOff], false)).toBe(before)
    expect(before).not.toContain('필기 PDF 변환')
    expect(before).not.toContain('노트 안에서 찾기')
  })

  it('필기 PDF 변환은 전체 단계 곁에 외부 전송과 비용 경고를 늘 보이고, 노트 안에서 찾기는 경고가 없다', () => {
    const html = newView([findOff, handwritingOff])
    expect(html).toContain(CONVERT_HANDWRITING_ALL_WARNING)
    expect(html).toContain('외부 모델 회사로 전송되고 비용이 듭니다')
    expect(html.match(/외부 모델 회사로 전송/g)).toHaveLength(1)
    expect(html).toContain('aria-describedby="developer-feature-convert-handwriting-warning"')
    expect(html).not.toContain('developer-feature-in-note-find-warning')
  })

  it('흐름은 다른 줄과 따로 돈다', () => {
    const asked = audienceLevelsReducer(initialAudienceLevelStates, {
      key: 'convert_handwriting',
      action: { type: 'request', level: 'all' },
    })
    expect(asked.convert_handwriting.confirming).toBe('all')
    expect(asked.in_note_find).toBe(initialAudienceLevelStates.in_note_find)
    expect(asked.login_tutorial).toBe(initialAudienceLevelStates.login_tutorial)
  })

  it('확인 문구가 단계마다 다르고 필기 PDF 변환을 전체로 켤 때 경고를 말한다', () => {
    expect(audienceConfirmText('in_note_find', 'off')).toContain('브라우저의 찾기')
    expect(audienceConfirmText('in_note_find', 'developers')).toContain(
      '개발자 계정에만 노트 안에서 찾기가 보입니다',
    )
    expect(audienceConfirmText('in_note_find', 'all')).toContain('전체로 켤까요?')
    expect(audienceConfirmText('convert_handwriting', 'off')).toContain('이미 시작한 변환은')
    expect(audienceConfirmText('convert_handwriting', 'developers')).toContain(
      '개발자 계정에만 필기 PDF 변환이 보입니다',
    )
    const all = audienceConfirmText('convert_handwriting', 'all')
    expect(all).toContain(CONVERT_HANDWRITING_ALL_WARNING)
    expect(all).toContain('전체로 켤까요?')
    expect(audienceConfirmText('convert_handwriting', 'developers')).not.toContain(
      CONVERT_HANDWRITING_ALL_WARNING,
    )
  })
})

const linkCardsOff: DeveloperFeature = { ...analogyOff, key: 'link_cards' }

describe('연결형 카드 세 단계 (docs #92)', () => {
  function linkView(features: DeveloperFeature[], withControls = true) {
    return renderToStaticMarkup(
      <DeveloperFeaturesView
        features={[off, starfieldOff, analogyOff, handwritingOff, ...features]}
        loading={false}
        loadError={null}
        states={initialFeatureSwitches}
        onRequest={() => {}}
        onConfirm={() => {}}
        onCancel={() => {}}
        analogy={noop}
        convertHandwriting={noop}
        {...(withControls && { linkCards: noop })}
      />,
    )
  }

  it('서버가 행을 주면 필기 PDF 변환 줄 아래에 꺼짐 · 개발자 계정만 · 전체 줄을 그린다', () => {
    const html = linkView([linkCardsOff])
    expect(html).toContain('id="developer-feature-link-cards"')
    expect(html.indexOf('필기 PDF 변환')).toBeLessThan(html.indexOf('연결형 카드'))
    const row = html.slice(html.indexOf('id="developer-feature-link-cards"'))
    expect(row).toContain('aria-labelledby="developer-feature-link-cards"')
    expect(row).toContain('꺼짐 · 사용자에게 보이지 않습니다')
    expect(row).toMatch(/aria-pressed="true"[^>]*>꺼짐</)
    expect(row).toContain('개발자 계정만')
    expect(row).toContain('전체')
  })

  it('개발자 계정만 단계는 그 단계가 눌린 채로 보인다', () => {
    const html = linkView([{ ...linkCardsOff, enabled: true, audience: 'developers' }])
    const row = html.slice(html.indexOf('id="developer-feature-link-cards"'))
    expect(row).toContain('켜짐 · 개발자 계정에만 보입니다')
    expect(row).toMatch(/aria-pressed="true"[^>]*>개발자 계정만</)
  })

  it('행이 없거나 컨트롤이 없으면 그리지 않아 화면이 지금과 같다', () => {
    const before = linkView([], false)
    expect(linkView([])).toBe(before)
    expect(linkView([linkCardsOff], false)).toBe(before)
    expect(before).not.toContain('연결형 카드')
  })

  it('전체 단계 곁에 노트 문장이 밖으로 나간다는 경고를 늘 보인다', () => {
    const html = linkView([linkCardsOff])
    expect(html).toContain(LINK_CARDS_ALL_WARNING)
    expect(html).toContain('aria-describedby="developer-feature-link-cards-warning"')
  })

  it('흐름은 다른 줄과 따로 돌고, 확인 문구가 단계마다 다르다', () => {
    const asked = audienceLevelsReducer(initialAudienceLevelStates, {
      key: 'link_cards',
      action: { type: 'request', level: 'developers' },
    })
    expect(asked.link_cards.confirming).toBe('developers')
    expect(asked.analogy).toBe(initialAudienceLevelStates.analogy)
    expect(audienceConfirmText('link_cards', 'off')).toContain('노트에 넣은 인용 블록은 그대로')
    expect(audienceConfirmText('link_cards', 'developers')).toContain(
      '개발자 계정에만 연결형 카드가 보입니다',
    )
    expect(audienceConfirmText('link_cards', 'all')).toContain(LINK_CARDS_ALL_WARNING)
    expect(audienceConfirmText('link_cards', 'developers')).not.toContain(LINK_CARDS_ALL_WARNING)
  })
})
