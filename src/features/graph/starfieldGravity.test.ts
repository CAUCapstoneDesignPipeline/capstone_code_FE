import { describe, expect, it } from 'vitest'
import {
  MAX_OFFSET,
  PULL_RADIUS,
  createGravity,
  gravityTuning,
  stepGravity,
  tuneGravity,
} from './starfieldGravity'

function run(
  homes: number[],
  pointer: { x: number; y: number } | null,
  seconds: number,
  gravity = createGravity(homes.length / 2),
) {
  const weights = new Float32Array(homes.length / 2).fill(1)
  let moving = false
  for (let t = 0; t < seconds; t += 1 / 60) {
    moving = stepGravity(gravity, new Float32Array(homes), weights, pointer, 1 / 60)
  }
  return { gravity, moving }
}

describe('별 무리의 포인터 중력', () => {
  it('포인터 가까운 별은 포인터 쪽으로 약하게 끌려가고, 끌려가는 거리에 상한이 있다', () => {
    const { gravity } = run([100, 100], { x: 100 + PULL_RADIUS, y: 100 }, 3)
    expect(gravity.offset[0]).toBeGreaterThan(8)
    expect(gravity.offset[0]).toBeLessThanOrEqual(MAX_OFFSET)
    expect(Math.abs(gravity.offset[1])).toBeLessThan(0.01)
  })

  it('멀리 있는 별은 거의 움직이지 않는다', () => {
    const { gravity } = run([100, 100], { x: 1300, y: 100 }, 3)
    expect(gravity.offset[0]).toBeLessThan(2)
  })

  it('포인터 바로 아래의 별도 한 점에 뭉치거나 값이 깨지지 않는다', () => {
    const { gravity } = run([100, 100, 101, 100], { x: 100, y: 100 }, 2)
    for (const v of gravity.offset) expect(Number.isFinite(v)).toBe(true)
    expect(Math.abs(gravity.offset[0])).toBeLessThan(2)
  })

  it('포인터가 떠나면 튀지 않고 천천히 제자리로 돌아와 멈춘다', () => {
    const { gravity } = run([100, 100], { x: 100 + PULL_RADIUS, y: 100 }, 3)
    const pulled = gravity.offset[0]
    // 0.3초 뒤에도 아직 절반 넘게 남아 있다 (천천히)
    run([100, 100], null, 0.3, gravity)
    expect(gravity.offset[0]).toBeGreaterThan(pulled * 0.5)
    // 반대쪽으로 넘어가지 않는다
    let min = Infinity
    for (let i = 0; i < 300; i++) {
      run([100, 100], null, 1 / 60, gravity)
      min = Math.min(min, gravity.offset[0])
    }
    expect(min).toBeGreaterThan(-0.5)
    const { moving } = run([100, 100], null, 4, gravity)
    expect(moving).toBe(false)
    expect(gravity.offset[0]).toBe(0)
  })

  it('시간이 흐르지 않은 걸음에서는 끌린 별을 제자리로 되돌리지 않는다', () => {
    const { gravity } = run([100, 100], { x: 100 + PULL_RADIUS, y: 100 }, 3)
    const pulled = gravity.offset[0]
    const weights = new Float32Array([1])
    expect(stepGravity(gravity, new Float32Array([100, 100]), weights, null, 0)).toBe(true)
    expect(stepGravity(gravity, new Float32Array([100, 100]), weights, null, -0.004)).toBe(true)
    expect(gravity.offset[0]).toBe(pulled)
  })

  it('끌려오는 빠르기를 올리면 더 빨리 끌려가지만 도착 거리와 돌아오는 빠르기는 같다', () => {
    const before = gravityTuning.pullSpeed
    try {
      const pointer = { x: 100 + PULL_RADIUS, y: 100 }
      tuneGravity({ pullSpeed: 1 })
      const slow = run([100, 100], pointer, 0.4).gravity.offset[0]
      const slowEnd = run([100, 100], pointer, 6).gravity.offset[0]
      tuneGravity({ pullSpeed: 4 })
      const fast = run([100, 100], pointer, 0.4).gravity.offset[0]
      const fastRun = run([100, 100], pointer, 6)
      expect(fast).toBeGreaterThan(slow * 1.5)
      expect(Math.abs(fastRun.gravity.offset[0] - slowEnd)).toBeLessThan(0.5)
      // 돌아올 때는 끌려오는 빠르기와 관계없다
      const back = (speed: number) => {
        tuneGravity({ pullSpeed: speed })
        const g = run([100, 100], pointer, 6).gravity
        run([100, 100], null, 0.5, g)
        return g.offset[0]
      }
      expect(Math.abs(back(1) - back(4))).toBeLessThan(0.5)
    } finally {
      tuneGravity({ pullSpeed: before })
    }
  })

  it('포인터가 멀어지면 끌렸던 별이 제자리로 돌아온다', () => {
    const { gravity } = run([100, 100], { x: 100 + PULL_RADIUS, y: 100 }, 3)
    run([100, 100], { x: 2000, y: 2000 }, 6, gravity)
    expect(Math.abs(gravity.offset[0])).toBeLessThan(1)
  })
})
