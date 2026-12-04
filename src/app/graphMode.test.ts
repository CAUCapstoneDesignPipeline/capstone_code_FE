import { describe, expect, it } from 'vitest'
import { GRAPH_V2_OFF_MESSAGE, graphV2Lost } from './graphMode'

describe('전체 그래프 v2를 보는 중에 기능 플래그가 꺼지면 v1으로 돌아간다', () => {
  it('v2를 보는 중 플래그가 꺼지거나 값이 없으면 돌려보낸다', () => {
    expect(
      graphV2Lost('v2', {
        graphV2Enabled: false,
        graphV2StarfieldEnabled: false,
        graphV2SandEnabled: false,
      }),
    ).toBe(true)
    expect(graphV2Lost('v2', undefined)).toBe(true)
  })

  it('켜져 있거나 v2가 아닌 화면이면 그대로 둔다', () => {
    expect(
      graphV2Lost('v2', {
        graphV2Enabled: true,
        graphV2StarfieldEnabled: false,
        graphV2SandEnabled: false,
      }),
    ).toBe(false)
    expect(
      graphV2Lost('v1', {
        graphV2Enabled: false,
        graphV2StarfieldEnabled: false,
        graphV2SandEnabled: false,
      }),
    ).toBe(false)
    expect(
      graphV2Lost(null, {
        graphV2Enabled: false,
        graphV2StarfieldEnabled: false,
        graphV2SandEnabled: false,
      }),
    ).toBe(false)
  })

  it('토스트 문구는 설계서 그대로다', () => {
    expect(GRAPH_V2_OFF_MESSAGE).toBe('전체 그래프 v2가 꺼졌습니다')
  })
})
