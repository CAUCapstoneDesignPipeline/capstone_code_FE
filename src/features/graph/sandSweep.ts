// 라이트 모드 모래알의 쓸기 자국. 마우스가 지나간 자리에 골을 파고 양옆에 같은 부피의 둑을 쌓으며, 몇 초에 걸쳐 메워진다.
//
// 자국은 그래프 좌표에 고정된 높이 격자 D에 담는다. 격자는 SWEEP_TEXELS² 칸이고 한 변이 cover(그래프 px)인 넓이를
// 되풀이해 덮는다 (토러스). cover는 확대 0.5배의 화면보다 넓어 화면 안에서 자국이 겹쳐 보이지 않는다.
//   - 메우기: D ← D·e^(−dt/τ) + κ·dt·∇²D (줄어들며 옆으로 퍼진다)
//   - 찍기: 포인터의 이전 점 → 지금 점을 잇는 캡슐에 골(−)과 양옆 둑(+)을 낸다. 이미 더 깊은 골·더 높은 둑은 그대로 둔다
// 이 파일의 CPU 계산(SweepGrid)이 기준이고, GPU 셰이더(SWEEP_FRAGMENT)는 같은 식을 텍스처에서 한다.
// 알갱이는 D를 읽어 둑 쪽으로 밀려나고(+γ∇D) 높이가 D만큼 바뀌며, 바닥과 둔덕 면은 D의 기울기로 명암을 받는다.

/** 격자 한 변의 칸 수 */
export const SWEEP_TEXELS = 1024
/** 메우는 시간 상수 (s). 6초 뒤 남는 깊이는 e^(−6/τ) ≈ 8%보다 작다 (완료 기준 5: 6초 안에 90%) */
export const SWEEP_TAU = 2.4
/** 옆으로 퍼지는 빠르기 (칸²/s) */
export const SWEEP_SPREAD = 1.2
/** 골의 깊이 (그래프 px) */
export const SWEEP_DEPTH = 3
/** 둑의 높이: 단면에서 골의 넓이와 양옆 둑의 넓이가 같아지는 비율 (16/15 ÷ 2·0.6·16/15) */
export const BANK_RATIO = 1 / 1.2
/** 마지막으로 찍은 뒤 이만큼 지나면 다 메워진 것으로 보고 계산을 멈춘다 (s) */
export const SWEEP_REST = 5 * SWEEP_TAU

/** 격자가 덮는 넓이 (그래프 px). 확대 0.5배에서 화면 긴 변의 1.15배, 칸 하나가 3px보다 작아지지 않게 한다 */
export function sweepCover(viewport: { width: number; height: number }): number {
  const want = (Math.max(viewport.width, viewport.height) / 0.5) * 1.15
  return Math.max(SWEEP_TEXELS * 3, Math.ceil(want / SWEEP_TEXELS) * SWEEP_TEXELS)
}

/** 확대 k에서 골의 반지름 (그래프 px). 화면에서 손가락 굵기쯤(14px)이 되게 하되 칸 2.5개보다 가늘지 않게 한다 */
export function sweepRadius(k: number, cover: number): number {
  return Math.max((cover / SWEEP_TEXELS) * 2.5, Math.min(40, 14 / Math.max(0.25, k)))
}

/** 점 p에서 선분 a-b까지의 거리와, 선분 위로 내린 자리 t (0 … 1 밖이면 선분의 양 끝 너머) */
function segmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax
  const dy = by - ay
  const len2 = dx * dx + dy * dy
  const t = len2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / len2 : -1
  const c = Math.max(0, Math.min(1, t))
  return { d: Math.hypot(px - (ax + dx * c), py - (ay + dy * c)), side: t > 0 && t < 1 }
}

/**
 * 캡슐에서 거리 d인 곳의 자국 높이 (골은 −, 둑은 +, 밖은 null). 골: −G(1 − (d/r)²)², 둑: 1.6r 둘레 폭 0.6r의 같은 모양.
 * 단면의 넓이가 골 16r/15, 둑 양쪽 2·0.6r·16/15라 BANK_RATIO로 맞추면 부피가 같다
 */
export function sweepProfile(d: number, r: number): number | null {
  if (d < r) return -SWEEP_DEPTH * (1 - (d / r) ** 2) ** 2
  const u = (d - 1.6 * r) / (0.6 * r)
  if (Math.abs(u) < 1) return SWEEP_DEPTH * BANK_RATIO * (1 - u * u) ** 2
  return null
}

/** CPU 기준 구현. 시험과 GPU 셰이더의 기준이다 */
export class SweepGrid {
  readonly size: number
  readonly cover: number
  height: Float32Array
  private scratch: Float32Array

  constructor(size: number, cover: number) {
    this.size = size
    this.cover = cover
    this.height = new Float32Array(size * size)
    this.scratch = new Float32Array(size * size)
  }

  /** a → b 캡슐을 찍는다 (그래프 좌표). 가까운 되풀이 자리에 찍힌다 */
  stamp(ax: number, ay: number, bx: number, by: number, radius: number) {
    const { size, cover } = this
    const reach = radius * 2.2
    const s = cover / size
    const minX = Math.min(ax, bx) - reach
    const maxX = Math.max(ax, bx) + reach
    const minY = Math.min(ay, by) - reach
    const maxY = Math.max(ay, by) + reach
    for (let gj = Math.floor(minY / s); gj <= Math.ceil(maxY / s); gj++)
      for (let gi = Math.floor(minX / s); gi <= Math.ceil(maxX / s); gi++) {
        const i = ((gi % size) + size) % size
        const j = ((gj % size) + size) % size
        const { d, side } = segmentDistance((gi + 0.5) * s, (gj + 0.5) * s, ax, ay, bx, by)
        const v = sweepProfile(d, radius)
        // 둑은 선분의 양옆에만 쌓는다 (양 끝 둘레에 쌓으면 밀어낸 것보다 많아진다)
        if (v === null || (v > 0 && !side)) continue
        const k = j * size + i
        this.height[k] = v < 0 ? Math.min(this.height[k], v) : Math.max(this.height[k], v)
      }
  }

  /** dt초 메운다 */
  step(dt: number) {
    const { size } = this
    const h = this.height
    const out = this.scratch
    const decay = Math.exp(-dt / SWEEP_TAU)
    const spread = SWEEP_SPREAD * dt
    for (let j = 0; j < size; j++) {
      const up = ((j + size - 1) % size) * size
      const down = ((j + 1) % size) * size
      const row = j * size
      for (let i = 0; i < size; i++) {
        const left = (i + size - 1) % size
        const right = (i + 1) % size
        const c = h[row + i]
        const lap = h[row + left] + h[row + right] + h[up + i] + h[down + i] - 4 * c
        out[row + i] = (c + spread * lap) * decay
      }
    }
    this.scratch = h
    this.height = out
  }

  /** 가장 깊은 골의 깊이 (양수) */
  deepest(): number {
    let min = 0
    for (const v of this.height) min = Math.min(min, v)
    return -min
  }

  /** 높이의 합 (부피) */
  volume(): number {
    let sum = 0
    for (const v of this.height) sum += v
    return sum
  }
}

/** 격자를 한 걸음 메우고 캡슐을 찍는 GPU 패스. R: 높이 D, G: 갓 쓸린 정도 (1에서 빨리 줄어든다) */
export const SWEEP_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`

export const SWEEP_FRAGMENT = /* glsl */ `
uniform sampler2D uPrev;
uniform float uTexel;
uniform float uDecay;
uniform float uFresh;
uniform float uSpread;
uniform float uCover;
uniform vec2 uA;
uniform vec2 uB;
uniform float uRadius;
uniform float uStamp;
varying vec2 vUv;

void main() {
  vec2 c = texture2D(uPrev, vUv).rg;
  float l = texture2D(uPrev, vUv - vec2(uTexel, 0.0)).r;
  float r = texture2D(uPrev, vUv + vec2(uTexel, 0.0)).r;
  float d = texture2D(uPrev, vUv - vec2(0.0, uTexel)).r;
  float u = texture2D(uPrev, vUv + vec2(0.0, uTexel)).r;
  float h = (c.r + uSpread * (l + r + d + u - 4.0 * c.r)) * uDecay;
  float fresh = c.g * uFresh;
  if (uStamp > 0.5) {
    // 이 칸의 그래프 좌표를 a에서 가장 가까운 되풀이 자리로 옮겨 캡슐까지 잰다
    vec2 p = vUv * uCover;
    p = uA + (p - uA) - uCover * floor((p - uA) / uCover + 0.5);
    vec2 ab = uB - uA;
    float along = dot(p - uA, ab) / max(dot(ab, ab), 1e-6);
    float dist = length(p - (uA + ab * clamp(along, 0.0, 1.0)));
    if (dist < uRadius) {
      float q = 1.0 - (dist / uRadius) * (dist / uRadius);
      h = min(h, -${SWEEP_DEPTH.toFixed(1)} * q * q);
      fresh = 1.0;
    } else {
      float w = (dist - 1.6 * uRadius) / (0.6 * uRadius);
      // 둑은 선분의 양옆에만 쌓는다
      if (abs(w) < 1.0 && along > 0.0 && along < 1.0) {
        float q = 1.0 - w * w;
        h = max(h, ${(SWEEP_DEPTH * BANK_RATIO).toFixed(4)} * q * q);
        fresh = max(fresh, q);
      }
    }
  }
  gl_FragColor = vec4(h, fresh, 0.0, 1.0);
}
`

/** 알갱이·바닥이 자국을 읽는 GLSL. uSweep(텍스처), uSweepCover, uSweepOn이 있어야 한다 */
export const SWEEP_READ_GLSL = /* glsl */ `
vec2 sweepAt(vec2 world) {
  return uSweepOn > 0.5 ? texture2D(uSweep, world / uSweepCover).rg : vec2(0.0);
}
/** 자국 높이의 기울기 (그래프 px당) */
vec2 sweepSlope(vec2 world) {
  if (uSweepOn < 0.5) return vec2(0.0);
  float e = uSweepCover / ${SWEEP_TEXELS.toFixed(1)};
  float l = texture2D(uSweep, (world - vec2(e, 0.0)) / uSweepCover).r;
  float r = texture2D(uSweep, (world + vec2(e, 0.0)) / uSweepCover).r;
  float d = texture2D(uSweep, (world - vec2(0.0, e)) / uSweepCover).r;
  float u = texture2D(uSweep, (world + vec2(0.0, e)) / uSweepCover).r;
  return vec2(r - l, u - d) / (2.0 * e);
}
`
