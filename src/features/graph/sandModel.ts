// 라이트 모드 전체 그래프 v2의 모래알 모델. 그래프 모델에서 알갱이 목록을 만든다. 순수 함수만 둔다.
//
// 은유는 사구다 (다크 모드의 별 무리와 짝을 이룬다).
//   - 주제 → 모래 둔덕: 주제마다 하나. 노트가 많을수록 높고 넓다. 다른 주제와 이어지지 않은 주제는 바람에 깎인 낮은 둔덕
//   - 연결 → 둔덕 사이로 날리는 모래 띠: 출발 주제의 색에서 도착 주제의 색으로 섞인다. 이해 안 됨이 많으면 띠가 끊긴다
//   - 빈 곳 → 바닥에 흩어진 알갱이. 화면 전체에 깔고 셰이더가 카메라 둘레로 돌려 써서 어디로 옮겨도 비지 않는다
//   - 별 무리의 빛 안개 → 둔덕 아래 접지 그림자
// 둔덕의 알갱이는 주제 번호만 갖고, 지금 자리는 셰이더가 주제별 위치 값에서 더한다 (별 무리의 성단과 같다).
// 깊이 테스트 없이 그리므로 목록의 순서가 가리는 순서다: 그림자 → 바닥 알갱이 → 둔덕(낮은 것부터) → 띠.
// 배치는 씨앗(사용자 id)과 주제 id로 만든 난수라 열 때마다 같은 모래밭이 나온다.
import type { TopicColorKey } from '../../lib/topicColors'
import { fromOklch, toOklch, type Rgb } from './bridgeSprites'
import {
  flowWant,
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
export const SAND_KIND = { far: 0, dune: 1, flow: 2, shade: 3 } as const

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

/** 둔덕 색의 밝기 하한 (OKLab L). 라벨 아래 바탕이 밝게 남아 글자와 선이 읽힌다 (완료 기준 3) */
export const DUNE_MIN_L = 0.8
/** 둔덕 색의 밝기 가운데 값 (OKLab L). 주제 색 밝기의 차이를 절반만 옮겨 짙은 주제와 옅은 주제가 구분되게 한다 */
export const DUNE_L = 0.86
/** 둔덕 색이 주제 색의 채도를 가져오는 비율. 나머지는 모래 바탕 쪽으로 옅어진다 */
export const DUNE_CHROMA = 0.75
/** 알갱이 색의 흔들림: 밝기 ±, 채도 ±, 색상 ±(라디안) */
const JITTER = { L: 0.04, C: 0.02, h: (8 * Math.PI) / 180 }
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
  /** 둔덕 알갱이의 대표 색 (광물 알갱이 제외) */
  color: Rgb
}

/**
 * 알갱이 목록. 알갱이 i의 값은 각 배열의 i번째 칸(들)에 있다.
 * position의 뜻은 갈래마다 다르다 — 바닥: 그래프 좌표 (x, y, z) / 둔덕·그림자: 주제 중심에서 떨어진 (dx, dy, 높이 z) /
 * 띠: (곡선 위의 자리 t, 곡선에서 옆으로 떨어진 거리, 높이 z)
 */
export interface Sandfield {
  count: number
  /** 그림자 다음에 오는 바닥 알갱이 구간 [farStart, farStart + farCount) */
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

/** 둔덕의 밑면 반지름 (px). 노트가 많을수록 넓다 */
export function duneRadius(topic: StarTopic, most: number, compact: boolean): number {
  const share = most > 0 ? Math.sqrt(Math.max(0, topic.noteCount) / most) : 0
  const r = 72 + 92 * share
  return (topic.connected ? r : r * 0.78) * (compact ? 0.72 : 1)
}

/** 둔덕의 꼭대기 높이 (px). 노트가 많을수록 높다. 이어지지 않은 주제는 바람에 깎여 낮다 */
export function duneHeight(topic: StarTopic, most: number, compact: boolean): number {
  const share = most > 0 ? Math.sqrt(Math.max(0, topic.noteCount) / most) : 0
  const h = 12 + 30 * share
  return (topic.connected ? h : h * 0.45) * (compact ? 0.72 : 1)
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
export function pickGrain(random: Random, scale = 1): [number, 0 | 1 | 2] {
  const roll = random()
  const t = random()
  let acc = 0
  for (let g = 0; g < GRAIN_SIZES.length; g++) {
    const size = GRAIN_SIZES[g]
    acc += size.share
    if (roll < acc || g === GRAIN_SIZES.length - 1)
      return [(size.min + t * (size.max - size.min)) * scale, g as 0 | 1 | 2]
  }
  return [GRAIN_SIZES[0].min * scale, 0]
}

/**
 * 주제 색을 밝은 모래 쪽으로 옮긴 둔덕 색 (OKLCH). 색상은 주제 그대로 두고, 밝기는 DUNE_L 둘레로 모으되
 * 주제 색 사이의 밝기 차이를 절반 남긴다. 채도는 주제의 DUNE_CHROMA배
 */
export function duneTone(topic: Rgb): [number, number, number] {
  const [L, C, h] = toOklch(topic)
  return [
    Math.min(0.93, Math.max(DUNE_MIN_L + 0.01, DUNE_L + (L - 0.52) * 0.5)),
    C * DUNE_CHROMA,
    h,
  ]
}

/** 바닥 모래의 색 (OKLCH). gold-pale을 바탕 쪽으로 밝힌 색 */
export function sandTone(): [number, number, number] {
  const [, C, h] = toOklch(SAND_PALETTE.goldPale)
  return [0.86, C * 0.55, h]
}

/** OKLCH 색을 흔들어 알갱이 하나의 sRGB 색을 만든다. 밝기는 minL 아래로 내려가지 않는다 */
function jitterTone(random: Random, tone: [number, number, number], minL: number): Rgb {
  const L = Math.max(minL, tone[0] + (random() * 2 - 1) * JITTER.L)
  const C = Math.max(0, tone[1] + (random() * 2 - 1) * JITTER.C)
  const h = tone[2] + (random() * 2 - 1) * JITTER.h
  return fromOklch(L, C, h)
}

/** 광물 알갱이의 색. 어두운 것(gold-deep, espresso)과 밝은 것(gold-pale, raised)을 반씩 */
function mineral(random: Random): { color: Rgb; dark: boolean } {
  const roll = random()
  if (roll < 0.25) return { color: SAND_PALETTE.goldDeep, dark: true }
  if (roll < 0.5) return { color: SAND_PALETTE.espresso, dark: true }
  if (roll < 0.75) return { color: SAND_PALETTE.goldPale, dark: false }
  return { color: SAND_PALETTE.raised, dark: false }
}

function grainShape(random: Random): [number, number, number, number] {
  return [0.65 + random() * 0.35, random() * Math.PI, random() * 0.12, random() * 0.12]
}

/** 둔덕 하나의 바라는 알갱이 수. 밑면 넓이를 따른다 */
export function duneWant(radius: number): number {
  return Math.round(Math.PI * radius * radius * DUNE_DENSITY)
}

/** 알갱이 목록을 만든다. 같은 입력이면 같은 모래밭이다 */
export function buildSandfield(input: StarfieldInput, options: SandOptions): Sandfield {
  const { viewport } = options
  const compact = viewport.width < 720
  const budget = SAND_BUDGET[options.tier]
  const { topics, links, topicSlots, linkSlots } = fieldSlots(input)
  const byId = new Map(topics.map((t) => [t.id, t]))
  const most = topics.reduce((m, t) => Math.max(m, t.noteCount), 0)
  const root = seedOf(options.seed)

  const dunes: Dune[] = topics.map((topic, slot) => ({
    slot,
    id: topic.id,
    radius: duneRadius(topic, most, compact),
    height: duneHeight(topic, most, compact),
    color: fromOklch(...duneTone(options.color(topic.colorKey))),
  }))

  // 데이터 알갱이(둔덕·띠)의 몫을 먼저 정하고 나머지를 바닥 알갱이로 채운다
  const duneWants = dunes.map((d) => duneWant(d.radius))
  const flowWants = links.map((l) => Math.round(flowWant(l) * 0.8))
  const wanted = duneWants.reduce((a, b) => a + b, 0) + flowWants.reduce((a, b) => a + b, 0)
  const dataCap = Math.round(budget * 0.66)
  const scale = wanted > dataCap ? dataCap / wanted : 1
  const duneCounts = duneWants.map((n) => Math.round(n * scale))
  const flowCounts = flowWants.map((n) => Math.round(n * scale))
  const duneCount = duneCounts.reduce((a, b) => a + b, 0)
  const flowCount = flowCounts.reduce((a, b) => a + b, 0)
  const shadeCount = topics.length
  const farCount = Math.max(
    Math.round(budget * 0.3),
    Math.min(Math.round(budget * 0.5), budget - duneCount - flowCount - shadeCount),
  )
  const count = shadeCount + farCount + duneCount + flowCount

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

  // 둔덕 아래 접지 그림자: 빛(왼쪽 위)의 반대쪽으로 조금 비킨 넓고 옅은 얼룩
  dunes.forEach((dune) => {
    const topic = topics[dune.slot]
    const lift = dune.height / (dune.radius * 0.3)
    put(
      [dune.radius * 0.1 * lift, dune.radius * 0.14 * lift, 0],
      [SAND_KIND.shade, dune.slot, -1, -1],
      [dune.radius * 2.5, topic.connected ? 0.16 : 0.1, 0, 0],
      [1, 0, 0, 0],
      SAND_PALETTE.clay,
      SAND_PALETTE.clay,
      [0, 0.15, 0, 0],
    )
  })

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
      const special = random() < 0.12 ? mineral(random) : null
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
      const tone = duneTone(options.color(topic.colorKey))
      const { radius: R, height: H } = dune
      // 꼭대기 평평한 곳의 가장자리. 여기서부터 비탈이다
      const shoulder = Math.max(0, R - H / REPOSE)
      for (let n = 0; n < duneCounts[dune.slot]; n++) {
        // 8%는 밑면 밖으로 흘러내려 바닥과 경계를 흐린다
        const spill = random() < 0.08
        const r = spill ? R * (1 + 0.25 * random() ** 1.5) : R * Math.sqrt(random())
        const theta = random() * Math.PI * 2
        const cos = Math.cos(theta)
        const sin = Math.sin(theta)
        const h = duneProfile(r, R, H)
        const dh = (duneProfile(r + 0.5, R, H) - duneProfile(r - 0.5, R, H)) / 1
        const [size, grade] = pickGrain(random)
        const special = random() < 0.06 ? mineral(random) : null
        const c = special ? special.color : jitterTone(random, tone, DUNE_MIN_L)
        const s = special?.dark ? Math.min(size, GRAIN_SIZES[0].max) : size
        const alpha = (grade === 0 ? 0.78 : 0.88) + random() * 0.12
        // 약 5%는 비탈을 굴러 내린다 (5단계). 꼭대기 가장자리에서 밑면까지
        const rolls = !spill && random() < 0.05 && H > 4
        const run = rolls ? R - shoulder : 0
        const start = rolls ? shoulder + random() * 2 : r
        // 가운데부터 쌓인다
        const delay = 0.15 + 0.55 * Math.min(1, r / R) + random() * 0.12
        const x = start * cos
        const y = start * sin
        const z = (rolls ? duneProfile(start, R, H) : h) + random() * 0.6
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
        temp.motion.set([rolls ? 0.08 + random() * 0.1 : 0, delay, run * cos, run * sin], j * 4)
        temp.slope.set([dh * cos, dh * sin], j * 2)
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
    const from = duneTone(options.color(byId.get(link.sourceId)!.colorKey))
    const to = duneTone(options.color(byId.get(link.targetId)!.colorKey))
    const confusedShare = link.count > 0 ? Math.min(1, link.confusedCount / link.count) : 0
    const width = (5 + 2.4 * Math.sqrt(link.count)) * (compact ? 0.75 : 1)
    for (let n = 0; n < flowCounts[slot]; n++) {
      const t = random()
      const lateral = gauss(random) * width
      const z = Math.abs(gauss(random)) * 2.5
      const confused = random() < confusedShare
      const [size] = pickGrain(random, 0.8)
      const alpha = confused ? 0.4 + random() * 0.25 : 0.62 + random() * 0.33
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
