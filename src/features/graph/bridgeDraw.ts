// 전체 그래프 v2의 한 프레임을 그린다 (설계서 4.6 "그리기"). 상태는 BridgeCanvas의 엔진이 갖고, 여기는 받은 장면을 그리기만 한다.
// 순서: 선의 번짐 → 선 → 빛 점 → 노드 후광 → 노드 → (화면 좌표로) 선의 숫자, 주제 이름.
// 한 주제 쌍은 가닥 셋까지 그린다. 색이 아니라 선 모양으로 구분한다 (design.md 발견):
// 이해함은 실선(이해 안 됨이 섞이면 가운데에 점선), 알고 있던 내용은 가는 실선, 확인 전은 가는 점선과 "확인할 연결 N".
import type { BridgeLink, BridgeNode, StrandKind } from './bridges'
import type { BridgeLayout } from './bridgeGeometry'
import { HALO_SPREAD, rgba, type BridgePalette, type NodeSprite, type Rgb } from './bridgeSprites'

/** 곡선 하나를 나누는 구간 수. 점은 CURVE_SEGMENTS + 1개다 */
export const CURVE_SEGMENTS = 40

export interface LabelPlace {
  /** 줄여 쓴 이름 */
  text: string
  /** 노드 중심에서 글자 쪽으로 가는 단위 방향 */
  dx: number
  dy: number
  align: CanvasTextAlign
  baseline: CanvasTextBaseline
  /** 노트 제목을 이웃과 겹치지 않게 세로로 민 거리 (월드 px) */
  oy: number
}

export interface SceneNode {
  node: BridgeNode
  /** 지금 그릴 자리 (스프링 위치 + 떠다니는 폭) */
  x: number
  y: number
  r: number
  sprite: NodeSprite
  dot: HTMLCanvasElement
  /** 선의 끝을 이끄는 빛, 새 선을 훑는 빛 */
  spark: HTMLCanvasElement
  /** 선에 쓰는 색 */
  stroke: Rgb
  /** 나타난 정도 0 … 1 */
  appear: number
  /** 어둡게 -1 … 보통 0 … 밝게 1 */
  emph: number
  hover: number
  selected: number
  /** 선이 닿았을 때 한 번 번지는 빛 1 → 0 */
  pulse: number
  label: LabelPlace
  /** 주제가 펼쳐진 정도 0 … 1. 원이 조금 커지고 옅어진다 */
  open: number
  /** 다른 주제가 펼쳐져 이 주제가 흐려진 정도 0 … 1 */
  fade: number
  /** 모델에서 빠져 사라지는 중 (접힌 주제의 노트) */
  leaving: boolean
  /** 펼친 주제의 이름 아래 줄 ("노트 n개가 이어짐"). 없으면 null */
  center: { sub: string } | null
  /** 지난 프레임에 그린 모양 (drawScene이 채운다). WebGL 배경이 유리구슬을 같은 모양으로 그린다 */
  look?: NodeLook
}

export interface SceneLink {
  link: BridgeLink
  kind: StrandKind
  /** 이 가닥의 수 (answered면 이해함·이해 안 됨, known이면 알고 있던 내용, pending이면 확인 전) */
  count: number
  /** 같은 쌍에서 몇 번째 가닥인지 (0부터) */
  lane: number
  /** 곡선을 원의 중심 쪽으로 당기는 비율 (strandPull) */
  pull: number
  a: SceneNode
  b: SceneNode
  /** a의 색에서 b의 색으로 가는 색 띠 (blendStops) */
  colors: readonly string[]
  /** 곡선 위의 점 (x0, y0, x1, y1, …) */
  points: Float32Array
  /** 곡선의 길이 (px) */
  length: number
  /** 기본 굵기 (px) */
  width: number
  /** 그려진 정도 0 … 1 (들어올 때 source에서 target으로 자란다) */
  drawn: number
  /** 있는 정도 0 … 1 (모델에서 빠지면 사라진다) */
  presence: number
  emph: number
  hover: number
  selected: number
  /** 새로 생긴 선의 반짝임 진행 0 … 1. 반짝이지 않으면 -1 */
  flash: number
  /** 가운데 숫자가 보이는 정도 */
  label: number
  /** 빛 점이 보이는 정도 */
  dots: number
  /** 선마다 다른 깜박임·빛 점의 어긋남 0 … 1 */
  phase: number
}

export interface Scene {
  ctx: CanvasRenderingContext2D
  width: number
  height: number
  dpr: number
  view: { x: number; y: number; k: number }
  palette: BridgePalette
  layout: BridgeLayout
  nodes: readonly SceneNode[]
  links: readonly SceneLink[]
  /** 흐른 시간 (초). 깜박임에 쓴다 */
  time: number
  /** 빛 점이 선을 따라 간 거리 (px) */
  travel: number
  /** 선택이 있어 조용해진 정도 0 … 1 */
  quiet: number
  /** 움직임을 그리는지 (prefers-reduced-motion이면 false) */
  motion: boolean
  /** "아직 연결 없음" 글자 */
  isolatedText: string
  /** 펼침·접힘 전환의 진행 0 … 1 (전환 중이 아니면 1). 노트 제목은 노트가 자리를 잡은 뒤에 나타난다 */
  morph: number
  /** WebGL 모래 배경이 유리구슬을 그려 주는 노드 id. 이 노드들은 몸통을 그리지 않는다 (없으면 모두 그린다) */
  fieldGlass?: ReadonlySet<string> | null
}

const TAU = Math.PI * 2
/** 노드 가장자리와 이름 사이 (px). bridgeLayout이 비워 두는 간격과 같다 */
const LABEL_GAP = 8

export const easeOutCubic = (t: number) => 1 - (1 - t) ** 3
export const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)
const easeOutBack = (t: number) => 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2
const clamp01 = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t)
const smooth = (a: number, b: number, t: number) => {
  const u = clamp01((t - a) / (b - a))
  return u * u * (3 - 2 * u)
}

/** 노드가 나타날 때의 크기 배율 */
export function appearScale(appear: number): number {
  return appear >= 1 ? 1 : 0.5 + 0.5 * easeOutBack(clamp01(appear))
}

function pointAt(points: Float32Array, t: number): [number, number] {
  const f = clamp01(t) * CURVE_SEGMENTS
  const i = Math.min(CURVE_SEGMENTS - 1, Math.floor(f))
  const u = f - i
  const x0 = points[i * 2]
  const y0 = points[i * 2 + 1]
  return [x0 + (points[i * 2 + 2] - x0) * u, y0 + (points[i * 2 + 3] - y0) * u]
}

/** 곡선의 t0 … t1 구간을 길로 잡는다 */
function trace(ctx: CanvasRenderingContext2D, points: Float32Array, t0: number, t1: number) {
  const [sx, sy] = pointAt(points, t0)
  ctx.beginPath()
  ctx.moveTo(sx, sy)
  const first = Math.floor(t0 * CURVE_SEGMENTS) + 1
  const last = Math.ceil(t1 * CURVE_SEGMENTS) - 1
  for (let i = first; i <= last; i++) ctx.lineTo(points[i * 2], points[i * 2 + 1])
  const [ex, ey] = pointAt(points, t1)
  ctx.lineTo(ex, ey)
}

/** 곡선이 노드의 가장자리를 벗어나는 t. fromEnd면 끝에서 거꾸로 찾는다 */
function rimT(points: Float32Array, node: SceneNode, fromEnd: boolean): number {
  const r = node.r * appearScale(node.appear) - 0.5
  const r2 = r * r
  let prev = 0
  for (let step = 0; step <= CURVE_SEGMENTS; step++) {
    const i = fromEnd ? CURVE_SEGMENTS - step : step
    const dx = points[i * 2] - node.x
    const dy = points[i * 2 + 1] - node.y
    const d2 = dx * dx + dy * dy
    if (d2 > r2) {
      if (step === 0) return fromEnd ? 1 : 0
      const d = Math.sqrt(d2)
      const u = (r - prev) / Math.max(0.001, d - prev)
      const at = (step - 1 + u) / CURVE_SEGMENTS
      return fromEnd ? 1 - at : at
    }
    prev = Math.sqrt(d2)
  }
  return fromEnd ? 0 : 1
}

/** 선이 많을수록 작아지는 값 (1 → 0). 번짐과 빛이 쌓여 하얗게 뜨지 않게 세기를 나눈다 */
function crowdScale(scene: Scene): number {
  return 1 / Math.sqrt(Math.max(1, scene.links.length / 9))
}

interface LinkPass {
  link: SceneLink
  t0: number
  /** 그려진 끝 */
  tip: number
  t1: number
  alpha: number
  /** 밝아진 정도 (호버, 선택, 반짝임) */
  hot: number
  width: number
  gradient: CanvasGradient
  /** 이해 안 됨이 섞인 선의 느린 깜박임 0.5 … 1 */
  blink: number
}

function linkPasses(scene: Scene): LinkPass[] {
  const { ctx } = scene
  const passes: LinkPass[] = []
  for (const link of scene.links) {
    if (link.presence <= 0.004 || link.drawn <= 0) continue
    const t0 = rimT(link.points, link.a, false)
    const t1 = rimT(link.points, link.b, true)
    if (t1 <= t0) continue
    const flash = link.flash >= 0 ? Math.sin(Math.PI * link.flash) : 0
    const hot = Math.min(1.6, link.hover + link.selected * 0.7 + flash * 0.9)
    const dim = link.emph < 0 ? 1 + link.emph * 0.82 : 1
    const gradient = ctx.createLinearGradient(link.a.x, link.a.y, link.b.x, link.b.y)
    const last = link.colors.length - 1
    link.colors.forEach((color, i) => gradient.addColorStop(i / last, color))
    let blink = 1
    if (link.kind === 'answered' && link.link.confusedCount > 0 && scene.motion) {
      const depth = 0.5 * (1 - 0.65 * scene.quiet) * (1 - 0.6 * Math.min(1, hot))
      blink = 1 - depth * (0.5 - 0.5 * Math.cos(TAU * (scene.time / 3.6 + link.phase)))
    }
    passes.push({
      link,
      t0,
      tip: t0 + (t1 - t0) * link.drawn,
      t1,
      alpha: link.presence * dim,
      hot,
      width: link.width * (1 + 0.4 * link.hover + 0.22 * link.selected) + link.hover * 0.8,
      gradient,
      blink,
    })
  }
  return passes
}

function drawLinks(scene: Scene, passes: LinkPass[]) {
  const { ctx, palette } = scene
  const dark = palette.theme === 'dark'
  // 선이 많으면 가운데에서 번짐이 쌓여 하얗게 뜬다. 수에 맞춰 번짐을 줄인다
  const crowd = crowdScale(scene)
  const glow = (dark ? 0.2 : 0.13) * crowd
  // 좁은 화면에서는 선이 가늘다. 번짐도 같이 좁혀야 선이 하나씩 구분된다
  const spread = scene.layout.compact ? 0.5 : 1
  // 선이 빽빽하면 선 자체도 조금 가라앉혀 겹친 곳이 덩어리지지 않게 한다
  const thin = 0.72 + 0.28 * crowd

  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.setLineDash([])
  ctx.globalCompositeOperation = palette.glow
  for (const p of passes) {
    // 확인 전 가닥은 번지지 않는다 (아직 확인한 지식이 아니다). 알고 있던 내용은 옅게 번진다
    if (p.link.kind === 'pending') continue
    const lift = (0.5 + p.link.emph * 0.2 + p.hot * 0.9) * (p.link.kind === 'known' ? 0.45 : 1)
    const a = p.alpha * p.blink * lift
    if (a <= 0.003) continue
    ctx.strokeStyle = p.gradient
    trace(ctx, p.link.points, p.t0, p.tip)
    ctx.globalAlpha = Math.min(1, a * glow * 0.6)
    ctx.lineWidth = p.width + (11 + p.hot * 5) * spread
    ctx.stroke()
    ctx.globalAlpha = Math.min(1, a * glow)
    ctx.lineWidth = p.width + (4.5 + p.hot * 2) * spread
    ctx.stroke()
  }

  ctx.globalCompositeOperation = 'source-over'
  for (const p of passes) {
    const { link } = p
    const core = Math.min(
      1,
      (dark ? 0.74 : 0.86) * thin + Math.max(0, link.emph) * 0.26 + p.hot * 0.3,
    )
    ctx.strokeStyle = p.gradient
    ctx.lineWidth = p.width
    if (link.kind === 'pending') {
      // 확인 전: 가는 점선. 움직임을 켜 두면 점선이 천천히 흘러 확인할 곳임을 알린다
      ctx.globalAlpha = p.alpha * Math.min(1, core * 0.82 + p.hot * 0.25)
      ctx.lineCap = 'butt'
      const dash = Math.max(3, p.width * 2.6)
      ctx.setLineDash([dash, dash * 1.45])
      ctx.lineDashOffset = scene.motion ? -(scene.travel * 0.35) % (dash * 2.45) : 0
      trace(ctx, link.points, p.t0, p.tip)
      ctx.stroke()
      ctx.setLineDash([])
      ctx.lineDashOffset = 0
      ctx.lineCap = 'round'
      continue
    }
    if (link.kind === 'known') {
      // 알고 있던 내용: 가는 실선
      ctx.globalAlpha = p.alpha * core * 0.9
      trace(ctx, link.points, p.t0, p.tip)
      ctx.stroke()
      continue
    }
    const confused = link.link.confusedCount
    if (confused <= 0) {
      ctx.globalAlpha = p.alpha * core
      trace(ctx, link.points, p.t0, p.tip)
      ctx.stroke()
      continue
    }
    // 이해 안 됨이 섞인 선: 가운데에 점선 구간을 넣는다. 모두 이해 안 됨이면 전체가 점선이다
    const share = confused / Math.max(1, link.count)
    const span = share >= 1 ? 1 : Math.max(0.38, share * 0.9)
    const lo = share >= 1 ? p.t0 : 0.5 - span / 2
    const hi = share >= 1 ? p.t1 : 0.5 + span / 2
    const from = Math.max(p.t0, lo)
    const to = Math.min(p.t1, hi)
    ctx.globalAlpha = p.alpha * core
    if (from > p.t0 && p.tip > p.t0) {
      trace(ctx, link.points, p.t0, Math.min(p.tip, from))
      ctx.stroke()
    }
    if (p.tip > to && to < p.t1) {
      trace(ctx, link.points, to, p.tip)
      ctx.stroke()
    }
    if (p.tip > from) {
      ctx.globalAlpha = p.alpha * core * p.blink
      ctx.lineCap = 'butt'
      ctx.setLineDash([Math.max(5, p.width * 1.7), Math.max(4.5, p.width * 1.5)])
      trace(ctx, link.points, from, Math.min(p.tip, to))
      ctx.stroke()
      ctx.setLineDash([])
      ctx.lineCap = 'round'
    }
  }
  ctx.globalAlpha = 1
}

/** 곡선 위 t 자리에 빛 점을 찍는다. 색은 가까운 쪽 주제 색으로 넘어간다 */
function stamp(
  scene: Scene,
  link: SceneLink,
  t: number,
  size: number,
  alpha: number,
  spark = false,
) {
  if (alpha <= 0.01) return
  const { ctx, palette } = scene
  const from = spark ? link.a.spark : link.a.dot
  const to = spark ? link.b.spark : link.b.dot
  const [x, y] = pointAt(link.points, t)
  const half = size / 2
  if (palette.glow === 'lighter') {
    // 더해 겹치는 합성에서는 두 색의 세기 합이 1이 되게 나눈다
    ctx.globalAlpha = alpha * (1 - t)
    ctx.drawImage(from, x - half, y - half, size, size)
    ctx.globalAlpha = alpha * t
    ctx.drawImage(to, x - half, y - half, size, size)
  } else {
    // 일반 합성에서는 한쪽을 다 그리고 그 위에 다른 쪽을 얹어야 구슬이 비치지 않는다
    ctx.globalAlpha = alpha
    ctx.drawImage(from, x - half, y - half, size, size)
    ctx.globalAlpha = alpha * t
    ctx.drawImage(to, x - half, y - half, size, size)
  }
}

function drawSparks(scene: Scene, passes: LinkPass[]) {
  const { ctx, palette } = scene
  ctx.globalCompositeOperation = palette.glow
  // 선이 많으면 빛 점도 줄인다. 화면 전체의 점이 60개 안팎을 넘지 않는다
  const crowd = crowdScale(scene)
  const perLink = Math.max(1, Math.min(5, Math.round(60 / Math.max(1, scene.links.length))))
  for (const p of passes) {
    const { link } = p
    const span = p.t1 - p.t0
    const dotSize = scene.layout.compact ? (link.width + 4) * 2.3 : (link.width + 6.5) * 2.6

    // 들어올 때 선의 끝을 이끄는 빛
    if (link.drawn < 1) {
      const head = Math.min(1, link.drawn * 10) * Math.min(1, (1 - link.drawn) * 5)
      stamp(scene, link, p.tip, dotSize * 1.5, p.alpha * head * crowd, true)
    }
    // 새로 생긴 선을 한 번 훑는 빛
    if (link.flash >= 0 && link.kind !== 'pending') {
      const at = p.t0 + span * easeInOutCubic(link.flash)
      stamp(scene, link, at, dotSize * 1.7, p.alpha * Math.sin(Math.PI * link.flash) * crowd, true)
    }
    // 이해함 선을 따라 천천히 흐르는 빛 점 (선당 최대 5개)
    if (link.kind !== 'answered') continue
    if (!scene.motion || link.dots <= 0.01 || link.link.confusedCount > 0) continue
    const count = Math.min(perLink, Math.max(1, link.count))
    const lit = link.emph < 0 ? 1 + link.emph : 1
    const fade = 14 / Math.max(40, link.length)
    for (let j = 0; j < count; j++) {
      // 첫 점만 남기고 나머지는 선택이 있으면 사라진다
      const keep = j === 0 ? 1 - 0.35 * scene.quiet : 1 - scene.quiet
      const alpha = p.alpha * link.dots * lit * keep
      if (alpha <= 0.01) continue
      const u = (scene.travel / Math.max(40, link.length) + link.phase + j / count) % 1
      // 짝수 번째는 source → target, 홀수 번째는 반대로 흐른다
      const t = p.t0 + span * (j % 2 === 0 ? u : 1 - u)
      const edge = smooth(p.t0, p.t0 + fade, t) * (1 - smooth(p.t1 - fade, p.t1, t))
      stamp(scene, link, t, dotSize, alpha * edge)
    }
  }
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = 'source-over'
}

/** 노드가 지금 보이는 모양: 그릴 반지름, 몸통의 불투명도, 고르거나 올려 밝아진 정도 (WebGL 유리구슬도 이 값으로 그린다) */
export interface NodeLook {
  r: number
  alpha: number
  lift: number
}

export function nodeLook(n: SceneNode): NodeLook {
  const muted = !n.node.connected
  // 펼친 주제는 옅어져 노트와 선이 앞에 선다. 다른 주제가 펼쳐지면 접힌 주제는 흐려지되 사라지지 않는다
  const open = easeInOutCubic(clamp01(n.open))
  const alpha = easeOutCubic(clamp01(n.appear * 1.5)) * (1 - 0.45 * n.fade)
  const dim = n.emph < 0 ? 1 + n.emph * 0.66 : 1
  const lift = clamp01(Math.max(0, n.emph) * 0.35 + n.hover * 0.6 + n.selected * 0.9)
  // 고른 노드는 조금 커진다 (테두리 선 대신 크기와 빛으로 보인다)
  const r = n.r * appearScale(n.appear) * (1 + 0.06 * Math.max(n.selected, n.hover * 0.6))
  return { r, alpha: alpha * dim * (muted ? 0.78 : 1) * (1 - 0.6 * open), lift }
}

function drawNodes(scene: Scene) {
  const { ctx, palette, layout } = scene
  const dark = palette.theme === 'dark'
  for (const n of scene.nodes) {
    if (n.appear <= 0) continue
    const look = nodeLook(n)
    n.look = look
    const open = easeInOutCubic(clamp01(n.open))
    const alpha = easeOutCubic(clamp01(n.appear * 1.5)) * (1 - 0.45 * n.fade)
    const dim = n.emph < 0 ? 1 + n.emph * 0.66 : 1
    const r = look.r

    // 고르거나 올렸을 때, 선이 닿았을 때의 빛 (테두리 선은 긋지 않는다)
    const glow = look.lift + n.pulse * 0.9
    const haloAlpha = alpha * dim * glow * (1 - 0.65 * open)
    if (haloAlpha > 0.01) {
      const size = r * 2 * HALO_SPREAD * (1 + n.pulse * 0.16 + n.hover * 0.05)
      ctx.globalCompositeOperation = palette.glow
      ctx.globalAlpha = Math.min(1, haloAlpha)
      ctx.drawImage(n.sprite.halo, n.x - size / 2, n.y - size / 2, size, size)
      ctx.globalCompositeOperation = 'source-over'
    }

    // 라이트 테마의 유리구슬은 모래 셰이더가 아래 모래를 굴절시켜 그린다. 그렇지 않을 때만 대체 그림을 찍는다
    if (!scene.fieldGlass?.has(n.node.id) && look.alpha > 0.005) {
      const body = r * 2 * n.sprite.bodyScale
      ctx.globalCompositeOperation = n.sprite.blend
      // 빛나는 핵은 고르거나 올리면 조금 더 밝다
      ctx.globalAlpha = Math.min(1, look.alpha * (dark ? 1 + 0.15 * look.lift : 1))
      ctx.drawImage(n.sprite.body, n.x - body / 2, n.y - body / 2, body, body)
      if (dark && look.lift > 0.01) {
        // 가운데 빛을 한 번 더 얹어 밝힌다
        ctx.globalAlpha = Math.min(1, look.alpha * look.lift * 0.22)
        const core = body * 0.45
        ctx.drawImage(n.sprite.body, n.x - core / 2, n.y - core / 2, core, core)
      }
      ctx.globalCompositeOperation = 'source-over'
    }

    // 주제 안 연결 수 배지 (오른쪽 위 테두리)
    const inner = n.node.internalCount
    if (inner > 0) {
      const br = layout.compact ? 7.5 : 8.5
      // 이름이 오른쪽에 놓인 노드는 배지를 왼쪽 위로 옮겨 이름과 겹치지 않게 한다
      const bx = n.x + r * Math.SQRT1_2 * (n.label.dx > 0.3 ? -1 : 1)
      const by = n.y - r * Math.SQRT1_2
      ctx.globalAlpha = alpha * (n.emph < 0 ? 1 + n.emph * 0.5 : 1)
      ctx.fillStyle = rgba(palette.raised)
      ctx.beginPath()
      ctx.arc(bx, by, br, 0, TAU)
      ctx.fill()
      ctx.strokeStyle = rgba(n.stroke)
      ctx.lineWidth = 1.25
      ctx.stroke()
      ctx.fillStyle = rgba(palette.ink)
      ctx.font = `600 ${inner > 9 ? br * 1.05 : br * 1.25}px ${palette.font}`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'alphabetic'
      const text = inner > 99 ? '99+' : String(inner)
      const m = ctx.measureText(text)
      ctx.fillText(text, bx, by + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2)
    }

    // 확인할 연결 수 배지 (아래쪽 테두리, 점선 테두리). 그 주제가 한쪽인 확인할 연결 전체를 센다.
    // 확인 전 점선은 기본에서 그리지 않으므로 이 배지가 알린다 (주제색·라벨 설계서 11장). 답한 배지와 테두리 모양으로 구분한다
    const waiting = n.node.kind === 'topic' ? n.node.pendingTotal : 0
    if (waiting > 0) {
      const br = layout.compact ? 7.5 : 8.5
      const bx = n.x + r * Math.SQRT1_2 * (n.label.dx > 0.3 ? -1 : 1)
      // 이름이 아래에 놓인 노드는 배지를 위로 올려 이름과 겹치지 않게 한다 (안 연결 배지의 반대편)
      const by = n.label.dy > 0.3 ? n.y - r * Math.SQRT1_2 : n.y + r * Math.SQRT1_2
      const onTop = n.label.dy > 0.3 && inner > 0
      const x = onTop ? n.x - r * Math.SQRT1_2 * (n.label.dx > 0.3 ? -1 : 1) : bx
      ctx.globalAlpha = alpha * (n.emph < 0 ? 1 + n.emph * 0.5 : 1)
      ctx.fillStyle = rgba(palette.raised)
      ctx.beginPath()
      ctx.arc(x, by, br, 0, TAU)
      ctx.fill()
      ctx.strokeStyle = rgba(palette.ink, dark ? 0.72 : 0.62)
      ctx.lineWidth = 1.25
      ctx.setLineDash([2.2, 2])
      ctx.stroke()
      ctx.setLineDash([])
      ctx.fillStyle = rgba(palette.ink)
      ctx.font = `600 ${waiting > 9 ? br * 1.05 : br * 1.25}px ${palette.font}`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'alphabetic'
      const text = waiting > 99 ? '99+' : String(waiting)
      const m = ctx.measureText(text)
      ctx.fillText(text, x, by + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2)
    }
  }
  ctx.globalAlpha = 1
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath()
  if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, r)
  else ctx.rect(x, y, w, h)
}

/**
 * 노드와 그 이름이 화면에서 차지하는 상자 (캔버스 CSS px). drawLabels와 같은 자리 계산이다.
 * 선 말풍선이 이 상자를 피해 놓인다
 */
export function nodeScreenRects(
  ctx: CanvasRenderingContext2D,
  n: SceneNode,
  view: { x: number; y: number; k: number },
  layout: BridgeLayout,
  palette: BridgePalette,
): { left: number; top: number; right: number; bottom: number }[] {
  const grow = Math.max(0.92, Math.min(1.3, view.k ** 0.3))
  const note = n.node.kind === 'note'
  const size = note
    ? (layout.compact ? 11 : 12) * Math.min(grow, Math.max(0.62, view.k))
    : (layout.compact ? 12 : 13) * grow
  const r = n.r * appearScale(n.appear) * view.k
  const cx = n.x * view.k + view.x
  const cy = n.y * view.k + view.y
  const body = { left: cx - r - 4, top: cy - r - 4, right: cx + r + 4, bottom: cy + r + 4 }
  const reach = r + LABEL_GAP + n.selected * 3
  const x = cx + n.label.dx * reach
  const y = cy + n.label.dy * reach + n.label.oy * view.k
  ctx.save()
  ctx.font = note ? `400 ${size}px ${palette.font}` : `500 ${size}px ${palette.font}`
  const width = ctx.measureText(n.label.text).width
  ctx.restore()
  // 펼친 주제는 이름 아래 "노트 n개가 이어짐" 줄까지 본다
  const height = size * 1.3 * (n.center ? 2 : 1)
  const left = n.label.align === 'left' ? x : n.label.align === 'right' ? x - width : x - width / 2
  const top =
    n.label.baseline === 'top' ? y : n.label.baseline === 'bottom' ? y - height : y - height / 2
  return [body, { left: left - 3, top: top - 3, right: left + width + 3, bottom: top + height + 3 }]
}

/** 화면 좌표로 그리는 글자. 확대해도 글자 크기는 거의 그대로라 또렷하다 */
function drawLabels(scene: Scene) {
  const { ctx, palette, view, layout } = scene
  const dark = palette.theme === 'dark'
  const grow = Math.max(0.92, Math.min(1.3, view.k ** 0.3))

  // 답한 연결과 확인할 연결이 함께 있는 쌍: 확인 전 점선 대신 실선 위에 수 없는 작은 점선 고리를 둔다.
  // 이름표처럼 자리를 차지하지 않게 작고, 선 가운데(수 자리)를 피해 출발 쪽 3할에 놓는다
  const ring = 3.2 * grow
  for (const link of scene.links) {
    if (link.kind === 'pending' || link.lane !== 0 || !(link.link.pendingHidden ?? 0)) continue
    const alpha =
      link.presence * clamp01(link.drawn * 4 - 3) * (link.emph < 0 ? 1 + link.emph * 0.7 : 1)
    if (alpha <= 0.01) continue
    const [wx, wy] = pointAt(link.points, 0.3)
    const x = wx * view.k + view.x
    const y = wy * view.k + view.y
    ctx.globalAlpha = alpha
    ctx.beginPath()
    ctx.arc(x, y, ring, 0, TAU)
    ctx.fillStyle = rgba(palette.raised)
    ctx.fill()
    ctx.strokeStyle = rgba(palette.ink, dark ? 0.78 : 0.66)
    ctx.lineWidth = 1.1
    ctx.setLineDash([1.6, 1.4])
    ctx.stroke()
    ctx.setLineDash([])
  }

  // 선 가운데의 연결 수
  const pill = (layout.compact ? 10.5 : 11) * grow
  ctx.font = `600 ${pill}px ${palette.font}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  for (const link of scene.links) {
    const alpha = link.label * link.presence * (link.emph < 0 ? 1 + link.emph * 0.7 : 1)
    if (alpha <= 0.01 || link.drawn < 1) continue
    const pending = link.kind === 'pending'
    const noteLevel = link.a.node.kind === 'note' || link.b.node.kind === 'note'
    const [wx, wy] = pointAt(link.points, 0.5)
    const x = wx * view.k + view.x
    const y = wy * view.k + view.y
    // 확인 전은 결론 없이 수만 보인다. 좁은 화면에서는 짧게 쓴다
    // 노트 사이 선은 짧아서 "확인 N"으로 줄인다
    const text = pending
      ? `${layout.compact || noteLevel ? '확인' : '확인할 연결'} ${link.count}`
      : String(link.count)
    ctx.font = `${pending ? 500 : 600} ${pending ? pill * 0.94 : pill}px ${palette.font}`
    const m = ctx.measureText(text)
    const h = pill + 6
    const w = Math.max(h, m.width + (pending ? 14 : 9))
    ctx.globalAlpha = alpha
    roundRect(ctx, x - w / 2, y - h / 2, w, h, h / 2)
    ctx.fillStyle = rgba(palette.raised, dark ? 0.94 : 0.97)
    ctx.fill()
    ctx.strokeStyle = rgba(palette.ink, pending ? (dark ? 0.62 : 0.5) : dark ? 0.34 : 0.26)
    ctx.lineWidth = 1
    // 확인 전 수는 점선 테두리로 답한 연결의 수와 구분한다
    if (pending) ctx.setLineDash([3, 2.5])
    ctx.stroke()
    ctx.setLineDash([])
    ctx.fillStyle = rgba(palette.ink, pending ? 0.86 : 1)
    ctx.fillText(text, x, y + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2)
  }

  // 주제 이름과 노트 제목. 노트 제목은 작게 쓰고, 보기를 줄였을 때 묶음끼리 겹치지 않게 배율을 따라 줄어든다
  const size = (layout.compact ? 12 : 13) * grow
  const noteSize = (layout.compact ? 11 : 12) * Math.min(grow, Math.max(0.62, view.k))
  const subSize = (layout.compact ? 11 : 12) * grow
  ctx.lineJoin = 'round'
  ctx.lineWidth = 3.5
  for (const n of scene.nodes) {
    if (n.appear <= 0) continue
    const fadeIn = easeOutCubic(clamp01(n.appear * 1.4 - 0.25)) * (1 - 0.4 * n.fade)
    if (fadeIn <= 0.01) continue
    const note = n.node.kind === 'note'
    // 옮겨 가는 동안 노트 제목끼리 겹치지 않게, 나오는 노트는 끝 무렵에 제목을 보이고 들어가는 노트는 먼저 감춘다
    const settle = note
      ? n.leaving
        ? 1 - smooth(0, 0.2, scene.morph)
        : smooth(0.7, 1, scene.morph)
      : 1
    if (settle <= 0.01) continue
    const shown = fadeIn * settle
    const muted = !n.node.connected
    const dim = n.emph < 0 ? 1 + n.emph * 0.58 : 1
    const base = muted
      ? 0.56
      : note
        ? 0.84 + Math.max(0, n.emph) * 0.16
        : 0.9 + Math.max(0, n.emph) * 0.1
    const reach = n.r * appearScale(n.appear) * view.k + LABEL_GAP + n.selected * 3
    const x = n.x * view.k + view.x + n.label.dx * reach
    let y = n.y * view.k + view.y + n.label.dy * reach + n.label.oy * view.k
    ctx.font = note ? `400 ${noteSize}px ${palette.font}` : `500 ${size}px ${palette.font}`
    ctx.textAlign = n.label.align
    ctx.textBaseline = n.label.baseline
    // 펼친 주제: 이름 아래에 "노트 n개가 이어짐". 둘이 한 덩어리로 노드 바깥쪽에 놓이도록 이름을 민다
    const open = n.center ? easeInOutCubic(clamp01(n.open)) : 0
    const subLine = subSize * 1.3
    if (open > 0) {
      if (n.label.baseline === 'bottom') y -= subLine * open
      else if (n.label.baseline === 'middle') y -= (subLine / 2) * open
    }
    // 선이나 빛 위에 놓여도 읽히게 바탕색으로 글자 둘레를 받친다
    ctx.globalAlpha = shown * dim * 0.86
    ctx.strokeStyle = rgba(palette.canvas)
    ctx.strokeText(n.label.text, x, y)
    ctx.globalAlpha = shown * dim * base
    ctx.fillStyle = rgba(palette.ink)
    ctx.fillText(n.label.text, x, y)
    if (open > 0.01 && n.center) {
      const sy =
        n.label.baseline === 'bottom'
          ? y + subLine
          : n.label.baseline === 'top'
            ? y + size * 1.3
            : y + subLine
      ctx.font = `400 ${subSize}px ${palette.font}`
      ctx.globalAlpha = shown * dim * open * 0.86
      ctx.strokeText(n.center.sub, x, sy)
      ctx.globalAlpha = shown * dim * open * 0.68
      ctx.fillText(n.center.sub, x, sy)
    }
  }

  if (layout.isolatedLabel) {
    let shown = 0
    for (const n of scene.nodes) if (!n.node.connected) shown = Math.max(shown, n.appear)
    if (shown > 0.3) {
      ctx.font = `400 ${12 * grow}px ${palette.font}`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      const x = layout.isolatedLabel.x * view.k + view.x
      const y = layout.isolatedLabel.y * view.k + view.y
      ctx.globalAlpha = clamp01((shown - 0.3) / 0.7) * 0.86
      ctx.strokeStyle = rgba(palette.canvas)
      ctx.strokeText(scene.isolatedText, x, y)
      ctx.globalAlpha = clamp01((shown - 0.3) / 0.7) * 0.56
      ctx.fillStyle = rgba(palette.ink)
      ctx.fillText(scene.isolatedText, x, y)
    }
  }
  ctx.globalAlpha = 1
}

export function drawScene(scene: Scene) {
  const { ctx, dpr, view } = scene
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, scene.width, scene.height)
  ctx.imageSmoothingQuality = 'high'

  ctx.setTransform(dpr * view.k, 0, 0, dpr * view.k, dpr * view.x, dpr * view.y)
  const passes = linkPasses(scene)
  drawLinks(scene, passes)
  drawSparks(scene, passes)
  drawNodes(scene)

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  drawLabels(scene)
}
