import { describe, expect, it } from 'vitest'
import { packLinkState } from './fieldEngine'

/** 셰이더의 linkDrawn, linkPresence와 같은 계산 (float32로 넘어간다) */
function unpack(w: number) {
  const v = Math.fround(w)
  const drawn = Math.floor(v / 1024 + 0.5 / 1024) / 1023
  const presence = (v - Math.floor(v / 1024 + 0.5 / 1024) * 1024) / 1023
  return { drawn, presence }
}

describe('packLinkState', () => {
  it('그려진 정도와 나타난 정도를 float32 하나에 담고 1/1023 안으로 되돌린다', () => {
    for (const drawn of [0, 0.001, 0.25, 0.5, 0.999, 1])
      for (const presence of [0, 0.3, 0.75, 1]) {
        const back = unpack(packLinkState(drawn, presence))
        expect(Math.abs(back.drawn - drawn)).toBeLessThanOrEqual(0.5 / 1023 + 1e-9)
        expect(Math.abs(back.presence - presence)).toBeLessThanOrEqual(0.5 / 1023 + 1e-9)
      }
  })

  it('범위를 벗어난 값은 0 … 1로 자른다', () => {
    expect(unpack(packLinkState(2, -1))).toEqual({ drawn: 1, presence: 0 })
  })
})
