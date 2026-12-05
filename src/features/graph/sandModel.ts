// 라이트 모드 전체 그래프 v2의 모래알 모델. 그래프 모델에서 알갱이 목록을 만든다. 순수 함수만 둔다.
//
// 은유는 사구다 (다크 모드의 별 무리와 짝을 이룬다).
//   - 주제 → 모래 둔덕: 주제마다 하나. 노트가 많을수록 높고 넓다. 다른 주제와 이어지지 않은 주제는 바람에 깎인 낮은 둔덕
//   - 연결 → 둔덕 사이로 날리는 모래 띠: 출발 주제의 색에서 도착 주제의 색으로 섞인다. 이해 안 됨이 많으면 띠가 끊긴다
//   - 빈 곳 → 바닥에 흩어진 알갱이. 화면 전체에 깔고 셰이더가 카메라 둘레로 돌려 써서 어디로 옮겨도 비지 않는다
//   - 별 무리의 빛 안개 → 둔덕 아래 접지 그림자 (둔덕의 몸과 함께 sandShaders의 DUNE_*가 그린다)
// 둔덕의 알갱이는 주제 번호만 갖고, 지금 자리는 셰이더가 주제별 위치 값에서 더한다 (별 무리의 성단과 같다).
// 깊이 테스트 없이 그리므로 목록의 순서가 가리는 순서다: 바닥 알갱이 → 둔덕(낮은 것부터) → 띠.
// 배치는 씨앗(사용자 id)과 주제 id로 만든 난수라 열 때마다 같은 모래밭이 나온다.
import type { TopicColorKey } from '../../lib/topicColors'
import { fromOklch, toOklch, type Rgb } from './bridgeSprites'
import { deltaE00, luminance } from './sandColor'
import {
  flowWant,
  fieldMostLinks,
  fieldSlots,
  mulberry32,
  seedOf,
  type StarTier,
  type StarfieldInput,
  type StarTopic,
} from './starfieldModel'
import type { StarViewport } from './starfieldCamera'

/** 성능 등급별 알갱이의 수 */
export const SAND_BUDGET: Record<StarTier, number> = { high: 40000, mid: 24000, low: 14000 }

/** 알갱이의 갈래. 셰이더의 aRef.x와 같은 값이다 */
export const SAND_KIND = { far: 0, dune: 1, flow: 2 } as const

/** 마른 모래의 안식각 34°의 기울기 */
export const REPOSE = Math.tan((34 * Math.PI) / 180)

/**
 * 알갱이 크기의 세 무리 (확대 1배의 CSS px). 고운 알갱이가 대부분이고 중간·굵은 알갱이를 섞는다.
 * 무리 사이를 비워 두어 크기 분포가 세 봉우리로 나뉜다 (완료 기준 1)
 */
export const GRAIN_SIZES = [
  { share: 0.58, min: 1.3, max: 1.9 },
  { share: 0.3, min: 2.5, max: 3.3 },
  { share: 0.12, min: 4.0, max: 5.0 },
] as const

/**
 * 둔덕의 생김새. 색 칸 묶음(1~8, 9~16, 17~24)마다 다르다. 같은 색상 계열의 주제(i, i+8, i+16)는 원래 밝기로 나뉘는데,
 * 라벨과 선이 읽히게 둔덕을 밝게 올리면 그 차이가 사라진다. 그래서 묶음마다 사구의 종류를 달리해 생김새로 구분한다:
 * 돔 사구(둥근 둔덕), 성사구(팔이 다섯인 별 모양), 바르한(바람 아래쪽이 파인 초승달 모양)
 */
export const DUNE_FORM = { dome: 0, star: 1, crescent: 2 } as const
export type DuneForm = (typeof DUNE_FORM)[keyof typeof DUNE_FORM]

/** 바람 방향 (그래프 좌표, 단위 벡터). 셰이더의 WIND와 같다. 바르한의 뿔이 이쪽을 향한다 */
export const WIND: readonly [number, number] = [0.975, 0.222]
/** 성사구: 팔의 수, 팔 길이의 흔들림 (밑면 반지름의 배수) */
export const STAR_ARMS = 5
export const STAR_DEPTH = 0.3
/** 바르한: 바람 아래쪽을 파낸 원의 반지름과 중심의 거리 (밑면 반지름의 배수) */
export const CRESCENT_BITE = 0.78
export const CRESCENT_OFFSET = 0.62

/** 색 칸으로 생김새를 정한다. 기타·미분류는 돔이다 */
export function duneForm(key: TopicColorKey): DuneForm {
  const match = /^topic-(\d+)$/.exec(key)
  const n = match ? Number(match[1]) : 0
  if (n < 1 || n > 24) return DUNE_FORM.dome
  return Math.floor((n - 1) / 8) as DuneForm
}

/**
 * 둔덕 중심에서 (x, y)만큼 떨어진 곳의 밑면 경계까지 부호 있는 거리 (px, 안쪽이 −). 셰이더의 duneSdf와 같다.
 * 성사구는 팔 쪽으로 늘어난 반지름에서 잰 근사 거리다
 */
export function duneSdf(x: number, y: number, radius: number, form: DuneForm, phase: number) {
  const r = Math.hypot(x, y)
  if (form === DUNE_FORM.star) {
    const edge = radius * (0.86 + STAR_DEPTH * Math.cos(STAR_ARMS * Math.atan2(y, x) + phase))
    return (r - edge) * 0.8
  }
  if (form === DUNE_FORM.crescent) {
    const cx = WIND[0] * CRESCENT_OFFSET * radius
    const cy = WIND[1] * CRESCENT_OFFSET * radius
    return Math.max(r - radius, CRESCENT_BITE * radius - Math.hypot(x - cx, y - cy))
  }
  return r - radius
}

/** (x, y)의 둔덕 높이. 경계에서 안쪽으로 tan34°로 오르고 꼭대기 H에서 둥글게 평평해진다 */
export function duneHeightAt(
  x: number,
  y: number,
  radius: number,
  height: number,
  form: DuneForm,
  phase: number,
) {
  const inside = -duneSdf(x, y, radius, form, phase)
  if (inside <= 0) return 0
  return Math.max(0, smoothMin(height, REPOSE * inside, height * 0.6))
}

const formAreas = new Map<DuneForm, number>()
/** 생김새의 밑면 넓이 (반지름 1의 원 넓이에 대한 비) */
export function formArea(form: DuneForm): number {
  const cached = formAreas.get(form)
  if (cached !== undefined) return cached
  let inside = 0
  const n = 96
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x = ((i + 0.5) / n) * 3 - 1.5
      const y = ((j + 0.5) / n) * 3 - 1.5
      if (duneSdf(x, y, 1, form, 0) < 0) inside += 1
    }
  const area = (inside * (3 / n) ** 2) / Math.PI
  formAreas.set(form, area)
  return area
}

/** 묶음마다 다른 알갱이 결: 성사구는 굵은 알갱이가 많고, 바르한은 밝은 광물 알갱이가 많다 */
const FORM_GRAINS: Record<DuneForm, readonly [number, number, number]> = {
  0: [0.58, 0.3, 0.12],
  1: [0.42, 0.36, 0.22],
  2: [0.58, 0.3, 0.12],
}
const FORM_MINERAL: Record<DuneForm, { share: number; dark: number }> = {
  0: { share: 0.06, dark: 0.15 },
  1: { share: 0.06, dark: 0.15 },
  2: { share: 0.16, dark: 0.05 },
}

/** 모래 팔레트 (DESIGN.md의 Oura 흙빛 계열). 화면 토큰이 아니라 알갱이 색을 만드는 재료다 */
export const SAND_PALETTE = {
  goldPale: [221, 190, 120],
  goldSoft: [221, 170, 97],
  ochre: [188, 146, 76],
  goldDeep: [104, 77, 7],
  clay: [107, 68, 61],
  espresso: [57, 34, 30],
  raised: [251, 247, 240],
} as const satisfies Record<string, Rgb>

/**
 * 둔덕 색의 밝기 하한 (OKLab L). 라벨 아래 바탕이 밝게 남고, 가장 옅은 선(주제 1의 금색)과도 3:1 대비가 나게 한다 (완료 기준 3)
 */
export const DUNE_MIN_L = 0.865
/**
 * 둔덕 색의 밝기 (OKLab L). 주제 색끼리의 밝기 차이는 옮기지 않는다: 밝기 하한 위에서 밝기를 벌리면
 * 채도를 쓸 자리가 줄어 색상으로 나뉘는 주제(1~8)끼리 더 비슷해진다
 */
export const DUNE_L = 0.885
/** 둔덕 색의 상대 휘도 하한. 가장 옅은 선(주제 1~8, 휘도 0.18 안팎)과 3:1 대비가 나는 0.65에 알갱이 그늘 몫을 더했다 */
export const DUNE_Y = 0.67
/** 둔덕 색이 주제 색의 채도를 가져오는 비율. 이 밝기의 sRGB 안에 들지 않으면 들어갈 만큼 줄인다 */
export const DUNE_CHROMA = 1
/** 알갱이 색의 흔들림: 밝기 ±, 채도 ±, 색상 ±(라디안) */
const JITTER = { L: 0.03, C: 0.02, h: (8 * Math.PI) / 180 }
/** 둔덕 알갱이의 빽빽함 (알갱이 / px²) */
const DUNE_DENSITY = 1 / 8
/** 바닥 알갱이를 까는 넓이 (화면 크기의 배수). 확대 0.5배에서도 화면을 덮는다 */
const WRAP_SCALE = 2.6

export interface SandOptions {
  /** 난수의 씨앗. 사용자 id */
  seed: string
  tier: StarTier
  viewport: StarViewport
  /** 주제 색 (밝은 테마) */
  color: (key: TopicColorKey) => Rgb
}

/** 둔덕 하나의 모양과 색 */
export interface Dune {
  slot: number
  id: string
  /** 밑면 반지름 (px) */
  radius: number
  /** 꼭대기 높이 (px) */
  height: number
  /** 생김새 (색 칸 묶음) */
  form: DuneForm
  /** 성사구의 팔을 돌린 각 (라디안) */
  phase: number
  /** 둔덕 알갱이의 대표 색 (광물 알갱이 제외) */
  color: Rgb
}

/**
 * 알갱이 목록. 알갱이 i의 값은 각 배열의 i번째 칸(들)에 있다.
 * position의 뜻은 갈래마다 다르다 — 바닥: 그래프 좌표 (x, y, z) / 둔덕: 주제 중심에서 떨어진 (dx, dy, 높이 z) /
 * 띠: (곡선 위의 자리 t, 곡선에서 옆으로 떨어진 거리, 높이 z)
 */
export interface Sandfield {
  count: number
  /** 바닥 알갱이 구간 [farStart, farStart + farCount). 목록의 맨 앞이다 */
  farStart: number
  farCount: number
  /** 둔덕 알갱이 구간. 높이가 낮은 것부터 놓인다 */
  duneStart: number
  duneCount: number
  /** 띠 알갱이 구간. 목록의 맨 끝이다 */
  flowStart: number
  flowCount: number
  position: Float32Array
  /** (갈래, 주제 자리 a, 주제 자리 b, 선 자리) — 없으면 -1 */
  ref: Float32Array
  /** (크기 px, 불투명도 0…1, 위상 0…2π, 반짝임 세기 0…1) */
  look: Float32Array
  /** (가로세로비 0.65…1, 돌린 각 라디안, 모양 흔들림 a₂, a₃) */
  shape: Float32Array
  /** 0…1 sRGB. 띠는 color(출발 쪽)에서 color2(도착 쪽)로 바뀐다 */
  color: Float32Array
  color2: Float32Array
  /**
   * 갈래마다 다르다 — 바닥: (바람에 밀리는 빠르기 px/s, 들어올 때의 늦음 s, 0, 0) /
   * 둔덕: (굴러 내리는 빠르기 1/s, 늦음, 굴러 내리는 길 dx, dy) / 띠: (빠르기 px/s, 늦음, 멈칫거림 0|1, 0)
   */
  motion: Float32Array
  /** 둔덕 비탈의 기울기 (∂h/∂x, ∂h/∂y). 둔덕이 아니면 0 */
  slope: Float32Array
  /** 바닥 알갱이를 되풀이해 까는 넓이 (px) */
  wrap: [number, number]
  dunes: Dune[]
  topicSlots: ReadonlyMap<string, number>
  linkSlots: ReadonlyMap<string, number>
}

type Random = () => number

function gauss(random: Random): number {
  const u = Math.max(1e-9, random())
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * random())
}

/** 두 값의 부드러운 최솟값 (k: 둥글리는 폭) */
function smoothMin(a: number, b: number, k: number): number {
  if (k <= 0) return Math.min(a, b)
  const h = Math.max(k - Math.abs(a - b), 0) / k
  return Math.min(a, b) - (h * h * k) / 4
}

/**
 * 둔덕의 밑면 반지름 (px). 연결이 많을수록 넓다 (노드 크기와 같은 기준).
 * 연결 없는 주제는 작은 점 둘레의 낮은 모래 무더기다
 */
export function duneRadius(topic: StarTopic, most: number, compact: boolean): number {
  if (!topic.connected) return 24 * (compact ? 0.72 : 1)
  const share = most > 0 ? Math.sqrt(Math.max(0, topic.linkCount ?? 0) / most) : 0
  return (54 + 64 * share) * (compact ? 0.72 : 1)
}

/** 둔덕의 꼭대기 높이 (px). 연결이 많을수록 높다. 이어지지 않은 주제는 바람에 깎여 낮다 */
export function duneHeight(topic: StarTopic, most: number, compact: boolean): number {
  if (!topic.connected) return 4 * (compact ? 0.72 : 1)
  const share = most > 0 ? Math.sqrt(Math.max(0, topic.linkCount ?? 0) / most) : 0
  return (9 + 22 * share) * (compact ? 0.72 : 1)
}

/**
 * 중심에서 r만큼 떨어진 곳의 둔덕 높이. h(r) = min(H, tan34°·(R − r))에 꼭대기 모서리를 둥글린다.
 * 밑면 밖은 0이다
 */
export function duneProfile(r: number, radius: number, height: number): number {
  if (r >= radius) return 0
  return Math.max(0, smoothMin(height, REPOSE * (radius - r), height * 0.6))
}

/** 크기 갈래를 정해진 비율로 고른다. 크기와 갈래(0 고움, 1 중간, 2 굵음) */
export function pickGrain(
  random: Random,
  scale = 1,
  shares: readonly [number, number, number] = [
    GRAIN_SIZES[0].share,
    GRAIN_SIZES[1].share,
    GRAIN_SIZES[2].share,
  ],
): [number, 0 | 1 | 2] {
  const roll = random()
  const t = random()
  let acc = 0
  for (let g = 0; g < GRAIN_SIZES.length; g++) {
    const size = GRAIN_SIZES[g]
    acc += shares[g]
    if (roll < acc || g === GRAIN_SIZES.length - 1)
      return [(size.min + t * (size.max - size.min)) * scale, g as 0 | 1 | 2]
  }
  return [GRAIN_SIZES[0].min * scale, 0]
}

/**
 * 주제 색을 밝은 모래 쪽으로 옮긴 둔덕 색 (OKLCH). 색상은 주제 그대로 두고, 밝기는 DUNE_L로 올린다.
 * 채도는 주제의 DUNE_CHROMA배이되 sRGB 안에 들 만큼만 쓴다
 */
export function duneTone(topic: Rgb, turn = 0): [number, number, number] {
  const [, C0, h0] = toOklch(topic)
  const h = h0 + turn
  // 색상마다 같은 OKLab 밝기라도 상대 휘도가 다르다 (붉은 쪽이 어둡다). 휘도가 DUNE_Y가 되는 밝기를 찾는다
  const at = (L: number): [number, number, number] => [
    L,
    Math.min(C0 * DUNE_CHROMA, gamutChroma(L, h) * 0.96),
    h,
  ]
  let lo = DUNE_L - 0.04
  let hi = 0.97
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2
    if (luminance(fromOklch(...at(mid))) < DUNE_Y) lo = mid
    else hi = mid
  }
  return at(Math.max(DUNE_L, hi))
}

/** 같은 묶음(같은 생김새) 안에서 둔덕 색 차이를 벌리는 기준 (ΔE00). 묶음이 다르면 생김새로 구분된다 */
export const DUNE_SEPARATION = 10.4
/** 색상을 벌릴 수 있는 최대 각 (라디안). 완료 기준 2의 색상각 차 15° 안에 알갱이 흔들림까지 들어가게 둔다 */
const MAX_TURN = (6 * Math.PI) / 180

/**
 * 색 칸 24개의 둔덕 색. 같은 묶음 안에서 ΔE00이 DUNE_SEPARATION보다 가까운 쌍은 색상을 조금씩 반대로 돌려 벌린다.
 * 주제가 있든 없든 24칸 전체로 정하므로 주제가 늘거나 줄어도 색이 바뀌지 않는다
 */
export function duneToneTable(color: (key: TopicColorKey) => Rgb) {
  const keys = Array.from({ length: 24 }, (_, i) => `topic-${i + 1}` as TopicColorKey)
  const base = keys.map((k) => color(k))
  const turns = new Float64Array(24)
  const tones = base.map((c) => duneTone(c))
  const step = (0.25 * Math.PI) / 180
  for (let round = 0; round < 40; round++) {
    let moved = false
    for (let a = 0; a < 24; a++)
      for (let b = a + 1; b < 24; b++) {
        if (Math.floor(a / 8) !== Math.floor(b / 8)) continue
        if (deltaE00(fromOklch(...tones[a]), fromOklch(...tones[b])) >= DUNE_SEPARATION) continue
        let gap = tones[b][2] - tones[a][2]
        gap = Math.atan2(Math.sin(gap), Math.cos(gap))
        const dir = gap >= 0 ? 1 : -1
        turns[a] = Math.max(-MAX_TURN, Math.min(MAX_TURN, turns[a] - dir * step))
        turns[b] = Math.max(-MAX_TURN, Math.min(MAX_TURN, turns[b] + dir * step))
        tones[a] = duneTone(base[a], turns[a])
        tones[b] = duneTone(base[b], turns[b])
        moved = true
      }
    if (!moved) break
  }
  const table = new Map(keys.map((k, i) => [k, tones[i]] as const))
  return (key: TopicColorKey) => table.get(key) ?? duneTone(color(key))
}

/** 밝기 L, 색상 h에서 sRGB 안에 드는 가장 큰 채도. 밖으로 나간 색을 자르면 색상이 틀어지므로 채도를 줄여 맞춘다 */
const gamutCache = new Map<number, number>()

export function gamutChroma(L: number, h: number): number {
  // 알갱이마다 부르므로 밝기 0.002, 색상 0.5° 단위로 기억해 둔다 (그 차이의 채도 변화는 보이지 않는다)
  const key =
    Math.round(L * 500) * 1000 + Math.round((((((h * 180) / Math.PI) % 360) + 360) % 360) * 2)
  const cached = gamutCache.get(key)
  if (cached !== undefined) return cached
  const value = searchGamut(Math.round(L * 500) / 500, h)
  gamutCache.set(key, value)
  return value
}

function searchGamut(L: number, h: number): number {
  const inside = (C: number) => {
    const A = C * Math.cos(h)
    const B = C * Math.sin(h)
    const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3
    const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3
    const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3
    const r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s
    const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s
    const b = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
    return [r, g, b].every((v) => v >= 0 && v <= 1)
  }
  let lo = 0
  let hi = 0.4
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2
    if (inside(mid)) lo = mid
    else hi = mid
  }
  return lo
}

/** 바닥 모래의 색 (OKLCH). gold-pale을 바탕 쪽으로 밝힌 색 */
export function sandTone(): [number, number, number] {
  const [, C, h] = toOklch(SAND_PALETTE.goldPale)
  return [0.86, C * 0.55, h]
}

/** OKLCH 색을 흔들어 알갱이 하나의 sRGB 색을 만든다. 밝기는 minL 아래로 내려가지 않는다 */
function jitterTone(random: Random, tone: [number, number, number], minL: number): Rgb {
  const L = Math.max(minL, tone[0] + (random() * 2 - 1) * JITTER.L)
  const h = tone[2] + (random() * 2 - 1) * JITTER.h
  const C = Math.min(gamutChroma(L, h), Math.max(0, tone[1] + (random() * 2 - 1) * JITTER.C))
  return fromOklch(L, C, h)
}

/** 광물 알갱이의 색. 어두운 것(gold-deep, espresso)이 dark만큼, 나머지는 밝은 것(gold-pale, raised) */
function mineral(random: Random, dark: number): { color: Rgb; dark: boolean } {
  const roll = random()
  if (roll < dark / 2) return { color: SAND_PALETTE.goldDeep, dark: true }
  if (roll < dark) return { color: SAND_PALETTE.espresso, dark: true }
  if (roll < (1 + dark) / 2) return { color: SAND_PALETTE.goldPale, dark: false }
  return { color: SAND_PALETTE.raised, dark: false }
}

function grainShape(random: Random): [number, number, number, number] {
  return [0.65 + random() * 0.35, random() * Math.PI, random() * 0.12, random() * 0.12]
}

/** 둔덕 하나의 바라는 알갱이 수. 밑면 넓이를 따른다 */
export function duneWant(radius: number, form: DuneForm = DUNE_FORM.dome): number {
  return Math.round(Math.PI * radius * radius * formArea(form) * DUNE_DENSITY)
}

/** 알갱이 목록을 만든다. 같은 입력이면 같은 모래밭이다 */
export function buildSandfield(input: StarfieldInput, options: SandOptions): Sandfield {
  const { viewport } = options
  const compact = viewport.width < 720
  const budget = SAND_BUDGET[options.tier]
  const { topics, links, topicSlots, linkSlots } = fieldSlots(input)
  const byId = new Map(topics.map((t) => [t.id, t]))
  const most = fieldMostLinks(topics)
  const root = seedOf(options.seed)

  const toneOf = duneToneTable(options.color)
  const dunes: Dune[] = topics.map((topic, slot) => ({
    slot,
    id: topic.id,
    radius: duneRadius(topic, most, compact),
    height: duneHeight(topic, most, compact),
    form: duneForm(topic.colorKey),
    phase: mulberry32(root ^ seedOf(topic.id) ^ 0x51a7)() * Math.PI * 2,
    color: fromOklch(...toneOf(topic.colorKey)),
  }))

  // 데이터 알갱이(둔덕·띠)의 몫을 먼저 정하고 나머지를 바닥 알갱이로 채운다
  const duneWants = dunes.map((d) => duneWant(d.radius, d.form))
  const flowWants = links.map((l) => Math.round(flowWant(l) * 1.8))
  const wanted = duneWants.reduce((a, b) => a + b, 0) + flowWants.reduce((a, b) => a + b, 0)
  const dataCap = Math.round(budget * 0.66)
  const scale = wanted > dataCap ? dataCap / wanted : 1
  const duneCounts = duneWants.map((n) => Math.round(n * scale))
  const flowCounts = flowWants.map((n) => Math.round(n * scale))
  const duneCount = duneCounts.reduce((a, b) => a + b, 0)
  const flowCount = flowCounts.reduce((a, b) => a + b, 0)
  const farCount = Math.max(
    Math.round(budget * 0.3),
    Math.min(Math.round(budget * 0.5), budget - duneCount - flowCount),
  )
  const count = farCount + duneCount + flowCount

  const position = new Float32Array(count * 3)
  const ref = new Float32Array(count * 4)
  const look = new Float32Array(count * 4)
  const shape = new Float32Array(count * 4)
  const color = new Float32Array(count * 3)
  const color2 = new Float32Array(count * 3)
  const motion = new Float32Array(count * 4)
  const slope = new Float32Array(count * 2)
  let i = 0
  const put = (
    p: readonly [number, number, number],
    r: readonly [number, number, number, number],
    l: readonly [number, number, number, number],
    s: readonly [number, number, number, number],
    c: Rgb,
    c2: Rgb,
    m: readonly [number, number, number, number],
    g: readonly [number, number] = [0, 0],
  ) => {
    position.set(p, i * 3)
    ref.set(r, i * 4)
    look.set(l, i * 4)
    shape.set(s, i * 4)
    color.set([c[0] / 255, c[1] / 255, c[2] / 255], i * 3)
    color2.set([c2[0] / 255, c2[1] / 255, c2[2] / 255], i * 3)
    motion.set(m, i * 4)
    slope.set(g, i * 2)
    i += 1
  }

  // 바닥 알갱이: 화면보다 넓게 고루 깐다. 약 10%는 바람에 밀린다 (5단계)
  const farStart = i
  const wrap: [number, number] = [viewport.width * WRAP_SCALE, viewport.height * WRAP_SCALE]
  {
    const random = mulberry32(root ^ 0x5a4d)
    const cx = viewport.width / 2
    const cy = viewport.height / 2
    const base = sandTone()
    for (let n = 0; n < farCount; n++) {
      const x = cx + (random() - 0.5) * wrap[0]
      const y = cy + (random() - 0.5) * wrap[1]
      const z = random() * 1.2
      const [size, grade] = pickGrain(random, 0.9)
      const special = random() < 0.12 ? mineral(random, 0.25) : null
      const c = special ? special.color : jitterTone(random, base, 0.78)
      // 어두운 광물은 고운 알갱이로만 둔다 (라벨 아래가 얼룩지지 않게)
      const s = special?.dark ? Math.min(size, GRAIN_SIZES[0].max) : size
      const alpha = (grade === 0 ? 0.45 : 0.6) + random() * 0.35
      const drift = random() < 0.1 ? 6 + random() * 10 : 0
      put(
        [x, y, z],
        [SAND_KIND.far, -1, -1, -1],
        [
          s,
          special?.dark ? alpha * 0.7 : alpha,
          random() * Math.PI * 2,
          random() < 0.5 ? random() : 0,
        ],
        grainShape(random),
        c,
        c,
        [drift, random() * 0.5, 0, 0],
      )
    }
  }

  // 둔덕: 주제마다 원뿔대 모양으로 알갱이를 쌓고, 전체를 높이 순으로 놓는다
  const duneStart = i
  {
    const order: number[] = []
    const temp = {
      position: new Float32Array(duneCount * 3),
      ref: new Float32Array(duneCount * 4),
      look: new Float32Array(duneCount * 4),
      shape: new Float32Array(duneCount * 4),
      color: new Float32Array(duneCount * 3),
      motion: new Float32Array(duneCount * 4),
      slope: new Float32Array(duneCount * 2),
    }
    let j = 0
    dunes.forEach((dune) => {
      const topic = topics[dune.slot]
      const random = mulberry32(root ^ seedOf(topic.id))
      const tone = toneOf(topic.colorKey)
      const { radius: R, height: H, form, phase } = dune
      const heightAt = (x: number, y: number) => duneHeightAt(x, y, R, H, form, phase)
      const sdf = (x: number, y: number) => duneSdf(x, y, R, form, phase)
      const grains = FORM_GRAINS[form]
      const minerals = FORM_MINERAL[form]
      for (let n = 0; n < duneCounts[dune.slot]; n++) {
        // 밑면 안에서 고르게 고른다 (생김새가 원이 아니어서 둘레 원에서 뽑아 안쪽만 받는다).
        // 8%는 밑면 밖으로 흘러내려 바닥과 경계를 흐린다
        const spill = random() < 0.08
        let x = 0
        let y = 0
        for (let attempt = 0; attempt < 64; attempt++) {
          const rr = R * 1.3 * Math.sqrt(random())
          const th = random() * Math.PI * 2
          x = rr * Math.cos(th)
          y = rr * Math.sin(th)
          const d = sdf(x, y)
          if (spill ? d >= 0 && d < 0.25 * R * random() ** 1.5 + 0.5 : d < 0) break
        }
        const h = heightAt(x, y)
        const gx = (heightAt(x + 0.5, y) - heightAt(x - 0.5, y)) / 1
        const gy = (heightAt(x, y + 0.5) - heightAt(x, y - 0.5)) / 1
        const [size, grade] = pickGrain(random, 1, grains)
        const special = random() < minerals.share ? mineral(random, minerals.dark) : null
        const c = special ? special.color : jitterTone(random, tone, tone[0] - 0.012)
        const s = special?.dark ? Math.min(size, GRAIN_SIZES[0].max) : size
        // 연결 없는 주제의 무더기는 옅다
        const alpha = ((grade === 0 ? 0.78 : 0.88) + random() * 0.12) * (topic.connected ? 1 : 0.6)
        // 비탈의 알갱이 일부는 밑면까지 굴러 내린다 (5단계). 경계 쪽(sdf가 커지는 쪽)으로 경계까지
        const inside = -sdf(x, y)
        const flank = !spill && inside > 0 && REPOSE * inside < H * 0.95
        const rolls = flank && random() < 0.1 && H > 4
        let runX = 0
        let runY = 0
        if (rolls) {
          const nx = sdf(x + 0.5, y) - sdf(x - 0.5, y)
          const ny = sdf(x, y + 0.5) - sdf(x, y - 0.5)
          const len = Math.hypot(nx, ny) || 1
          runX = (nx / len) * inside
          runY = (ny / len) * inside
        }
        // 가운데부터 쌓인다
        const delay = 0.15 + 0.55 * Math.min(1, Math.hypot(x, y) / R) + random() * 0.12
        const z = h + random() * 0.6
        temp.position.set([x, y, z], j * 3)
        temp.ref.set([SAND_KIND.dune, dune.slot, -1, -1], j * 4)
        temp.look.set(
          [
            s,
            special?.dark ? alpha * 0.75 : alpha,
            random() * Math.PI * 2,
            random() < 0.4 ? 0.3 + random() * 0.7 : 0,
          ],
          j * 4,
        )
        temp.shape.set(grainShape(random), j * 4)
        temp.color.set([c[0] / 255, c[1] / 255, c[2] / 255], j * 3)
        temp.motion.set([rolls ? 0.08 + random() * 0.1 : 0, delay, runX, runY], j * 4)
        temp.slope.set([gx, gy], j * 2)
        order.push(j)
        j += 1
      }
    })
    // 낮은 알갱이부터 그려 높은 알갱이가 위에 덮이게 한다. 둔덕은 공전하지 않아 순서가 바뀌지 않는다
    order.sort((a, b) => temp.position[a * 3 + 2] - temp.position[b * 3 + 2] || a - b)
    for (const k of order) {
      position.set(temp.position.subarray(k * 3, k * 3 + 3), i * 3)
      ref.set(temp.ref.subarray(k * 4, k * 4 + 4), i * 4)
      look.set(temp.look.subarray(k * 4, k * 4 + 4), i * 4)
      shape.set(temp.shape.subarray(k * 4, k * 4 + 4), i * 4)
      color.set(temp.color.subarray(k * 3, k * 3 + 3), i * 3)
      color2.set(temp.color.subarray(k * 3, k * 3 + 3), i * 3)
      motion.set(temp.motion.subarray(k * 4, k * 4 + 4), i * 4)
      slope.set(temp.slope.subarray(k * 2, k * 2 + 2), i * 2)
      i += 1
    }
  }

  // 띠: 그래프의 선과 같은 곡선을 따라 출발 주제에서 도착 주제로 날린다
  const flowStart = i
  links.forEach((link, slot) => {
    const a = topicSlots.get(link.sourceId)!
    const b = topicSlots.get(link.targetId)!
    const random = mulberry32(root ^ seedOf(link.id))
    const from = toneOf(byId.get(link.sourceId)!.colorKey)
    const to = toneOf(byId.get(link.targetId)!.colorKey)
    const confusedShare = link.count > 0 ? Math.min(1, link.confusedCount / link.count) : 0
    const width = (5 + 2.4 * Math.sqrt(link.count)) * (compact ? 0.75 : 1)
    for (let n = 0; n < flowCounts[slot]; n++) {
      const t = random()
      const lateral = gauss(random) * width
      const z = Math.abs(gauss(random)) * 2.5
      const confused = random() < confusedShare
      const [size] = pickGrain(random)
      const alpha = confused ? 0.5 + random() * 0.3 : 0.75 + random() * 0.25
      const speed = 16 + random() * 18
      // 띠의 두 끝 색을 같은 흔들림으로 만들어 섞여도 알갱이 하나의 결이 유지되게 한다
      const seed = random()
      const pick = (tone: [number, number, number]) => {
        let s = seed
        return jitterTone(
          () => {
            s = (s * 9301 + 0.49297) % 1
            return s
          },
          tone,
          DUNE_MIN_L,
        )
      }
      put(
        [t, lateral, z],
        [SAND_KIND.flow, a, b, slot],
        [size, alpha, random() * Math.PI * 2, confused ? 0.2 : 0.5],
        grainShape(random),
        pick(from),
        pick(to),
        [speed, 0.35 + random() * 0.5, confused ? 1 : 0, 0],
      )
    }
  })

  return {
    count: i,
    farStart,
    farCount,
    duneStart,
    duneCount,
    flowStart,
    flowCount: i - flowStart,
    position,
    ref,
    look,
    shape,
    color,
    color2,
    motion,
    slope,
    wrap,
    dunes,
    topicSlots,
    linkSlots,
  }
}
