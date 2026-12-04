import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ApiError } from '../../api'
import type { DeveloperFeature } from '../../api/features'
import { DeveloperFeaturesView } from './DeveloperFeatureSettings'
import {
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
