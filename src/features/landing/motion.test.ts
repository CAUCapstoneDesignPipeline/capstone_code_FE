import { describe, expect, it } from 'vitest'
import {
  countUpText,
  lerpStep,
  normalizedPointer,
  pinnedProgress,
  pointInRect,
  sceneAt,
  segment,
  settled,
} from './motion'

describe('segment', () => {
  it('구간 앞은 0, 안은 비례, 뒤는 1', () => {
    expect(segment(0.1, 0.25, 0.5)).toBe(0)
    expect(segment(0.375, 0.25, 0.5)).toBeCloseTo(0.5)
    expect(segment(0.9, 0.25, 0.5)).toBe(1)
  })

  it('길이가 0인 구간은 끝을 넘으면 1', () => {
    expect(segment(0.5, 0.5, 0.5)).toBe(1)
    expect(segment(0.4, 0.5, 0.5)).toBe(0)
  })
})

describe('sceneAt', () => {
  it('네 장면을 고르게 나누고 끝은 마지막 장면이다', () => {
    expect(sceneAt(0, 4)).toBe(0)
    expect(sceneAt(0.24, 4)).toBe(0)
    expect(sceneAt(0.25, 4)).toBe(1)
    expect(sceneAt(0.74, 4)).toBe(2)
    expect(sceneAt(1, 4)).toBe(3)
  })

  it('범위를 벗어난 값은 처음과 끝으로 묶는다', () => {
    expect(sceneAt(-3, 4)).toBe(0)
    expect(sceneAt(7, 4)).toBe(3)
  })
})

describe('pinnedProgress', () => {
  it('구간이 화면 위에 닿기 전은 0, 다 지나가면 1', () => {
    expect(pinnedProgress(200, 4000, 1000)).toBe(0)
    expect(pinnedProgress(-1500, 4000, 1000)).toBeCloseTo(0.5)
    expect(pinnedProgress(-9000, 4000, 1000)).toBe(1)
  })

  it('구간이 화면보다 짧으면 위에 닿는 순간 1', () => {
    expect(pinnedProgress(10, 600, 1000)).toBe(0)
    expect(pinnedProgress(0, 600, 1000)).toBe(1)
  })
})

describe('countUpText', () => {
  it('끝나면 최종 문구 그대로', () => {
    expect(countUpText('89.4%', 1)).toBe('89.4%')
    expect(countUpText('9 / 14명', 1)).toBe('9 / 14명')
  })

  it('처음에는 0이고 소수 자릿수를 유지한다', () => {
    expect(countUpText('89.4%', 0)).toBe('0.0%')
    expect(countUpText('67.3%', 0.5)).toMatch(/^\d+\.\d%$/)
  })

  it('첫 숫자만 올리고 나머지 글자는 그대로 둔다', () => {
    expect(countUpText('9 / 14명', 0)).toBe('0 / 14명')
  })

  it('숫자가 없으면 그대로', () => {
    expect(countUpText('없음', 0.3)).toBe('없음')
  })
})

describe('lerpStep', () => {
  it('프레임 간격이 달라도 같은 시간 뒤에는 같은 자리에 닿는다', () => {
    let a = 0
    for (let i = 0; i < 6; i++) a = lerpStep(a, 1, 8, 1000 / 60)
    let b = 0
    for (let i = 0; i < 3; i++) b = lerpStep(b, 1, 8, 1000 / 30)
    expect(a).toBeCloseTo(b, 6)
  })

  it('목표를 넘지 않고 다가간다', () => {
    const next = lerpStep(0, 1, 8, 16)
    expect(next).toBeGreaterThan(0)
    expect(next).toBeLessThan(1)
    expect(settled(lerpStep(0.9995, 1, 8, 16), 1)).toBe(true)
  })
})

describe('pointer helpers', () => {
  it('화면 가운데는 0, 모서리는 ±1', () => {
    expect(normalizedPointer(500, 400, 1000, 800)).toEqual({ x: 0, y: 0 })
    expect(normalizedPointer(0, 800, 1000, 800)).toEqual({ x: -1, y: 1 })
    expect(normalizedPointer(10, 10, 0, 0)).toEqual({ x: 0, y: 0 })
  })

  it('사각형 안팎을 가린다', () => {
    const rect = { left: 10, top: 10, right: 110, bottom: 60 }
    expect(pointInRect(50, 30, rect)).toBe(true)
    expect(pointInRect(5, 30, rect)).toBe(false)
  })
})
