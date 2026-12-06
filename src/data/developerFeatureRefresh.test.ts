import { QueryClient } from '@tanstack/react-query'
import { beforeEach, describe, expect, it } from 'vitest'
import type { DeveloperFeature } from '../api'
import { afterDeveloperFeatureSet, keys } from './queries'

const feature = (key: string, enabled: boolean): DeveloperFeature => ({
  key,
  enabled,
  updatedBy: null,
  updatedAt: '2026-12-01T00:00:00Z',
})

describe('기능 플래그를 바꾼 뒤 다시 받는 것', () => {
  let qc: QueryClient
  const stale = (key: readonly unknown[]) => qc.getQueryState(key)?.isInvalidated

  beforeEach(() => {
    qc = new QueryClient()
    qc.setQueryData(keys.features, { graphV2Enabled: true })
    qc.setQueryData(keys.openRecommendations, { recommendations: [] })
    qc.setQueryData(keys.bridges, { topics: [], bridges: [] })
    qc.setQueryData(keys.developerFeatures('dev'), {
      features: [feature('graph_v2', true), feature('analogy', true)],
    })
  })

  it('비슷한 개념 추천을 바꾸면 추천 목록과 그래프 v2 연결도 다시 받는다', () => {
    afterDeveloperFeatureSet(qc, 'dev', feature('analogy', false))
    expect(stale(keys.features)).toBe(true)
    expect(stale(keys.openRecommendations)).toBe(true)
    expect(stale(keys.bridges)).toBe(true)
    expect(
      qc.getQueryData<{ features: DeveloperFeature[] }>(keys.developerFeatures('dev'))?.features,
    ).toEqual([feature('graph_v2', true), feature('analogy', false)])
  })

  it.each(['graph_v2', 'graph_v2_sand', 'graph_v2_starfield'])(
    '%s를 바꾸면 기능 플래그만 다시 받는다',
    (key) => {
      afterDeveloperFeatureSet(qc, 'dev', feature(key, false))
      expect(stale(keys.features)).toBe(true)
      expect(stale(keys.openRecommendations)).toBe(false)
      expect(stale(keys.bridges)).toBe(false)
    },
  )
})
