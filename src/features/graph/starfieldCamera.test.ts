import { Matrix4, Vector4 } from 'three'
import { describe, expect, it } from 'vitest'
import {
  MAX_TILT,
  cameraFrustum,
  projectStar,
  starCamera,
  type StarCamera,
  type StarView,
} from './starfieldCamera'

const viewport = { width: 1280, height: 800 }

/** three.js가 실제로 쓰는 행렬로 비춘 화면 좌표 (셰이더와 같은 길) */
function projectWithThree(camera: StarCamera, x: number, y: number, z: number) {
  const f = cameraFrustum(camera)
  const projection = new Matrix4().makePerspective(f.left, f.right, f.top, f.bottom, f.near, f.far)
  const view = new Matrix4().makeTranslation(-f.position[0], -f.position[1], -f.position[2])
  const p = new Vector4(x, -y, z, 1).applyMatrix4(view).applyMatrix4(projection)
  const ndcX = p.x / p.w
  const ndcY = p.y / p.w
  return { x: ((ndcX + 1) / 2) * viewport.width, y: ((1 - ndcY) / 2) * viewport.height }
}

const views: StarView[] = [
  { x: 0, y: 0, k: 1 },
  { x: -420, y: 130, k: 2.6 },
  { x: 310, y: -90, k: 0.5 },
  { x: -1900, y: -1200, k: 4 },
]
const tilts = [
  { x: 0, y: 0 },
  { x: 1, y: -1 },
  { x: -0.4, y: 0.7 },
]
const points = [
  { x: 640, y: 400 },
  { x: 0, y: 0 },
  { x: 1280, y: 800 },
  { x: 233.5, y: 611.25 },
]

describe('별 무리 카메라', () => {
  it('z=0 평면의 점은 확대·이동·기울임과 관계없이 그래프 좌표와 1px 안에서 겹친다', () => {
    for (const view of views) {
      for (const tilt of tilts) {
        const camera = starCamera(view, viewport, tilt)
        for (const p of points) {
          const graphX = p.x * view.k + view.x
          const graphY = p.y * view.k + view.y
          const pure = projectStar(camera, p.x, p.y, 0)
          expect(Math.abs(pure.x - graphX)).toBeLessThan(1e-6)
          expect(Math.abs(pure.y - graphY)).toBeLessThan(1e-6)
          const gl = projectWithThree(camera, p.x, p.y, 0)
          expect(Math.abs(gl.x - graphX)).toBeLessThan(1)
          expect(Math.abs(gl.y - graphY)).toBeLessThan(1)
        }
      }
    }
  })

  it('깊이가 있는 별도 three.js 행렬과 순수 함수의 결과가 같다', () => {
    const camera = starCamera({ x: -200, y: 80, k: 1.7 }, viewport, { x: 0.6, y: -0.3 })
    for (const [x, y, z] of [
      [100, 200, -900],
      [900, -300, -3200],
      [640, 400, 300],
    ]) {
      const pure = projectStar(camera, x, y, z)
      const gl = projectWithThree(camera, x, y, z)
      expect(Math.abs(pure.x - gl.x)).toBeLessThan(0.01)
      expect(Math.abs(pure.y - gl.y)).toBeLessThan(0.01)
    }
  })

  it('확대하면 카메라가 앞으로 들어가 앞쪽 별은 지나가고 먼 별은 천천히 커진다', () => {
    const near = starCamera({ x: 0, y: 0, k: 1 }, viewport, { x: 0, y: 0 })
    const zoomed = starCamera({ x: -640, y: -400, k: 2 }, viewport, { x: 0, y: 0 })
    expect(zoomed.eyeZ).toBeCloseTo(near.eyeZ / 2)
    const front = near.eyeZ * 0.6
    expect(projectStar(near, 640, 400, front).depth).toBeGreaterThan(0)
    expect(projectStar(zoomed, 640, 400, front).depth).toBeLessThan(0)
    const far = -near.focal * 2
    const grow = projectStar(zoomed, 640, 400, far).scale / projectStar(near, 640, 400, far).scale
    // 평면(2배)보다 훨씬 느리게 커진다
    expect(grow).toBeGreaterThan(1)
    expect(grow).toBeLessThan(1.4)
  })

  it('끌어 옮기면 먼 별일수록 덜 움직인다 (깊이에 따른 패럴랙스)', () => {
    const a = starCamera({ x: 0, y: 0, k: 1 }, viewport, { x: 0, y: 0 })
    const b = starCamera({ x: 100, y: 0, k: 1 }, viewport, { x: 0, y: 0 })
    const move = (z: number) => projectStar(b, 300, 300, z).x - projectStar(a, 300, 300, z).x
    expect(move(0)).toBeCloseTo(100)
    expect(move(-a.focal)).toBeCloseTo(50)
    expect(move(-a.focal * 3)).toBeCloseTo(25)
  })

  it('포인터 기울임은 2도 이내이고 평면 밖의 별만 움직인다', () => {
    const level = starCamera({ x: 0, y: 0, k: 1 }, viewport, { x: 0, y: 0 })
    const tilted = starCamera({ x: 0, y: 0, k: 1 }, viewport, { x: 3, y: 0 })
    const angle = Math.atan2(tilted.eyeX - level.eyeX, level.eyeZ)
    expect(angle).toBeCloseTo(MAX_TILT)
    const deep = -level.focal * 2
    expect(projectStar(tilted, 640, 400, deep).x).not.toBeCloseTo(
      projectStar(level, 640, 400, deep).x,
    )
  })
})
