import { describe, expect, it } from 'vitest'
import { pinchScale, WHEEL_LINE_PX, wheelPan, wheelZooms } from './bridgeWheel'

const page = { width: 800, height: 600 }
const wheel = (deltaX: number, deltaY: number, deltaMode = 0, shiftKey = false) => ({
  deltaX,
  deltaY,
  deltaMode,
  shiftKey,
})

describe('휠로 화면 이동', () => {
  it('픽셀 단위는 쓴 만큼 반대로 옮긴다', () => {
    expect(wheelPan(wheel(10, 30), page)).toEqual({ dx: -10, dy: -30 })
  })

  it('줄 단위는 한 줄을 픽셀로 바꾼다', () => {
    expect(wheelPan(wheel(0, 3, 1), page)).toEqual({ dx: 0, dy: -3 * WHEEL_LINE_PX })
  })

  it('페이지 단위는 그래프 영역 크기만큼 옮긴다', () => {
    expect(wheelPan(wheel(1, 1, 2), page)).toEqual({ dx: -800, dy: -600 })
  })

  it('Shift+세로 휠은 가로 이동이다', () => {
    expect(wheelPan(wheel(0, 40, 0, true), page)).toEqual({ dx: -40, dy: 0 })
  })

  it('맥처럼 이미 가로로 온 Shift+휠은 그대로 쓴다', () => {
    expect(wheelPan(wheel(40, 0, 0, true), page)).toEqual({ dx: -40, dy: 0 })
  })
})

describe('휠 확대 판정', () => {
  it('핀치(ctrlKey)와 Cmd+휠만 확대다', () => {
    expect(wheelZooms({ ctrlKey: true, metaKey: false })).toBe(true)
    expect(wheelZooms({ ctrlKey: false, metaKey: true })).toBe(true)
    expect(wheelZooms({ ctrlKey: false, metaKey: false })).toBe(false)
  })
})

describe('Safari 핀치 배율', () => {
  it('시작 배율에 곱하고 범위 안으로 자른다', () => {
    expect(pinchScale(1, 1.5, 0.5, 4)).toBe(1.5)
    expect(pinchScale(2, 3, 0.5, 4)).toBe(4)
    expect(pinchScale(1, 0.2, 0.5, 4)).toBe(0.5)
  })

  it('잘못된 scale이면 시작 배율을 지킨다', () => {
    expect(pinchScale(1.2, 0, 0.5, 4)).toBe(1.2)
    expect(pinchScale(1.2, Number.NaN, 0.5, 4)).toBe(1.2)
  })
})
