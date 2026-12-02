// 전체 그래프 v2의 별 무리 카메라 (3D 별 무리 적용계획 4.3). DOM·WebGL에 기대지 않는 순수 함수만 둔다.
//
// 좌표: 별 무리의 공간은 그래프와 같은 CSS 픽셀 좌표(원점 왼쪽 위, y 아래쪽)에 깊이 z를 더한 것이다. z가 크면 화면 쪽(가깝다).
// 그래프는 z=0 평면에 놓인다. 카메라는 z=0 평면이 d3-zoom의 확대·이동(x, y, k)과 꼭 같게 화면에 비치도록 둔다:
//   - 확대 k: 카메라와 평면 사이 거리를 focal / k로 줄인다 (앞으로 들어간다).
//   - 이동과 포인터 기울임: 카메라를 옆으로 옮기되, 화면 사각형이 늘 같은 평면 영역을 비추도록 비대칭 시야(off-axis)를 쓴다.
// 그래서 z=0 평면의 점은 어떤 상태에서도 그래프 좌표와 같은 자리에 찍히고, 깊이가 다른 별만 다른 속도로 움직인다.

export interface StarView {
  /** d3-zoom의 이동과 확대 */
  x: number
  y: number
  k: number
}

export interface StarViewport {
  width: number
  height: number
}

/** 포인터 기울임 (-1 … 1, 가운데가 0) */
export interface StarTilt {
  x: number
  y: number
}

export interface StarCamera {
  /** 눈의 자리 (그래프 좌표, z는 평면에서 떨어진 거리) */
  eyeX: number
  eyeY: number
  eyeZ: number
  /** 확대 1에서 평면까지의 거리 (px). 별의 원근 크기의 기준 */
  focal: number
  k: number
  /** 화면 사각형의 z=0 평면 영역 (그래프 좌표) */
  planeLeft: number
  planeRight: number
  planeTop: number
  planeBottom: number
  near: number
  far: number
}

/** 확대 1에서 평면까지의 거리 ÷ 화면의 긴 변. 작을수록 원근이 세다 */
export const FOCAL_RATIO = 1.15
/** 포인터 기울임의 최대 각도 (라디안). 설계: 2도 이내 */
export const MAX_TILT = (2 * Math.PI) / 180

export function focalLength(viewport: StarViewport): number {
  return Math.max(1, Math.max(viewport.width, viewport.height) * FOCAL_RATIO)
}

/** 확대·이동·기울임으로 카메라를 정한다 */
export function starCamera(view: StarView, viewport: StarViewport, tilt: StarTilt): StarCamera {
  const focal = focalLength(viewport)
  const k = view.k > 0 ? view.k : 1
  const eyeZ = focal / k
  const planeLeft = -view.x / k
  const planeRight = (viewport.width - view.x) / k
  const planeTop = -view.y / k
  const planeBottom = (viewport.height - view.y) / k
  // 평면 위 화면 가운데의 바로 위에서, 기울인 만큼 옆으로 비켜 선다 (평면은 그대로 비친다)
  const shift = Math.tan(MAX_TILT) * eyeZ
  const clampTilt = (v: number) => Math.max(-1, Math.min(1, v))
  return {
    eyeX: (planeLeft + planeRight) / 2 + clampTilt(tilt.x) * shift,
    eyeY: (planeTop + planeBottom) / 2 + clampTilt(tilt.y) * shift,
    eyeZ,
    focal,
    k,
    planeLeft,
    planeRight,
    planeTop,
    planeBottom,
    near: Math.max(0.5, eyeZ * 0.01),
    far: eyeZ + focal * 6,
  }
}

export interface ProjectedStar {
  /** 화면 좌표 (CSS px, 캔버스 왼쪽 위 기준) */
  x: number
  y: number
  /** 눈에서 별까지의 깊이. 0 이하면 카메라 뒤다 */
  depth: number
  /** 그 깊이에서 1px 길이가 화면에서 몇 px인지 (focal / depth) */
  scale: number
}

/** 별 하나를 화면에 비춘다. 셰이더의 계산과 같다 */
export function projectStar(camera: StarCamera, x: number, y: number, z: number): ProjectedStar {
  const depth = camera.eyeZ - z
  const ratio = camera.eyeZ / depth
  const wx = (x - camera.eyeX) * ratio + camera.eyeX
  const wy = (y - camera.eyeY) * ratio + camera.eyeY
  return {
    x: (wx - camera.planeLeft) * camera.k,
    y: (wy - camera.planeTop) * camera.k,
    depth,
    scale: camera.focal / depth,
  }
}

/**
 * WebGL 쪽 카메라 값: 눈은 y가 위쪽인 공간(Y = -y)에 두고 -z를 본다. frustum은 가까운 면에서의 비대칭 시야다
 * (three.js Matrix4.makePerspective(left, right, top, bottom, near, far)에 그대로 넣는다).
 */
export function cameraFrustum(camera: StarCamera) {
  const s = camera.near / camera.eyeZ
  return {
    position: [camera.eyeX, -camera.eyeY, camera.eyeZ] as const,
    left: (camera.planeLeft - camera.eyeX) * s,
    right: (camera.planeRight - camera.eyeX) * s,
    top: (camera.eyeY - camera.planeTop) * s,
    bottom: (camera.eyeY - camera.planeBottom) * s,
    near: camera.near,
    far: camera.far,
  }
}
