import { describe, expect, it } from 'vitest'
import {
  SWEEP_DEPTH,
  SWEEP_REST,
  SweepGrid,
  sweepCover,
  sweepProfile,
  sweepRadius,
} from './sandSweep'

/** 600px/s로 0.5초 쓴다 (초당 60프레임). 확대 1배 */
function stroke(grid: SweepGrid, radius: number) {
  const dt = 1 / 60
  let x = 200
  const y = 300
  for (let f = 0; f < 30; f++) {
    const next = x + 600 * dt
    grid.stamp(x, y, next, y, radius)
    grid.step(dt)
    x = next
  }
}

describe('sweepProfile', () => {
  it('골은 가운데가 가장 깊고, 둑의 단면 넓이는 골과 같다', () => {
    const r = 14
    expect(sweepProfile(0, r)).toBeCloseTo(-SWEEP_DEPTH)
    let groove = 0
    let bank = 0
    for (let d = -3 * r; d <= 3 * r; d += 0.01) {
      const v = sweepProfile(Math.abs(d), r) ?? 0
      if (v < 0) groove -= v * 0.01
      else bank += v * 0.01
    }
    expect(Math.abs(bank - groove) / groove).toBeLessThan(0.01)
  })
})

describe('SweepGrid', () => {
  const size = 256
  const cover = size * 4
  const radius = sweepRadius(1, cover)

  it('600px/s로 쓴 자국이 골 깊이만큼 남는다', () => {
    const grid = new SweepGrid(size, cover)
    stroke(grid, radius)
    expect(grid.deepest()).toBeGreaterThan(SWEEP_DEPTH * 0.85)
  })

  it('쓴 뒤 6초 안에 90% 메워진다', () => {
    const grid = new SweepGrid(size, cover)
    stroke(grid, radius)
    const start = grid.deepest()
    for (let f = 0; f < 6 * 60; f++) grid.step(1 / 60)
    expect(grid.deepest()).toBeLessThan(start * 0.1)
  })

  it('찍은 골과 둑의 부피가 거의 같다 (모래를 밀어낼 뿐 없애지 않는다)', () => {
    const grid = new SweepGrid(size, cover)
    grid.stamp(300, 300, 400, 300, radius)
    let removed = 0
    for (const v of grid.height) if (v < 0) removed -= v
    expect(Math.abs(grid.volume()) / removed).toBeLessThan(0.15)
  })

  it('자국은 격자를 되풀이해 덮는 넓이로 이어진다 (경계를 넘어도 끊기지 않는다)', () => {
    const grid = new SweepGrid(size, cover)
    grid.stamp(cover - 10, 300, cover + 10, 300, radius)
    const s = cover / size
    const at = (x: number, y: number) => grid.height[Math.floor(y / s) * size + Math.floor(x / s)]
    expect(at(cover - 2, 300)).toBeLessThan(-SWEEP_DEPTH * 0.8)
    expect(at(2, 300)).toBeLessThan(-SWEEP_DEPTH * 0.8)
  })

  it('다 메워지기까지 기다리는 시간은 메우는 시간 상수의 다섯 배다', () => {
    expect(SWEEP_REST).toBeGreaterThan(6)
  })
})

describe('sweepCover', () => {
  it('확대 0.5배의 화면보다 넓다', () => {
    for (const viewport of [
      { width: 1280, height: 800 },
      { width: 2560, height: 1440 },
    ])
      expect(sweepCover(viewport)).toBeGreaterThan(Math.max(viewport.width, viewport.height) / 0.5)
  })
})
