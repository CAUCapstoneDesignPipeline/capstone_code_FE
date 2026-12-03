import { describe, expect, it } from 'vitest'
import { floorWorld } from './sandFloor'
import { projectStar, starCamera } from './starfieldCamera'

describe('floorWorld', () => {
  it('바닥(z = 0)의 점은 확대·이동·기울임과 관계없이 그래프와 같은 자리에 비친다', () => {
    const viewport = { width: 1280, height: 800 }
    for (const view of [
      { x: 0, y: 0, k: 1 },
      { x: 137.4, y: -61.2, k: 0.5 },
      { x: -820.25, y: 410.75, k: 4 },
    ])
      for (const tilt of [
        { x: 0, y: 0 },
        { x: 1, y: -1 },
      ]) {
        const camera = starCamera(view, viewport, tilt)
        for (const [sx, sy] of [
          [0, 0],
          [640.5, 400.25],
          [1279, 799],
        ]) {
          const [wx, wy] = floorWorld(camera, sx, sy)
          // 그래프 엔진(d3-zoom)이 같은 그래프 좌표를 그리는 자리
          expect(wx * view.k + view.x).toBeCloseTo(sx, 6)
          expect(wy * view.k + view.y).toBeCloseTo(sy, 6)
          // 별·알갱이 셰이더와 같은 비춤 계산으로도 같은 자리다
          const p = projectStar(camera, wx, wy, 0)
          expect(Math.abs(p.x - sx)).toBeLessThan(1e-6)
          expect(Math.abs(p.y - sy)).toBeLessThan(1e-6)
        }
      }
  })
})
