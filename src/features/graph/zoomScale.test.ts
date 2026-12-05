import { describe, expect, it, vi } from 'vitest'
import {
  createScaleStore,
  scalePercent,
  scaleToSlider,
  SLIDER_MAX,
  SLIDER_MIN,
  sliderKeyStep,
  sliderToScale,
  ZOOM_MAX,
  ZOOM_MIN,
} from './zoomScale'

describe('배율과 슬라이더 값', () => {
  it('50%·100%·400%가 양 끝과 1/3 지점에 온다', () => {
    expect(scaleToSlider(ZOOM_MIN)).toBe(SLIDER_MIN)
    expect(scaleToSlider(1)).toBe(0)
    expect(scaleToSlider(ZOOM_MAX)).toBe(SLIDER_MAX)
    expect((0 - SLIDER_MIN) / (SLIDER_MAX - SLIDER_MIN)).toBeCloseTo(1 / 3)
  })

  it('범위 밖의 값은 양 끝으로 붙는다', () => {
    expect(sliderToScale(SLIDER_MIN - 50)).toBe(ZOOM_MIN)
    expect(sliderToScale(SLIDER_MAX + 50)).toBe(ZOOM_MAX)
    expect(scaleToSlider(10)).toBe(SLIDER_MAX)
  })

  it('슬라이더 값을 배율로 바꿨다가 되돌려도 같은 값이다', () => {
    for (const value of [SLIDER_MIN, -37, 0, 35, 100, SLIDER_MAX]) {
      expect(scaleToSlider(sliderToScale(value))).toBe(value)
    }
  })

  it('배율 표시는 반올림한 %다', () => {
    expect(scalePercent(1.274)).toBe(127)
    expect(scalePercent(0.5)).toBe(50)
  })

  it('방향키와 Page 키만 직접 처리한다', () => {
    expect(sliderKeyStep('ArrowRight')).toBeGreaterThan(0)
    expect(sliderKeyStep('ArrowDown')).toBeLessThan(0)
    expect(sliderKeyStep('PageUp')).toBeGreaterThan(sliderKeyStep('ArrowUp')!)
    expect(sliderKeyStep('Home')).toBeNull()
  })
})

describe('createScaleStore', () => {
  it('값이 바뀔 때만 알리고 구독을 끊으면 알리지 않는다', () => {
    const store = createScaleStore()
    const listener = vi.fn()
    const off = store.subscribe(listener)
    store.set(1)
    expect(listener).not.toHaveBeenCalled()
    store.set(1.5)
    expect(store.get()).toBe(1.5)
    expect(listener).toHaveBeenCalledTimes(1)
    off()
    store.set(2)
    expect(listener).toHaveBeenCalledTimes(1)
  })
})
