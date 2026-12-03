// 별 무리의 포인터 중력. 먼 별(빈 공간의 별)이 마우스 쪽으로 약하게 끌려가고, 마우스가 멀어지거나 화면을 떠나면
// 용수철처럼 천천히 제자리로 돌아온다. DOM·WebGL에 기대지 않는 순수 함수만 둔다.
//
// 계산은 화면 좌표(CSS px)에서 한다. 별마다 제자리(home: 그 프레임에 카메라로 비춘 자리)에서 떨어진 거리(offset)와
// 속도를 갖고, 셰이더는 비춘 자리에 offset만 더한다. 확대·이동으로 제자리가 바뀌어도 offset은 그대로 따라간다.

/** 끌림이 가장 센 거리 (px). 이보다 가까우면 약해져 별이 포인터에 뭉치지 않는다 */
export const PULL_RADIUS = 160
/** 가장 센 거리에서의 끌림 (px/s²). 반지름의 세 배 밖에서는 거의 없다. 가까운 별은 최대 이동까지 끌려간다 */
export const PULL_STRENGTH = 160
/** 제자리로 당기는 용수철 (1/s²)과 감쇠 (1/s). 감쇠가 임계값보다 조금 커서 튀지 않고 천천히 돌아온다 */
export const SPRING = 4
export const DAMPING = 2.08 * Math.sqrt(SPRING)
/** 끌려가는 거리의 상한 (px) */
export const MAX_OFFSET = 44
/**
 * 끌려가는 동안 시간이 흐르는 배율. 별이 지금보다 더 끌려가야 하는 동안만 이만큼 빨리 움직이고,
 * 제자리로 돌아오는 동안은 1배다. 도착하는 거리는 바뀌지 않고 빠르기만 바뀐다
 */
export const PULL_SPEED = 3
/** 주제 성단의 별이 끌리는 정도 (빈 공간의 별 = 1). 주제 행성 둘레에 남도록 약하게 둔다 */
export const CLUSTER_PULL = 0.2

/**
 * 지금 쓰는 값. 개발용 데모가 화면을 보며 세기를 고를 수 있게 바꿀 수 있다 (운영 화면은 기본값 그대로다).
 * damping을 따로 주지 않으면 spring에 맞춰 임계값보다 조금 크게 정한다 (튀지 않게)
 */
export const gravityTuning = {
  radius: PULL_RADIUS,
  strength: PULL_STRENGTH,
  spring: SPRING,
  damping: DAMPING,
  maxOffset: MAX_OFFSET,
  pullSpeed: PULL_SPEED,
  clusterPull: CLUSTER_PULL,
}

export const GRAVITY_DEFAULTS = { ...gravityTuning }

/** 값을 바꾼다 (개발용 데모). 바꾼 뒤의 값을 돌려준다 */
export function tuneGravity(values: Partial<typeof gravityTuning>) {
  Object.assign(gravityTuning, values)
  return { ...gravityTuning }
}

/** 복귀 빠르기(spring)를 바꾸고 감쇠를 그에 맞춘다 */
export function setGravitySpring(spring: number) {
  gravityTuning.spring = spring
  gravityTuning.damping = 2.08 * Math.sqrt(spring)
}

/** 한 걸음의 최대 길이 (s). 프레임이 길면 나눠서 계산한다 */
const MAX_STEP = 1 / 60
const REST = 0.03

export interface StarGravity {
  count: number
  /** 별 i의 (dx, dy) — 셰이더의 aOffset */
  offset: Float32Array
  velocity: Float32Array
}

export function createGravity(count: number): StarGravity {
  return { count, offset: new Float32Array(count * 2), velocity: new Float32Array(count * 2) }
}

/**
 * dt초만큼 나아간다. homes는 별 i의 제자리 (x, y), weights는 끌리는 정도(가까운 별일수록 크다).
 * pointer가 null이면 끌림 없이 제자리로만 돌아간다. 아직 움직이는 별이 있으면 true.
 */
export function stepGravity(
  gravity: StarGravity,
  homes: Float32Array,
  weights: Float32Array,
  pointer: { x: number; y: number } | null,
  dt: number,
): boolean {
  const { offset, velocity, count } = gravity
  let left = Math.max(0, Math.min(0.25, dt))
  // 시간이 흐르지 않았으면 그대로 둔다 (지금 움직이는 중인지만 알린다)
  if (left <= 1e-6) return pointer !== null || restless(gravity)
  const { radius, strength, spring, damping, maxOffset, pullSpeed } = gravityTuning
  let moving = false
  while (left > 1e-6) {
    const h = Math.min(MAX_STEP, left)
    left -= h
    moving = false
    for (let i = 0; i < count; i++) {
      const ix = i * 2
      const iy = ix + 1
      let ax = -spring * offset[ix] - damping * velocity[ix]
      let ay = -spring * offset[iy] - damping * velocity[iy]
      // 이 별의 걸음 길이. 끌림이 지금 자리에서 용수철보다 세면(더 끌려가야 하면) 빨리 움직인다
      let hs = h
      if (pointer) {
        const dx = pointer.x - (homes[ix] + offset[ix])
        const dy = pointer.y - (homes[iy] + offset[iy])
        const d = Math.hypot(dx, dy)
        if (d > 1e-3) {
          const r = d / radius
          // 가까우면 거리에 비례해 약해지고, 반지름을 지나면 빠르게 사라진다 (r = 1에서 가장 세다)
          const pull = strength * weights[i] * r * Math.exp(0.5 * (1 - r * r))
          ax += (dx / d) * pull
          ay += (dy / d) * pull
          const reach = Math.min(maxOffset, pull / spring)
          if (reach > Math.hypot(offset[ix], offset[iy]) + 0.5) hs = h * pullSpeed
        }
      }
      velocity[ix] += ax * hs
      velocity[iy] += ay * hs
      let ox = offset[ix] + velocity[ix] * hs
      let oy = offset[iy] + velocity[iy] * hs
      const len = Math.hypot(ox, oy)
      if (len > maxOffset) {
        ox *= maxOffset / len
        oy *= maxOffset / len
        velocity[ix] *= 0.5
        velocity[iy] *= 0.5
      }
      offset[ix] = ox
      offset[iy] = oy
      if (
        Math.abs(ox) > REST ||
        Math.abs(oy) > REST ||
        Math.abs(velocity[ix]) > REST ||
        Math.abs(velocity[iy]) > REST
      ) {
        moving = true
      }
    }
  }
  // 다 돌아왔으면 남은 아주 작은 값을 지워 정확히 제자리에 둔다
  if (!moving && !pointer) {
    offset.fill(0)
    velocity.fill(0)
  }
  return moving
}

function restless(gravity: StarGravity): boolean {
  const { offset, velocity } = gravity
  for (let i = 0; i < offset.length; i++) {
    if (Math.abs(offset[i]) > REST || Math.abs(velocity[i]) > REST) return true
  }
  return false
}
