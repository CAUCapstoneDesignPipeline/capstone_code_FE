import {
  forceCollide,
  forceSimulation,
  forceX,
  forceY,
  type Simulation,
  type SimulationNodeDatum,
} from 'd3-force'
import { select, type Selection } from 'd3-selection'
import { zoom, zoomIdentity, type D3ZoomEvent, type ZoomBehavior } from 'd3-zoom'
import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
} from 'react'
import { useTheme, type Theme } from '../../lib/theme'
import { BridgeBackdrop, type BridgeBackdropHandle } from './BridgeBackdrop'
import styles from './BridgeCanvas.module.css'
import {
  CURVE_SEGMENTS,
  drawScene,
  easeInOutCubic,
  easeOutCubic,
  type SceneLink,
  type SceneNode,
} from './bridgeDraw'
import {
  bridgeLayout,
  curvePoint,
  hitTest,
  linkCurve,
  nodeRadius,
  strandPull,
  strandWidth,
  type BridgeHit,
  type BridgeLayout,
  type HitLink,
  type HitNode,
  type Point,
} from './bridgeGeometry'
import { useReducedMotion } from './bridgeMotion'
import type { BridgeFieldHandle } from './BridgeField'
import {
  linkStrands,
  linkSummaryText,
  type BridgeLink,
  type BridgeModel,
  type BridgeNode,
  type BridgeSelection,
  type Strand,
} from './bridges'
import {
  blendStops,
  bridgePalette,
  dotSprite,
  nodeSprite,
  sparkSprite,
  strokeRgb,
  type BridgePalette,
} from './bridgeSprites'
import { starfieldSupported } from './starfieldSupport'

// three.js가 들어 있어 다크 모드에서 별 무리를 켤 때만 따로 불러온다 (라이트 모드·v1·랜딩 묶음에 넣지 않는다)
const BridgeField = lazy(() => import('./BridgeField'))

export interface BridgeCanvasHandle {
  /** 화면 가운데를 기준으로 확대(>1)·축소(<1) */
  zoomBy: (factor: number) => void
  /** 확대·이동을 처음 상태로 되돌린다 */
  resetView: () => void
}

export interface BridgeCanvasProps {
  /** 그릴 노드와 선. "이해 안 됨만 보기"가 켜져 있으면 부른 쪽이 confusedOnlyModel로 거른 것을 준다 */
  model: BridgeModel
  /** 고른 주제나 선. 호버가 끝나도 밝게 남는다. null이 아니면 떠다니는 폭과 빛 점을 줄여 화면을 조용하게 한다 */
  selection: BridgeSelection
  /** 노드·선을 누르면 그 선택, 빈 곳을 누르면 null */
  onSelect: (selection: BridgeSelection) => void
  /**
   * 이 사용자가 지난번에 v2를 본 시각 (RFC 3339). lastAnsweredAt이 이보다 뒤인 선은 들어올 때의 애니메이션 끝에 한 번 반짝인다.
   * 처음 보는 것이면 null (반짝이지 않는다)
   */
  seenAt: string | null
  /** false면 휠로 확대하지 않고 페이지 스크롤에 넘긴다 (랜딩처럼 페이지 안에 놓인 작은 그래프). 기본 true */
  wheelZoom?: boolean
  /**
   * 다크 모드의 배경을 3D 별 무리로 그린다 (기능 플래그 graph_v2_starfield). 라이트 모드, 움직임 줄이기,
   * WebGL2가 없거나 실패한 경우에는 2D 배경을 그린다. 기본 false
   */
  starfield?: boolean
  /**
   * 라이트 모드의 배경을 모래알로 그린다 (기능 플래그 graph_v2_sand).
   * 움직임 줄이기에서는 멈춘 그림 한 장을 그리고, WebGL2가 없거나 실패한 경우에는 2D 모래 배경을 그린다. 기본 false
   */
  sand?: boolean
  /** 별 배치의 씨앗 (사용자 id). 같은 씨앗이면 열 때마다 같은 하늘이다 */
  seed?: string
  className?: string
  ref?: Ref<BridgeCanvasHandle>
}

/** 화면 배율 상한. 이보다 촘촘한 화면에서는 그리는 양만 늘고 눈에 띄게 또렷해지지 않는다 */
const MAX_DPR = 2
const ZOOM_EXTENT: [number, number] = [0.5, 4]
/** 선의 숫자가 호버 없이도 보이기 시작하는 확대 배율 */
const LABEL_ZOOM = 1.3
/** 호버·선택의 밝기가 바뀌는 시간 (ms). 설계서 4.6: 150~200ms */
const EMPH_MS = 170
/** 들어올 때의 애니메이션 길이 (ms): 노드가 먼저, 이어서 선이 답한 순서대로 */
const ENTER_MS = 1500
const NODE_ENTER_MS = 420
const LINKS_START_MS = 340
const FLASH_MS = 1100
/** 빛 점이 선을 따라 가는 속도 (px/s) */
const DOT_SPEED = 26
/** 떠다니는 폭 (px) */
const FLOAT_AMP = 3.2
/** 빛 점만 흐를 때의 프레임 간격 (ms). 초당 30프레임 */
const AMBIENT_FRAME_MS = 1000 / 30
/** 스프링 한 걸음의 길이 (ms). 화면 주사율과 관계없이 같은 빠르기로 움직인다 */
const SIM_STEP_MS = 1000 / 60
/** 마지막 입력 뒤에도 이만큼은 초당 60프레임으로 그린다 (ms). 포인터가 움직이는 동안 반응이 끊기지 않는다 */
const INPUT_LINGER_MS = 600
const ISOLATED_TEXT = '아직 연결 없음'

type LoopMode = 'active' | 'ambient' | 'stopped'

/** d3-zoom의 확대·이동 */
interface View {
  x: number
  y: number
  k: number
}

interface EngineHooks {
  select: (selection: BridgeSelection) => void
  view: (x: number, y: number, k: number) => void
  /** 한 프레임을 그렸다. 별 무리 배경이 주제 원의 자리와 밝기를 따라간다 */
  scene: (
    nodes: readonly EngineNode[],
    links: readonly EngineLink[],
    view: View,
    quiet: number,
  ) => void
}

interface Body extends SimulationNodeDatum {
  x: number
  y: number
  /** 제자리(앵커) */
  ax: number
  ay: number
  r: number
}

interface EngineNode extends SceneNode {
  body: Body
  /** 나타나기 시작하는 시각 (엔진 시계, ms) */
  enterAt: number
  /** 떠다니는 정도 0 … 1 */
  float: number
  seed: number
}

interface EngineLink extends SceneLink {
  /** 가닥의 key: 주제 쌍 id + 종류. 같은 쌍의 가닥은 link.id가 같다 */
  key: string
  enterAt: number
  enterMs: number
  /** 반짝이기 시작하는 시각. 반짝이지 않으면 null */
  flashAt: number | null
  /** 모델에서 빠져 사라지는 중 */
  leaving: boolean
  /** 끝까지 그려져 target 노드에 빛을 번지게 했는지 */
  landed: boolean
}

interface Press {
  pointerId: number
  touch: boolean
  x: number
  y: number
  hit: BridgeHit
  moved: boolean
  node: EngineNode | null
  /** 누른 자리와 노드 중심의 차이 (끌 때 노드가 튀지 않게) */
  offset: Point
  dragging: boolean
}

function hash(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return (h >>> 0) / 4294967296
}

class BridgeEngine {
  private readonly ctx: CanvasRenderingContext2D
  private readonly sim: Simulation<Body, undefined>
  private readonly zoomer: ZoomBehavior<HTMLCanvasElement, unknown>
  private readonly target: Selection<HTMLCanvasElement, unknown, null, undefined>
  private readonly observer: ResizeObserver
  private readonly cleanups: (() => void)[] = []

  private width = 0
  private height = 0
  private dpr = 1
  private palette: BridgePalette
  private theme: Theme
  private motion = true
  private layout: BridgeLayout | null = null
  private view: View = { x: 0, y: 0, k: 1 }
  private viewTween: { from: View; to: View; at: number; ms: number } | null = null

  private nodes: EngineNode[] = []
  private links: EngineLink[] = []
  private selection: BridgeSelection = null
  private hover: BridgeHit = null
  private press: Press | null = null
  private panning = false
  private pointer: Point | null = null
  private tipId: string | null = null
  private tipSize = { width: 0, height: 0 }

  /** 엔진 시계 (ms). 그린 프레임의 시간만 더해 탭이 가려진 동안에는 흐르지 않는다 */
  private clock = 0
  private travel = 0
  private quiet = 0
  private entered = false
  private enterEnd = 0
  private hot = false
  /** 이 시각(엔진 시계)까지는 입력이 이어지는 중으로 본다 */
  private inputUntil = 0
  private simDebt = 0
  private calm = 0

  private raf = 0
  private mode: LoopMode = 'stopped'
  private lastDraw = 0
  private destroyed = false
  private stats = { since: 0, frames: 0, cost: 0 }

  private readonly root: HTMLDivElement
  private readonly canvas: HTMLCanvasElement
  private readonly tip: HTMLDivElement
  private readonly hooks: EngineHooks
  private readonly seenAt: string | null

  constructor(
    root: HTMLDivElement,
    canvas: HTMLCanvasElement,
    tip: HTMLDivElement,
    hooks: EngineHooks,
    seenAt: string | null,
    theme: Theme,
  ) {
    this.root = root
    this.canvas = canvas
    this.tip = tip
    this.hooks = hooks
    this.seenAt = seenAt
    this.ctx = canvas.getContext('2d')!
    this.theme = theme
    this.palette = bridgePalette(theme)

    // 앵커로 당기는 스프링과 겹침 방지만 쓴다. 노드끼리 밀고 당기는 자유 배치는 하지 않는다 (열 때마다 같은 자리)
    this.sim = forceSimulation<Body>([])
      .alphaDecay(0)
      .velocityDecay(0.32)
      .force('x', forceX<Body>((d) => d.ax).strength(0.11))
      .force('y', forceY<Body>((d) => d.ay).strength(0.11))
      .force('collide', forceCollide<Body>((d) => d.r + 3).strength(0.8))
      .stop()

    this.target = select(canvas)
    this.zoomer = zoom<HTMLCanvasElement, unknown>()
      .scaleExtent(ZOOM_EXTENT)
      .clickDistance(4)
      .filter((event: Event) => this.allowZoom(event))
      .on('start', (event: D3ZoomEvent<HTMLCanvasElement, unknown>) => {
        const type = event.sourceEvent?.type
        if (type === 'mousedown' || type === 'touchstart') {
          this.panning = true
          this.setCursor()
        }
      })
      .on('zoom', (event: D3ZoomEvent<HTMLCanvasElement, unknown>) => {
        const { x, y, k } = event.transform
        this.view = { x, y, k }
        if (event.sourceEvent) this.viewTween = null
        this.hooks.view(x, y, k)
        this.touched()
      })
      .on('end', () => {
        this.panning = false
        this.setCursor()
        this.rehover()
      })
    this.target.call(this.zoomer).on('dblclick.zoom', null)

    this.listen(canvas, 'pointerdown', this.onPointerDown)
    this.listen(canvas, 'pointermove', this.onPointerMove)
    this.listen(canvas, 'pointerleave', this.onPointerLeave)
    this.listen(window, 'pointerup', this.onPointerUp)
    this.listen(window, 'pointercancel', this.onPointerCancel)
    this.listen(document, 'visibilitychange', this.onVisibility)

    this.observer = new ResizeObserver(() => this.resize())
    this.observer.observe(root)
    this.resize()

    // 화면 배율만 바뀌면(다른 모니터로 옮김, 브라우저 확대) ResizeObserver가 알리지 않는다
    this.watchDpr()

    // 글꼴이 늦게 오면 글자 폭이 달라진다. 다 오면 이름을 다시 재고 그린다
    const fonts = document.fonts
    if (fonts) {
      const onFonts = () => {
        this.placeLabels()
        this.wake()
      }
      fonts.addEventListener('loadingdone', onFonts)
      this.cleanups.push(() => fonts.removeEventListener('loadingdone', onFonts))
    }
  }

  private watchDpr() {
    if (typeof window.matchMedia !== 'function') return
    const query = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
    const onChange = () => {
      query.removeEventListener('change', onChange)
      if (this.destroyed) return
      this.resize()
      this.watchDpr()
    }
    query.addEventListener('change', onChange)
    this.cleanups.push(() => query.removeEventListener('change', onChange))
  }

  private listen<T extends Event>(target: EventTarget, type: string, handler: (event: T) => void) {
    const bound = handler as EventListener
    target.addEventListener(type, bound)
    this.cleanups.push(() => target.removeEventListener(type, bound))
  }

  destroy() {
    this.destroyed = true
    if (this.raf) cancelAnimationFrame(this.raf)
    this.observer.disconnect()
    this.target.on('.zoom', null)
    this.sim.stop()
    for (const off of this.cleanups) off()
  }

  // ── 바깥에서 오는 값 ──────────────────────────────────────────────

  setModel(model: BridgeModel) {
    // 들어올 때의 애니메이션 전이면 planEntrance가 시각을 정한다. 그 뒤에 생긴 것은 지금부터 나타난다
    const start = !this.entered
      ? Number.POSITIVE_INFINITY
      : this.motion
        ? this.clock
        : Number.NEGATIVE_INFINITY
    const oldNodes = new Map(this.nodes.map((n) => [n.node.id, n]))
    this.nodes = model.nodes.map((node) => {
      const kept = oldNodes.get(node.id)
      if (kept) {
        kept.node = node
        this.paintNode(kept)
        return kept
      }
      return this.makeNode(node, start)
    })
    const byId = new Map(this.nodes.map((n) => [n.node.id, n]))

    const oldLinks = new Map(this.links.map((l) => [l.key, l]))
    const next: EngineLink[] = []
    const compact = this.layout?.compact ?? false
    for (const link of model.links) {
      const a = byId.get(link.sourceId)
      const b = byId.get(link.targetId)
      if (!a || !b) continue
      const strands = linkStrands(link)
      strands.forEach((strand, lane) => {
        const key = `${link.id}#${strand.kind}`
        const pull = strandPull(lane, strands.length)
        const kept = oldLinks.get(key)
        if (kept) {
          oldLinks.delete(key)
          kept.link = link
          kept.a = a
          kept.b = b
          kept.count = strand.count
          kept.lane = lane
          kept.pull = pull
          kept.width = strandWidth(strand.kind, strand.count, compact)
          kept.colors = blendStops(a.stroke, b.stroke)
          if (kept.leaving) {
            kept.leaving = false
            kept.flashAt = null
          }
          next.push(kept)
        } else {
          next.push(this.makeLink(link, strand, lane, pull, a, b, start + 100, 520))
        }
      })
    }
    // 빠진 선은 잠깐 남아 사라진다
    for (const gone of oldLinks.values()) {
      if (byId.get(gone.a.node.id) !== gone.a || byId.get(gone.b.node.id) !== gone.b) continue
      gone.leaving = true
      next.push(gone)
    }
    this.links = next
    this.relayout()
    this.loadFonts()
    this.rehover()
    this.wake()
  }

  setSelection(selection: BridgeSelection) {
    this.selection = selection
    this.wake()
  }

  /** 배경이 새로 붙었다. 지금 상태를 한 번 더 그려 넘긴다 */
  refresh() {
    this.wake()
  }

  setTheme(theme: Theme) {
    if (theme === this.theme) return
    this.theme = theme
    this.palette = bridgePalette(theme)
    for (const n of this.nodes) this.paintNode(n)
    for (const l of this.links) l.colors = blendStops(l.a.stroke, l.b.stroke)
    this.wake()
  }

  setReducedMotion(reduced: boolean) {
    this.motion = !reduced
    if (reduced && this.entered) this.finishEntrance()
    this.wake()
  }

  zoomBy(factor: number) {
    const { x, y, k } = this.viewTween?.to ?? this.view
    const next = Math.max(ZOOM_EXTENT[0], Math.min(ZOOM_EXTENT[1], k * factor))
    const cx = this.width / 2
    const cy = this.height / 2
    this.moveView({
      x: cx - (cx - x) * (next / k),
      y: cy - (cy - y) * (next / k),
      k: next,
    })
  }

  resetView() {
    this.moveView({ x: 0, y: 0, k: 1 })
  }

  private moveView(to: View) {
    if (!this.motion) {
      this.viewTween = null
      this.applyView(to)
      return
    }
    this.viewTween = { from: { ...this.view }, to, at: this.clock, ms: 260 }
    this.wake()
  }

  private applyView(view: View) {
    this.zoomer.transform(this.target, zoomIdentity.translate(view.x, view.y).scale(view.k))
  }

  // ── 노드와 선 만들기 ──────────────────────────────────────────────

  private makeNode(node: BridgeNode, enterAt: number): EngineNode {
    const made: EngineNode = {
      node,
      x: 0,
      y: 0,
      r: 0,
      sprite: nodeSprite(node.colorKey, this.theme, !node.connected),
      dot: dotSprite(node.colorKey, this.theme),
      spark: sparkSprite(node.colorKey, this.theme),
      stroke: strokeRgb(node.colorKey, this.theme),
      appear: 0,
      emph: 0,
      hover: 0,
      selected: 0,
      pulse: 0,
      label: { text: node.name, dx: 0, dy: 1, align: 'center', baseline: 'top' },
      body: { x: Number.NaN, y: Number.NaN, ax: 0, ay: 0, r: 0 },
      enterAt,
      float: 0,
      seed: hash(node.id),
    }
    return made
  }

  private paintNode(n: EngineNode) {
    n.sprite = nodeSprite(n.node.colorKey, this.theme, !n.node.connected)
    n.dot = dotSprite(n.node.colorKey, this.theme)
    n.spark = sparkSprite(n.node.colorKey, this.theme)
    n.stroke = strokeRgb(n.node.colorKey, this.theme)
  }

  private makeLink(
    link: BridgeLink,
    strand: Strand,
    lane: number,
    pull: number,
    a: EngineNode,
    b: EngineNode,
    enterAt: number,
    enterMs: number,
  ): EngineLink {
    return {
      link,
      key: `${link.id}#${strand.kind}`,
      kind: strand.kind,
      count: strand.count,
      lane,
      pull,
      a,
      b,
      colors: blendStops(a.stroke, b.stroke),
      points: new Float32Array((CURVE_SEGMENTS + 1) * 2),
      length: 1,
      width: strandWidth(strand.kind, strand.count, this.layout?.compact ?? false),
      drawn: 0,
      presence: 1,
      emph: 0,
      hover: 0,
      selected: 0,
      flash: -1,
      label: 0,
      dots: 0,
      phase: hash(`${link.id}#${strand.kind}`),
      enterAt,
      enterMs,
      flashAt: null,
      leaving: false,
      landed: false,
    }
  }

  /**
   * 들어올 때의 애니메이션을 짠다 (전체 약 1.5초). 노드가 먼저 나타나고 선이 답한 순서대로 그려진다.
   * 선이 하나면 느긋하게 긋고, 많으면 짧게 겹쳐 물결처럼 이어 긋는다. 끝난 뒤 새로 생긴 선이 한 번 반짝인다.
   */
  private planEntrance() {
    this.entered = true
    const t0 = this.clock
    if (!this.motion) {
      this.finishEntrance()
      return
    }
    const nodeGap = Math.min(55, 300 / Math.max(1, this.nodes.length))
    this.nodes.forEach((n, i) => {
      n.enterAt = t0 + i * nodeGap
    })
    const live = this.links.filter((l) => !l.leaving)
    const count = live.length
    const each = Math.max(360, 720 - count * 14)
    const window = ENTER_MS - LINKS_START_MS
    const gap = count > 1 ? (window - each) / (count - 1) : 0
    live.forEach((l, i) => {
      l.enterAt = t0 + LINKS_START_MS + i * gap
      l.enterMs = each
    })
    this.enterEnd = t0 + (count > 0 ? ENTER_MS : nodeGap * this.nodes.length + NODE_ENTER_MS)

    if (this.seenAt !== null) {
      const seen = Date.parse(this.seenAt)
      // 지난번 본 뒤에 답한 선이 한 번 반짝인다. 확인 전 가닥은 답한 것이 아니라 반짝이지 않는다
      const fresh = live.filter(
        (l) => l.kind !== 'pending' && Date.parse(l.link.lastAnsweredAt) > seen,
      )
      const stagger = Math.min(110, 500 / Math.max(1, fresh.length))
      fresh.forEach((l, i) => {
        l.flashAt = this.enterEnd + 180 + i * stagger
      })
    }
  }

  private finishEntrance() {
    this.entered = true
    this.enterEnd = this.clock
    for (const n of this.nodes) n.enterAt = Number.NEGATIVE_INFINITY
    for (const l of this.links) {
      l.enterAt = Number.NEGATIVE_INFINITY
      l.flashAt = null
      l.flash = -1
      l.landed = true
    }
  }

  // ── 크기와 배치 ──────────────────────────────────────────────────

  private resize() {
    const rect = this.root.getBoundingClientRect()
    const width = Math.round(rect.width)
    const height = Math.round(rect.height)
    const dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1)
    if (width === this.width && height === this.height && dpr === this.dpr) return
    this.width = width
    this.height = height
    this.dpr = dpr
    if (width === 0 || height === 0) return
    this.canvas.width = Math.round(width * dpr)
    this.canvas.height = Math.round(height * dpr)
    this.zoomer
      .extent([
        [0, 0],
        [width, height],
      ])
      .translateExtent([
        [-width * 0.6, -height * 0.6],
        [width * 1.6, height * 1.6],
      ])
    this.relayout()
    // 크기를 바꾸면 캔버스가 지워진다. 다음 프레임을 기다리지 않고 바로 그려 깜박이지 않게 한다
    this.wake()
    if (this.layout) this.render()
  }

  private relayout() {
    if (this.width === 0 || this.height === 0) return
    const layout = bridgeLayout(
      this.nodes.map((n) => n.node),
      { width: this.width, height: this.height },
    )
    this.layout = layout
    const most = this.nodes.reduce((max, n) => Math.max(max, n.node.noteCount), 0)
    let moved = false
    for (const n of this.nodes) {
      const anchor = layout.anchors.get(n.node.id) ?? layout.center
      n.r = nodeRadius(n.node.noteCount, most, layout.compact)
      n.body.r = n.r
      n.body.ax = anchor.x
      n.body.ay = anchor.y
      if (Number.isNaN(n.body.x)) {
        n.body.x = anchor.x
        n.body.y = anchor.y
        n.body.vx = 0
        n.body.vy = 0
      } else if (Math.abs(n.body.x - anchor.x) > 0.5 || Math.abs(n.body.y - anchor.y) > 0.5) {
        moved = true
      }
    }
    for (const l of this.links) l.width = strandWidth(l.kind, l.count, layout.compact)
    this.sim.nodes(this.nodes.map((n) => n.body))
    // 처음 그리기 전이거나 움직임을 줄였으면 새 자리로 바로 옮긴다. 그 밖에는 스프링이 데려간다
    if (moved && (!this.entered || !this.motion)) {
      for (const n of this.nodes) {
        n.body.x = n.body.ax
        n.body.y = n.body.ay
        n.body.vx = 0
        n.body.vy = 0
      }
    } else if (moved) {
      this.heat()
    }
    this.placeLabels()
  }

  /** 주제 이름의 자리(bridgeLayout이 정한 원의 바깥쪽)와 줄임. 배치가 비워 둔 폭을 넘는 이름은 줄인다 */
  private placeLabels() {
    const layout = this.layout
    if (!layout) return
    const { ctx } = this
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.font = `500 ${layout.compact ? 12 : 13}px ${this.palette.font}`
    const row = this.nodes.filter((n) => !n.node.connected && layout.isolatedLabel !== null)
    // 아래 줄에서 같은 줄의 이웃과 겹치지 않는 폭
    let rowStep = Number.POSITIVE_INFINITY
    for (const a of row) {
      for (const b of row) {
        if (a !== b && a.body.ay === b.body.ay) {
          rowStep = Math.min(rowStep, Math.abs(a.body.ax - b.body.ax) - 8)
        }
      }
    }
    for (const n of this.nodes) {
      const place = layout.labels.get(n.node.id)
      const limit = Math.min(layout.labelWidth, row.includes(n) ? Math.max(40, rowStep) : Infinity)
      n.label = {
        text: fitText(ctx, n.node.name, limit),
        dx: place?.dx ?? 0,
        dy: place?.dy ?? 1,
        align: place?.align ?? 'center',
        baseline: place?.baseline ?? 'top',
      }
    }
    ctx.restore()
  }

  private loadFonts() {
    const fonts = document.fonts
    if (!fonts?.load) return
    const text = this.nodes.map((n) => n.node.name).join('') + ISOLATED_TEXT + '0123456789+…'
    const family = this.palette.font
    for (const weight of [400, 500, 600]) {
      fonts.load(`${weight} 13px ${family}`, text).then(
        () => {
          if (this.destroyed) return
          this.placeLabels()
          this.wake()
        },
        () => {},
      )
    }
  }

  // ── 프레임 루프 ──────────────────────────────────────────────────

  /** 다시 그릴 일이 생겼다. 멈춰 있으면 루프를 깨우고, 낮은 프레임으로 돌고 있으면 바로 올린다 */
  private wake() {
    if (this.destroyed) return
    this.mode = 'active'
    if (this.raf || document.hidden) return
    this.lastDraw = performance.now() - SIM_STEP_MS
    this.raf = requestAnimationFrame(this.frame)
  }

  /** 입력이 있었다. 한동안 초당 60프레임으로 그린다 */
  private touched() {
    this.inputUntil = this.clock + INPUT_LINGER_MS
    this.wake()
  }

  private heat() {
    this.hot = true
    this.calm = 0
  }

  private readonly frame = (now: number) => {
    this.raf = 0
    if (this.destroyed || document.hidden) return
    if (this.width === 0 || this.height === 0 || !this.layout) return
    // 빛 점만 흐를 때는 초당 30프레임으로 건너뛴다
    if (this.mode === 'ambient' && now - this.lastDraw < AMBIENT_FRAME_MS - 3) {
      this.raf = requestAnimationFrame(this.frame)
      return
    }
    const dt = Math.max(0, Math.min(100, now - this.lastDraw))
    this.lastDraw = now
    this.clock += dt
    if (!this.entered) this.planEntrance()

    const started = performance.now()
    const busy = this.update(dt)
    this.render()
    this.note(now, performance.now() - started)

    this.mode = busy ? 'active' : this.hasAmbient() ? 'ambient' : 'stopped'
    if (this.mode !== 'stopped') this.raf = requestAnimationFrame(this.frame)
    else this.flushStats(now)
  }

  /** 가만히 두어도 계속 움직이는 것이 있는지 (떠다님, 빛 점, 깜박임) */
  private hasAmbient(): boolean {
    return this.motion && this.nodes.some((n) => n.node.connected)
  }

  /** 개발용 데모와 확인을 위한 수치. data-loop: 루프 상태, data-fps: 그린 프레임 수/초, data-draw-ms: 프레임당 든 시간 */
  private note(now: number, cost: number) {
    const s = this.stats
    if (s.since === 0) s.since = now
    s.frames += 1
    s.cost += cost
    if (now - s.since >= 500) this.flushStats(now)
  }

  private flushStats(now: number) {
    const s = this.stats
    const span = now - s.since
    const data = this.root.dataset
    data.loop = this.mode
    if (s.frames > 0 && span > 0) {
      data.fps = this.mode === 'stopped' ? '0' : ((s.frames * 1000) / span).toFixed(1)
      data.drawMs = (s.cost / s.frames).toFixed(2)
    }
    s.since = this.mode === 'stopped' ? 0 : now
    s.frames = 0
    s.cost = 0
  }

  /** 상태를 dt만큼 나아가게 한다. 아직 바뀌는 중인 것이 있으면 true (초당 60프레임으로 계속 그린다) */
  private update(dt: number): boolean {
    const layout = this.layout!
    let busy = false
    const toward = (value: number, target: number, ms: number) => {
      if (value === target) return value
      busy = true
      const step = this.motion ? dt / ms : 1
      return value < target ? Math.min(target, value + step) : Math.max(target, value - step)
    }

    if (this.viewTween) {
      const tween = this.viewTween
      const t = Math.min(1, (this.clock - tween.at) / tween.ms)
      const e = easeOutCubic(t)
      const k = tween.from.k * (tween.to.k / tween.from.k) ** e
      this.applyView({
        x: tween.from.x + (tween.to.x - tween.from.x) * e,
        y: tween.from.y + (tween.to.y - tween.from.y) * e,
        k,
      })
      if (t >= 1) this.viewTween = null
      busy = true
    }

    // 스프링: 끌던 노드를 놓거나 크기가 바뀌면 앵커로 돌아간다
    if (this.hot) {
      busy = true
      this.simDebt = Math.min(SIM_STEP_MS * 4, this.simDebt + dt)
      while (this.simDebt >= SIM_STEP_MS) {
        this.sim.tick()
        this.simDebt -= SIM_STEP_MS
      }
      let speed = 0
      for (const n of this.nodes) {
        speed = Math.max(speed, Math.abs(n.body.vx ?? 0), Math.abs(n.body.vy ?? 0))
      }
      this.calm = speed < 0.012 && !this.press?.dragging ? this.calm + dt : 0
      if (this.calm > 160) {
        this.hot = false
        for (const n of this.nodes) {
          n.body.vx = 0
          n.body.vy = 0
        }
      }
    }

    this.quiet = toward(this.quiet, this.selection ? 1 : 0, 420)

    // 밝힐 것: 호버한 것과 고른 것, 그리고 거기에 닿은 선과 상대 주제
    const litNodes = new Set<string>()
    const litLinks = new Set<string>()
    const focus = (target: BridgeHit | BridgeSelection) => {
      if (!target) return
      if (target.kind === 'link') {
        const link = this.links.find((l) => l.link.id === target.id && !l.leaving)
        if (!link) return
        litLinks.add(link.link.id)
        litNodes.add(link.a.node.id)
        litNodes.add(link.b.node.id)
        return
      }
      if (!this.nodes.some((n) => n.node.id === target.id)) return
      litNodes.add(target.id)
      for (const l of this.links) {
        if (l.leaving) continue
        if (l.a.node.id !== target.id && l.b.node.id !== target.id) continue
        litLinks.add(l.link.id)
        litNodes.add(l.a.node.id)
        litNodes.add(l.b.node.id)
      }
    }
    focus(this.hover)
    focus(this.selection)
    const focused = litNodes.size > 0
    const hoverId = this.hover?.id ?? null
    const hoverKind = this.hover?.kind ?? null
    const selectedId = this.selection?.id ?? null
    const selectedKind = this.selection?.kind ?? null

    const seconds = this.clock / 1000
    const amp = FLOAT_AMP * (1 - 0.72 * this.quiet)
    for (const n of this.nodes) {
      const id = n.node.id
      n.appear = toward(n.appear, this.clock >= n.enterAt ? 1 : 0, NODE_ENTER_MS)
      n.emph = toward(n.emph, focused ? (litNodes.has(id) ? 1 : -1) : 0, EMPH_MS)
      n.hover = toward(n.hover, hoverKind === 'node' && hoverId === id ? 1 : 0, EMPH_MS)
      n.selected = toward(
        n.selected,
        selectedKind === 'topic' && selectedId === id ? 1 : 0,
        EMPH_MS,
      )
      n.pulse = toward(n.pulse, 0, 620)
      const dragged = this.press?.dragging && this.press.node === n
      // 연결 없는 주제는 떠다니지 않는다
      n.float = toward(n.float, this.motion && n.node.connected && !dragged ? 1 : 0, 500)
      const a = n.seed * Math.PI * 2
      const fx = Math.sin(seconds * 0.52 + a) + 0.35 * Math.sin(seconds * 0.23 + a * 3.1)
      const fy = Math.cos(seconds * 0.41 + a * 1.7) + 0.35 * Math.sin(seconds * 0.31 + a * 2.3)
      n.x = n.body.x + fx * amp * n.float
      n.y = n.body.y + fy * amp * n.float
    }

    let leftover = false
    for (const l of this.links) {
      const id = l.link.id
      if (l.leaving) {
        l.presence = toward(l.presence, 0, 240)
        if (l.presence <= 0) leftover = true
      } else {
        l.presence = toward(l.presence, 1, 240)
      }
      const t = (this.clock - l.enterAt) / l.enterMs
      if (t < 1) busy = true
      l.drawn = t >= 1 ? 1 : t <= 0 ? 0 : easeInOutCubic(t)
      if (l.drawn >= 1 && !l.landed) {
        l.landed = true
        // 선이 닿는 순간 닿은 주제에 빛이 한 번 번진다
        l.b.pulse = Math.max(l.b.pulse, 0.85)
        busy = true
      }
      if (l.flashAt !== null) {
        const f = (this.clock - l.flashAt) / FLASH_MS
        if (f >= 1) {
          l.flashAt = null
          l.flash = -1
        } else {
          l.flash = f < 0 ? -1 : f
          if (f >= 0 && f < 0.08) {
            l.a.pulse = Math.max(l.a.pulse, 0.6)
            l.b.pulse = Math.max(l.b.pulse, 0.6)
          }
        }
        busy = true
      }
      const lit = litLinks.has(id)
      const hovered = hoverKind === 'link' && hoverId === id
      const picked = selectedKind === 'link' && selectedId === id
      l.emph = toward(l.emph, focused ? (lit ? 1 : -1) : 0, EMPH_MS)
      l.hover = toward(l.hover, hovered ? 1 : 0, EMPH_MS)
      l.selected = toward(l.selected, picked ? 1 : 0, EMPH_MS)
      // 선의 숫자는 호버하거나 고르거나 확대했을 때 보인다. 확인 전 가닥의 수는 늘 보인다 (확인할 연결로 들어가는 입구)
      const labelled = lit || this.view.k >= LABEL_ZOOM || l.kind === 'pending'
      l.label = toward(l.label, labelled && l.drawn >= 1 && !l.leaving ? 1 : 0, EMPH_MS)
      l.dots = toward(l.dots, l.drawn >= 1 && !l.leaving && this.motion ? 1 : 0, 900)

      const curve = linkCurve(l.a, l.b, layout.center, l.pull)
      let length = 0
      let px = 0
      let py = 0
      for (let i = 0; i <= CURVE_SEGMENTS; i++) {
        const p = curvePoint(curve, i / CURVE_SEGMENTS)
        l.points[i * 2] = p.x
        l.points[i * 2 + 1] = p.y
        if (i > 0) length += Math.hypot(p.x - px, p.y - py)
        px = p.x
        py = p.y
      }
      l.length = length
    }
    if (leftover) this.links = this.links.filter((l) => !(l.leaving && l.presence <= 0))

    if (this.clock < this.enterEnd || this.clock < this.inputUntil) busy = true
    if (this.press?.dragging) busy = true
    this.travel += (dt / 1000) * DOT_SPEED * (1 - 0.45 * this.quiet)
    return busy
  }

  private render() {
    if (!this.layout) return
    drawScene({
      ctx: this.ctx,
      width: this.width,
      height: this.height,
      dpr: this.dpr,
      view: this.view,
      palette: this.palette,
      layout: this.layout,
      nodes: this.nodes,
      links: this.links,
      time: this.clock / 1000,
      travel: this.travel,
      quiet: this.quiet,
      motion: this.motion,
      isolatedText: ISOLATED_TEXT,
    })
    // 배경(별 무리·모래알)은 쌍마다 한 흐름이다. 답한 연결의 첫 가닥만 넘긴다 (확인 전 연결은 배경에 흐르지 않는다)
    this.hooks.scene(
      this.nodes,
      this.links.filter((l) => l.lane === 0 && l.kind !== 'pending'),
      this.view,
      this.quiet,
    )
  }

  // ── 입력 ────────────────────────────────────────────────────────

  private local(event: { clientX: number; clientY: number }): Point {
    const rect = this.canvas.getBoundingClientRect()
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }

  private world(p: Point): Point {
    return { x: (p.x - this.view.x) / this.view.k, y: (p.y - this.view.y) / this.view.k }
  }

  /** 화면 좌표 p 아래의 노드나 선. 손가락은 마우스보다 넉넉하게 잡는다 */
  private hitAt(p: Point, touch: boolean): BridgeHit {
    const layout = this.layout
    if (!layout) return null
    const nodes: HitNode[] = []
    for (const n of this.nodes) {
      if (n.appear < 0.5) continue
      nodes.push({ id: n.node.id, center: { x: n.x, y: n.y }, radius: n.r })
    }
    const links: HitLink[] = []
    for (const l of this.links) {
      if (l.leaving || l.drawn < 1) continue
      // 가는 가닥(알고 있던 내용·확인 전)도 누르기 쉽게 판정 폭을 조금 넓힌다
      links.push({
        id: l.link.id,
        curve: linkCurve(l.a, l.b, layout.center, l.pull),
        width: Math.max(l.width, 4),
      })
    }
    return hitTest(this.world(p), nodes, links, (touch ? 14 : 5) / this.view.k)
  }

  /** d3-zoom이 이 입력으로 확대·이동을 시작해도 되는지. 노드 위에서 누르면 노드 끌기라 막는다 */
  /** 휠 확대를 받는지 (BridgeCanvasProps.wheelZoom) */
  wheelZoom = true

  private allowZoom(event: Event): boolean {
    if (event.type === 'wheel') return this.wheelZoom
    if (event.type === 'dblclick') return false
    if (this.press?.node) return false
    if (event instanceof MouseEvent) return event.button === 0
    return true
  }

  private setCursor() {
    const cursor =
      this.press?.dragging || this.panning ? 'grabbing' : this.hover ? 'pointer' : 'grab'
    if (this.canvas.dataset.cursor !== cursor) this.canvas.dataset.cursor = cursor
  }

  private setHover(hit: BridgeHit) {
    if (hit?.kind === this.hover?.kind && hit?.id === this.hover?.id) return
    this.hover = hit
    this.setCursor()
    this.showTip()
    this.wake()
  }

  /** 포인터는 그대로인데 그림이 바뀌었을 때 (확대, 모델 교체) 호버를 다시 잰다 */
  private rehover() {
    if (!this.pointer || this.press || this.panning) return
    this.setHover(this.hitAt(this.pointer, false))
  }

  private readonly onPointerDown = (event: PointerEvent) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    if (this.press) {
      // 두 번째 손가락: 핀치다. 누르기로 치지 않는다
      this.press.moved = true
      return
    }
    const p = this.local(event)
    const touch = event.pointerType === 'touch'
    const hit = this.hitAt(p, touch)
    const node =
      hit?.kind === 'node' ? (this.nodes.find((n) => n.node.id === hit.id) ?? null) : null
    const at = this.world(p)
    this.press = {
      pointerId: event.pointerId,
      touch,
      x: p.x,
      y: p.y,
      hit,
      moved: false,
      node,
      offset: node ? { x: at.x - node.body.x, y: at.y - node.body.y } : { x: 0, y: 0 },
      dragging: false,
    }
    this.pointer = p
    if (node) this.canvas.setPointerCapture?.(event.pointerId)
    if (touch) this.setHover(hit)
  }

  private readonly onPointerMove = (event: PointerEvent) => {
    const p = this.local(event)
    const press = this.press
    this.touched()
    if (press && event.pointerId === press.pointerId) {
      if (!press.moved && Math.hypot(p.x - press.x, p.y - press.y) > (press.touch ? 8 : 4)) {
        press.moved = true
        if (press.node) {
          press.dragging = true
          this.setCursor()
        }
        if (press.touch) this.setHover(press.node ? press.hit : null)
      }
      if (press.dragging && press.node) {
        const at = this.world(p)
        press.node.body.fx = at.x - press.offset.x
        press.node.body.fy = at.y - press.offset.y
        this.heat()
        this.wake()
      }
      this.pointer = p
      this.moveTip()
      return
    }
    if (event.pointerType === 'touch' || press || this.panning) return
    this.pointer = p
    this.setHover(this.hitAt(p, false))
    this.moveTip()
  }

  private readonly onPointerUp = (event: PointerEvent) => {
    const press = this.press
    if (!press || event.pointerId !== press.pointerId) return
    this.press = null
    if (press.dragging && press.node) {
      // 놓으면 앵커로 돌아간다
      press.node.body.fx = null
      press.node.body.fy = null
      this.heat()
    } else if (!press.moved && event.target === this.canvas) {
      const hit = press.hit
      this.hooks.select(
        hit === null ? null : hit.kind === 'node' ? { kind: 'topic', id: hit.id } : hit,
      )
    }
    if (press.touch) {
      this.pointer = null
      this.setHover(null)
    } else if (event.target === this.canvas) {
      this.pointer = this.local(event)
      this.setHover(this.hitAt(this.pointer, false))
    }
    this.setCursor()
    this.wake()
  }

  private readonly onPointerCancel = (event: PointerEvent) => {
    const press = this.press
    if (!press || event.pointerId !== press.pointerId) return
    this.press = null
    if (press.node) {
      press.node.body.fx = null
      press.node.body.fy = null
      this.heat()
    }
    this.pointer = null
    this.setHover(null)
    this.setCursor()
    this.wake()
  }

  private readonly onPointerLeave = () => {
    if (this.press) return
    this.pointer = null
    this.setHover(null)
  }

  private readonly onVisibility = () => {
    // 탭이 가려지면 frame이 다음 프레임을 잡지 않아 멈춘다. 돌아오면 다시 깨운다
    if (!document.hidden) this.wake()
  }

  // ── 선 호버 말풍선 ────────────────────────────────────────────────

  private showTip() {
    const hit = this.hover
    const link = hit?.kind === 'link' ? this.links.find((l) => l.link.id === hit.id) : undefined
    if (!link) {
      this.tipId = null
      this.tip.dataset.open = 'false'
      return
    }
    if (this.tipId !== link.link.id) {
      this.tipId = link.link.id
      const [title, meta] = this.tip.children
      title.textContent = `${link.a.node.name} – ${link.b.node.name}`
      meta.textContent = linkSummaryText(link.link)
      this.tipSize = { width: this.tip.offsetWidth, height: this.tip.offsetHeight }
    }
    this.tip.dataset.open = 'true'
    this.moveTip()
  }

  /** 말풍선은 포인터 위쪽에 둔다. 화면 밖으로 나가면 안쪽으로 당기고, 위가 모자라면 아래에 둔다 */
  private moveTip() {
    if (this.tipId === null || !this.pointer) return
    const { width, height } = this.tipSize
    const gap = this.press?.touch ? 28 : 14
    const x = Math.max(8, Math.min(this.width - width - 8, this.pointer.x - width / 2))
    let y = this.pointer.y - height - gap
    if (y < 8) y = Math.min(this.height - height - 8, this.pointer.y + gap + 6)
    this.tip.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`
  }
}

/** 폭에 맞게 이름을 줄인다 */
function fitText(ctx: CanvasRenderingContext2D, text: string, limit: number): string {
  if (!Number.isFinite(limit) || ctx.measureText(text).width <= limit) return text
  const chars = Array.from(text)
  let lo = 0
  let hi = chars.length
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (ctx.measureText(`${chars.slice(0, mid).join('')}…`).width <= limit) lo = mid
    else hi = mid - 1
  }
  return `${chars.slice(0, Math.max(1, lo)).join('')}…`
}

/**
 * 전체 그래프 v2의 캔버스 (설계서 4.6). 배경 캔버스(BridgeBackdrop)와 그래프 캔버스를 자기 안에 겹쳐 그리고,
 * 크기는 부모를 채운다 (ResizeObserver). 테마는 useTheme으로 읽는다. 선 호버의 말풍선도 여기서 그린다.
 * 상단 요약, 패널, 범례, 화면 낭독기용 목록은 BridgeView가 맡는다.
 */
export function BridgeCanvas({
  model,
  selection,
  onSelect,
  seenAt,
  wheelZoom = true,
  starfield = false,
  sand = false,
  seed = 'capstone',
  className,
  ref,
}: BridgeCanvasProps) {
  const { theme } = useTheme()
  const reduced = useReducedMotion()
  const rootRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const tipRef = useRef<HTMLDivElement>(null)
  const backdropRef = useRef<BridgeBackdropHandle>(null)
  const starRef = useRef<BridgeFieldHandle>(null)
  // WebGL 배경: loading(불러오는 중, 2D 배경이 보인다) → ready(첫 프레임, 2D 위로 나타나는 중) → settled(2D 배경을 내린다)
  const [star, setStar] = useState<'loading' | 'ready' | 'settled' | 'failed'>('loading')
  const fieldKind = theme === 'dark' ? 'stars' : 'sand'
  // 별 무리는 움직임 줄이기에서 2D 배경으로 돌아가고, 모래알은 멈춘 그림 한 장으로 남는다
  const stars =
    (theme === 'dark' ? starfield && !reduced : sand) && star !== 'failed' && starfieldSupported()
  const engineRef = useRef<BridgeEngine | null>(null)
  const onSelectRef = useRef(onSelect)
  // 들어올 때의 반짝임은 화면에 들어온 순간의 seenAt으로 정한다. 보는 중에 바뀌어도 다시 반짝이지 않는다
  const seenAtRef = useRef(seenAt)
  const latest = useRef({ model, selection, theme, reduced })

  useEffect(() => {
    onSelectRef.current = onSelect
    latest.current = { model, selection, theme, reduced }
  })

  useEffect(() => {
    const root = rootRef.current
    const canvas = canvasRef.current
    const tip = tipRef.current
    if (!root || !canvas || !tip) return
    const now = latest.current
    const engine = new BridgeEngine(
      root,
      canvas,
      tip,
      {
        select: (next) => onSelectRef.current(next),
        view: (x, y, k) => {
          backdropRef.current?.setView(x, y, k)
          starRef.current?.setView(x, y, k)
        },
        scene: (nodes, links, view, quiet) => starRef.current?.setScene(nodes, links, view, quiet),
      },
      seenAtRef.current,
      now.theme,
    )
    engine.setReducedMotion(now.reduced)
    engine.setSelection(now.selection)
    engine.setModel(now.model)
    engineRef.current = engine
    return () => {
      engineRef.current = null
      engine.destroy()
    }
  }, [])

  useEffect(() => engineRef.current?.setModel(model), [model])
  useEffect(() => engineRef.current?.setSelection(selection), [selection])
  useEffect(() => engineRef.current?.setTheme(theme), [theme])
  useEffect(() => engineRef.current?.setReducedMotion(reduced), [reduced])
  useEffect(() => {
    if (engineRef.current) engineRef.current.wheelZoom = wheelZoom
  }, [wheelZoom])

  // 별 무리가 나타나는 동안(700ms) 2D 배경을 밑에 두었다가 내린다. 별 무리를 끄면 바로 2D 배경이 돌아온다
  useEffect(() => {
    if (star !== 'ready') return
    const timer = setTimeout(() => setStar((s) => (s === 'ready' ? 'settled' : s)), 800)
    return () => clearTimeout(timer)
  }, [star])
  const [lastStars, setLastStars] = useState(stars)
  if (lastStars !== stars) {
    setLastStars(stars)
    if (!stars && star !== 'failed') setStar('loading')
  }
  const onStarReady = useCallback(() => {
    setStar((s) => (s === 'loading' ? 'ready' : s))
    engineRef.current?.refresh()
  }, [])
  const onStarFail = useCallback(() => setStar('failed'), [])

  useImperativeHandle(ref, () => ({
    zoomBy: (factor) => engineRef.current?.zoomBy(factor),
    resetView: () => engineRef.current?.resetView(),
  }))

  return (
    <div ref={rootRef} className={className ? `${styles.root} ${className}` : styles.root}>
      {(!stars || star !== 'settled') && (
        <BridgeBackdrop
          ref={backdropRef}
          theme={theme}
          still={reduced}
          sand={sand && theme === 'light'}
        />
      )}
      {stars && (
        <Suspense fallback={null}>
          <BridgeField
            ref={starRef}
            kind={fieldKind}
            still={reduced}
            model={model}
            seed={seed}
            onReady={onStarReady}
            onFail={onStarFail}
          />
        </Suspense>
      )}
      <canvas ref={canvasRef} className={styles.graph} aria-hidden="true" />
      <div ref={tipRef} className={styles.tooltip} data-open="false" aria-hidden="true">
        <span className={styles.tooltipTitle} />
        <span className={styles.tooltipMeta} />
      </div>
    </div>
  )
}
