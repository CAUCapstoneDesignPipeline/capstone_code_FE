import { describe, expect, it } from 'vitest'
import { GRAPH_OFF_MESSAGE, graphLost } from './graphMode'

const flags = (graphV2Enabled: boolean) => ({
  graphV2Enabled,
  graphV2StarfieldEnabled: false,
  graphV2SandEnabled: false,
})

describe('전체 그래프를 보는 중에 기능 플래그가 꺼지면 노트 편집기로 돌아간다', () => {
  it('그래프를 보는 중 플래그가 꺼지거나 값이 없으면 돌려보낸다', () => {
    expect(graphLost(true, flags(false))).toBe(true)
    expect(graphLost(true, undefined)).toBe(true)
  })

  it('켜져 있거나 그래프가 아닌 화면이면 그대로 둔다', () => {
    expect(graphLost(true, flags(true))).toBe(false)
    expect(graphLost(false, flags(false))).toBe(false)
  })

  it('토스트 문구에 버전 표기가 없다', () => {
    expect(GRAPH_OFF_MESSAGE).toBe('전체 그래프가 꺼졌습니다')
  })
})
