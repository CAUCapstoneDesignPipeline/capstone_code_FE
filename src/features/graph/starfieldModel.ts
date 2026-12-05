// 전체 그래프 v2의 별 무리 모델 (3D 별 무리 적용계획 4.2, 4.4). 그래프 모델에서 별 목록을 만든다. 순수 함수만 둔다.
//
// 별은 세 갈래다.
//   - 주제 성단: 주제마다 하나. 별의 수는 노트 수를 따른다. 주제 원의 지금 자리를 중심으로 앞뒤 깊이에 퍼진 공 모양 구름
//   - 연결의 흐름: 이어진 주제 쌍마다 하나. 별의 수는 연결 수를 따른다. 그래프의 선과 같은 곡선을 따라 흐르는 띠
//   - 먼 별: 데이터와 관계없이 화면 전체에 깔린 희미한 별. 깊이감을 준다
// 성단과 흐름의 별은 주제(와 선) 번호만 갖고, 지금 자리는 셰이더가 주제별 위치 값에서 더한다.
// 배치는 씨앗(사용자 id)과 주제 id로 만든 난수라 열 때마다 같은 하늘이 나온다.
import type { TopicColorKey } from '../../lib/topicColors'
import type { Rgb } from './bridgeSprites'
import { focalLength, type StarViewport } from './starfieldCamera'

/** 셰이더에 넘기는 주제·선 자리의 수. 이보다 많은 주제와 선은 성단·흐름 없이 그린다 */
export const MAX_TOPICS = 48
export const MAX_LINKS = 96

export type StarTier = 'high' | 'mid' | 'low'

/** 성능 등급별 별의 수 */
export const TIER_BUDGET: Record<StarTier, number> = { high: 20000, mid: 12000, low: 8000 }

/** 별의 갈래. 셰이더의 aRef.x와 같은 값이다 */
export const STAR_KIND = { far: 0, cluster: 1, flow: 2, haze: 3 } as const

export interface StarTopic {
  id: string
  colorKey: TopicColorKey
  noteCount: number
  /** 이 주제에 걸린 연결 수 (답한 연결과 확인할 연결). 성단의 크기를 정한다. 없으면 0으로 본다 */
  linkCount?: number
  /** 주제를 넘는 선이 하나라도 있는지. 없으면 성단이 작고 흐리다 */
  connected: boolean
}

export interface StarLink {
  id: string
  sourceId: string
  targetId: string
  count: number
  confusedCount: number
}

export interface StarfieldInput {
  topics: readonly StarTopic[]
  links: readonly StarLink[]
}

export interface StarfieldOptions {
  /** 난수의 씨앗. 사용자 id */
  seed: string
  tier: StarTier
  viewport: StarViewport
  /** 주제 색 (어두운 테마) */
  color: (key: TopicColorKey) => Rgb
  /** 먼 별의 바탕색 (어두운 테마의 글자색) */
  ink: Rgb
}

/**
 * 별 목록. 별 i의 값은 각 배열의 i번째 칸(들)에 있다.
 * position의 뜻은 갈래마다 다르다 — 먼 별: 그래프 좌표 (x, y, z) / 성단·빛 안개: 주제 중심에서 떨어진 (dx, dy, dz) /
 * 흐름: (곡선 위의 자리 t, 곡선에서 옆으로 떨어진 거리, dz)
 */
export interface Starfield {
  count: number
  /** 먼 별의 수. 먼 별은 목록의 맨 앞(0 … farCount - 1)에 모여 있다 */
  farCount: number
  /**
   * 포인터 중력을 받는 별의 수. 먼 별 다음에 주제 성단(과 빛 안개)이 오고, 흐름은 그 뒤에 있다.
   * 포인터 중력은 0 … pullCount - 1 구간만 움직인다 (빛 안개는 끌리지 않는다)
   */
  pullCount: number
  position: Float32Array
  /** (갈래, 주제 자리 a, 주제 자리 b, 선 자리) — 없으면 -1 */
  ref: Float32Array
  /** (크기 px, 밝기 0…1, 반짝임 위상, 반짝임 세기) */
  look: Float32Array
  /** 0…1 RGB. 흐름은 color(출발 쪽)에서 color2(도착 쪽)로 바뀐다 */
  color: Float32Array
  color2: Float32Array
  /** (움직임 빠르기, 들어올 때의 늦음 초) — 성단: 공전 각속도, 흐름: 곡선을 따라 가는 빠르기(±, px/s) */
  motion: Float32Array
  /** 주제 id → 셰이더의 주제 자리 */
  topicSlots: ReadonlyMap<string, number>
  /** 선 id → 셰이더의 선 자리 */
  linkSlots: ReadonlyMap<string, number>
}

/** FNV-1a. 문자열을 32비트 씨앗으로 */
export function seedOf(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return h >>> 0
}

export function mulberry32(seed: number) {
  let a = seed | 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

type Random = () => number

/** 평균 0, 표준편차 1의 정규분포 (Box–Muller) */
function gauss(random: Random): number {
  const u = Math.max(1e-9, random())
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * random())
}

/** 별 크기의 갈래와 고르는 비율. 작은 별이 대부분이고, 중간·큰 별을 섞어 크기가 고르게 보이지 않게 한다 */
export const STAR_SIZES = {
  medium: { share: 0.2, min: 2, max: 3.2 },
  large: { share: 0.07, min: 3.4, max: 5.4 },
} as const

/** 작은 별 크기 범위(small)를 받아 정해진 비율로 중간·큰 별을 섞어 고른다. 크기와 갈래(0 작음, 1 중간, 2 큼)를 돌려준다 */
function pickSize(random: Random, small: readonly [number, number]): [number, 0 | 1 | 2] {
  const roll = random()
  const t = random()
  if (roll < STAR_SIZES.large.share)
    return [STAR_SIZES.large.min + t * (STAR_SIZES.large.max - STAR_SIZES.large.min), 2]
  if (roll < STAR_SIZES.large.share + STAR_SIZES.medium.share)
    return [STAR_SIZES.medium.min + t * (STAR_SIZES.medium.max - STAR_SIZES.medium.min), 1]
  return [small[0] + t * (small[1] - small[0]), 0]
}

function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
}

/** 성단 하나의 바라는 별 수. 연결이 많을수록 짙다. 연결 없는 주제는 작은 점에 맞춰 드문 별 몇 개다 */
export function clusterWant(topic: StarTopic): number {
  const base = 110 + 34 * Math.sqrt(Math.max(0, topic.linkCount ?? 0)) * 4
  return Math.round(Math.min(1500, topic.connected ? base : base * 0.22))
}

/** 흐름 하나의 바라는 별 수. 연결이 많을수록 짙고, 이해 안 됨이 많을수록 드문드문하다 */
export function flowWant(link: StarLink): number {
  const base = 90 + 70 * Math.sqrt(Math.max(1, link.count)) * 1.6
  const confused = link.count > 0 ? Math.min(1, link.confusedCount / link.count) : 0
  return Math.round(Math.min(1100, base * (1 - 0.5 * confused)))
}

/** 성단의 반지름 (px). 연결이 많을수록 크다 (노드 크기와 같은 기준). 연결 없는 주제는 작은 점 둘레만 덮는다 */
export function clusterRadius(topic: StarTopic, most: number, compact: boolean): number {
  if (!topic.connected) return 30 * (compact ? 0.72 : 1)
  const share = most > 0 ? Math.sqrt(Math.max(0, topic.linkCount ?? 0) / most) : 0
  const r = 78 + 104 * share
  return r * (compact ? 0.72 : 1)
}

/** 크기를 견줄 가장 큰 연결 수 (연결된 주제만) */
export function fieldMostLinks(topics: readonly StarTopic[]): number {
  return topics.reduce((m, t) => (t.connected ? Math.max(m, t.linkCount ?? 0) : m), 0)
}

/**
 * 셰이더의 주제·선 자리. 앞에서부터 MAX_TOPICS개의 주제와, 양 끝이 자리를 가진 선 MAX_LINKS개까지 자리를 준다.
 * 별 무리와 모래알이 같은 자리를 쓴다
 */
export function fieldSlots(input: StarfieldInput) {
  const topics = input.topics.slice(0, MAX_TOPICS)
  const topicSlots: ReadonlyMap<string, number> = new Map(topics.map((t, i) => [t.id, i]))
  const links = input.links
    .filter((l) => topicSlots.has(l.sourceId) && topicSlots.has(l.targetId))
    .slice(0, MAX_LINKS)
  const linkSlots: ReadonlyMap<string, number> = new Map(links.map((l, i) => [l.id, i]))
  return { topics, links, topicSlots, linkSlots }
}

/** 별 목록을 만든다. 같은 입력이면 같은 하늘이다 */
export function buildStarfield(input: StarfieldInput, options: StarfieldOptions): Starfield {
  const { viewport } = options
  const compact = viewport.width < 720
  const focal = focalLength(viewport)
  const budget = TIER_BUDGET[options.tier]

  const { topics, links, topicSlots, linkSlots } = fieldSlots(input)
  const byId = new Map(topics.map((t) => [t.id, t]))
  const most = fieldMostLinks(topics)

  // 데이터 별(성단·흐름)이 쓸 몫을 먼저 정하고, 나머지를 먼 별로 채운다
  const clusterWants = topics.map(clusterWant)
  const flowWants = links.map(flowWant)
  const wanted = clusterWants.reduce((a, b) => a + b, 0) + flowWants.reduce((a, b) => a + b, 0)
  const dataCap = Math.round(budget * 0.62)
  const scale = wanted > dataCap ? dataCap / wanted : 1
  const clusterCounts = clusterWants.map((n) => Math.round(n * scale))
  const flowCounts = flowWants.map((n) => Math.round(n * scale))
  const hazePer = 5
  const dataCount =
    clusterCounts.reduce((a, b) => a + b, 0) +
    flowCounts.reduce((a, b) => a + b, 0) +
    topics.length * hazePer
  const farCount = Math.max(
    Math.round(budget * 0.38),
    Math.min(Math.round(budget * 0.6), budget - dataCount),
  )
  const count = dataCount + farCount

  const position = new Float32Array(count * 3)
  const ref = new Float32Array(count * 4)
  const look = new Float32Array(count * 4)
  const color = new Float32Array(count * 3)
  const color2 = new Float32Array(count * 3)
  const motion = new Float32Array(count * 2)
  let i = 0
  const put = (
    p: [number, number, number],
    r: [number, number, number, number],
    l: [number, number, number, number],
    c: Rgb,
    c2: Rgb,
    m: [number, number],
  ) => {
    position.set(p, i * 3)
    ref.set(r, i * 4)
    look.set(l, i * 4)
    color.set([c[0] / 255, c[1] / 255, c[2] / 255], i * 3)
    color2.set([c2[0] / 255, c2[1] / 255, c2[2] / 255], i * 3)
    motion.set(m, i * 2)
    i += 1
  }
  const root = seedOf(options.seed)
  const warm: Rgb = [202, 191, 176]
  const gold: Rgb = [221, 170, 97]

  // 먼 별: 앞뒤 깊이에 고루. 깊을수록 넓게 깔아 확대·이동해도 가장자리가 비지 않는다
  {
    const random = mulberry32(root ^ 0x5eed)
    const cx = viewport.width / 2
    const cy = viewport.height / 2
    for (let n = 0; n < farCount; n++) {
      const front = random() < 0.12
      const z = front ? random() * focal * 0.55 : -focal * (0.12 + 2.9 * random() ** 0.8)
      const spread = 1.9 * ((focal - z) / focal) + 0.5
      const x = cx + (random() - 0.5) * viewport.width * spread
      const y = cy + (random() - 0.5) * viewport.height * spread
      const tint = random()
      const c = tint < 0.16 ? warm : tint > 0.9 ? mixRgb(options.ink, gold, 0.4) : options.ink
      const [size, grade] = pickSize(random, [0.7, 1.8])
      // 큰 별은 밝되 덩어리처럼 보이지 않게 밝기의 폭을 좁힌다
      const alpha =
        grade === 2
          ? 0.5 + random() * 0.3
          : grade === 1
            ? 0.45 + random() * 0.4
            : 0.28 + random() * 0.42
      put(
        [x, y, z],
        [STAR_KIND.far, -1, -1, -1],
        [size, alpha, random() * 6.283, random() < 0.6 ? 0.25 + random() * 0.55 : 0],
        c,
        c,
        [0, random() * 0.5],
      )
    }
  }

  // 주제 성단과 그 둘레의 옅은 빛 안개
  topics.forEach((topic, slot) => {
    const random = mulberry32(root ^ seedOf(topic.id))
    const tone = options.color(topic.colorKey)
    const radius = clusterRadius(topic, most, compact)
    const dim = topic.connected ? 1 : 0.4
    for (let n = 0; n < clusterCounts[slot]; n++) {
      // 가운데가 짙은 공. 깊이 쪽으로 조금 더 길게 퍼진다
      const g = Math.abs(gauss(random)) * 0.55 + random() * 0.22
      const theta = random() * Math.PI * 2
      const phi = Math.acos(2 * random() - 1)
      const r = radius * Math.min(1.9, g)
      const dx = r * Math.sin(phi) * Math.cos(theta)
      const dy = r * Math.sin(phi) * Math.sin(theta)
      const dz = r * Math.cos(phi) * 1.6
      const c = mixRgb(tone, options.ink, random() * 0.45)
      const [size, grade] = pickSize(random, [0.8, 2.2])
      const alpha = (grade === 2 ? 0.5 + random() * 0.3 : 0.42 + random() * 0.5) * dim
      // 가까운 별일수록 빨리 돈다 (느린 공전)
      const spin = (0.05 + random() * 0.05) * (random() < 0.5 ? -1 : 1) * (60 / (60 + r))
      put(
        [dx, dy, dz],
        [STAR_KIND.cluster, slot, -1, -1],
        [size, alpha, random() * 6.283, random() < 0.5 ? 0.3 + random() * 0.4 : 0],
        c,
        c,
        [spin, random() * 0.45],
      )
    }
    for (let n = 0; n < hazePer; n++) {
      const r = radius * 0.5 * random()
      const a = random() * Math.PI * 2
      const size = radius * (1.1 + random() * 1.3)
      put(
        [Math.cos(a) * r, Math.sin(a) * r, (random() - 0.5) * radius],
        [STAR_KIND.haze, slot, -1, -1],
        [size, 0.075 * dim, 0, 0],
        tone,
        tone,
        [0, 0.2 + random() * 0.4],
      )
    }
  })

  // 여기까지(먼 별, 성단, 빛 안개)가 포인터 중력을 받는다
  const pullCount = i

  // 연결의 흐름: 그래프의 선과 같은 곡선을 따라 흐르는 띠
  links.forEach((link, slot) => {
    const a = topicSlots.get(link.sourceId)!
    const b = topicSlots.get(link.targetId)!
    const random = mulberry32(root ^ seedOf(link.id))
    const from = options.color(byId.get(link.sourceId)!.colorKey)
    const to = options.color(byId.get(link.targetId)!.colorKey)
    const confusedShare = link.count > 0 ? Math.min(1, link.confusedCount / link.count) : 0
    const width = (9 + 3.5 * Math.sqrt(link.count)) * (compact ? 0.75 : 1)
    for (let n = 0; n < flowCounts[slot]; n++) {
      const t = random()
      const lateral = gauss(random) * width
      const dz = gauss(random) * width * 2.2
      const confused = random() < confusedShare
      const size = 0.9 + random() * 1.3
      const alpha = confused ? 0.22 + random() * 0.22 : 0.5 + random() * 0.45
      const speed = (14 + random() * 16) * (random() < 0.5 ? 1 : -1)
      put(
        [t, lateral, dz],
        [STAR_KIND.flow, a, b, slot],
        [size, alpha, random() * 6.283, confused ? 0.6 : 0.2],
        from,
        to,
        [speed, 0.35 + random() * 0.5],
      )
    }
  })

  return {
    count: i,
    farCount,
    pullCount,
    position,
    ref,
    look,
    color,
    color2,
    motion,
    topicSlots,
    linkSlots,
  }
}
