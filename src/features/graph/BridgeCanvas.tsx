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
  useMemo,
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
  nodeScreenRects,
  easeOutCubic,
  type SceneLink,
  type SceneNode,
} from './bridgeDraw'
import {
  EXPANDED_SCALE,
  bridgeLayout,
  curvePoint,
  hitTest,
  linkCurve,
  ISOLATED_HIT,
  mostLinks,
  topicRadius,
  strandPull,
  strandWidth,
  type BridgeHit,
  type BridgeLayout,
  type HitLink,
  type HitNode,
  type Point,
} from './bridgeGeometry'
import type { Curve } from './bridgeGeometry'
import { isTap, zoomArmAfterCollapse, zoomGestureEnd } from './bridgeExpansion'
import { useReducedMotion } from './bridgeMotion'
import type { BridgeFieldHandle } from './BridgeField'
import {
  linkedNotesText,
  linkStrands,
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
import { focusLevels } from './bridgeFocus'
import { createTipStore, placeTip, type LinkTipInfo, type TipEnd, type TipRect } from './bridgeTip'
import { LinkTip } from './LinkTip'
import { FrameLoop } from './frameLoop'
import { MAX_TOPICS } from './starfieldModel'
import { starfieldSupported } from './starfieldSupport'
import { pinchScale, wheelPan, wheelZooms } from './bridgeWheel'
import { ZOOM_MAX, ZOOM_MIN } from './zoomScale'

// three.js가 들어 있어 다크 모드에서 별 무리를 켤 때만 따로 불러온다 (라이트 모드·v1·랜딩 묶음에 넣지 않는다)
const BridgeField = lazy(() => import('./BridgeField'))

export interface BridgeCanvasHandle {
  /** 화면 가운데를 기준으로 확대(>1)·축소(<1) */
  zoomBy: (factor: number) => void
  /** 확대·이동을 처음 상태로 되돌린다 */
  resetView: () => void
  /** 화면 가운데를 기준으로 이 배율로 바로 옮긴다 (슬라이더를 끄는 동안). 확대로 펼치기는 settleZoom에서 잰다 */
  zoomTo: (scale: number) => void
  /** 슬라이더에서 손을 뗐다. 배율이 바뀌었으면(moved) 확대로 펼치기·접기를 한 번 잰다 */
  settleZoom: (moved: boolean) => void
}

export interface BridgeCanvasProps {
  /** 그릴 노드와 선. "이해 안 됨만 보기"가 켜져 있으면 부른 쪽이 confusedOnlyModel로 거른 것을 준다 */
  model: BridgeModel
  /**
   * 배경(별 무리·모래알)이 흐름을 만드는 주제 단계의 모델. 펼친 노트와 관계없이 주제 쌍마다 한 흐름이다.
   * 없으면 model을 쓴다
   */
  fieldModel?: BridgeModel
  /** 노트 노드를 눌렀다 (노트를 연다) */
  onOpenNote?: (noteId: string) => void
  /**
   * 확대로 펼치기 (설계서 노트 단계). 화면 가운데의 주제가 문턱 배율을 넘으면 'open'과 그 주제 id,
   * 문턱 아래로 축소하면 'close'를 알린다. 펼침 상태는 부른 쪽이 갖는다
   */
  onZoomExpand?: (action: 'open' | 'close', topicId: string | null) => void
  /** 고른 주제나 선. 호버가 끝나도 밝게 남는다. null이 아니면 떠다니는 폭과 빛 점을 줄여 화면을 조용하게 한다 */
  selection: BridgeSelection
  /** 노드·선을 누르면 그 선택, 빈 곳을 누르면 null */
  onSelect: (selection: BridgeSelection) => void
  /**
   * 이 사용자가 지난번에 v2를 본 시각 (RFC 3339). lastAnsweredAt이 이보다 뒤인 선은 들어올 때의 애니메이션 끝에 한 번 반짝인다.
   * 처음 보는 것이면 null (반짝이지 않는다)
   */
  seenAt: string | null
  /**
   * 휠·트랙패드 입력을 그래프가 받는지. 받으면 휠과 두 손가락 쓸기는 화면 이동, 핀치와 Ctrl·Cmd+휠은 확대다.
   * false면 모두 페이지에 넘긴다 (랜딩처럼 페이지 안에 놓인 작은 그래프). 기본 true
   */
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
  /** 배율이 바뀌었다 (휠·트랙패드·단추·슬라이더 모두). 확대·이동마다 불린다 */
  onScale?: (k: number) => void
  className?: string
  ref?: Ref<BridgeCanvasHandle>
}

/** 화면 배율 상한. 이보다 촘촘한 화면에서는 그리는 양만 늘고 눈에 띄게 또렷해지지 않는다 */
const MAX_DPR = 2
const ZOOM_EXTENT: [number, number] = [ZOOM_MIN, ZOOM_MAX]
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
/** 펼침·접힘 전환의 길이 (ms): 주제 원이 커지며 옅어지고, 선이 새 끝점으로 넘어간다 */
const OPEN_MS = 420
const SWAP_MS = 400
const LEAVE_MS = 520
/** 펼침·접힘 때 노드가 새 자리로 옮겨 가는 시간 (ms). 스프링보다 느긋하게, 한 번에 끝까지 간다 */
const MORPH_MS = 560

type LoopMode = 'active' | 'ambient' | 'stopped'

/** d3-zoom의 확대·이동 */
interface View {
  x: number
  y: number
  k: number
}

interface EngineHooks {
  select: (selection: BridgeSelection) => void
  openNote: (noteId: string) => void
  zoomExpand: (action: 'open' | 'close', topicId: string | null) => void
  view: (x: number, y: number, k: number) => void
  /** 한 프레임을 그렸다. 별 무리 배경이 주제 원의 자리와 밝기를 따라간다 */
  scene: (
    nodes: readonly EngineNode[],
    links: readonly EngineLink[],
    view: View,
    quiet: number,
  ) => void
  /** 선 말풍선의 내용이 바뀌었다 (LinkTip이 그린다). 말풍선을 닫으면 null */
  tip: (info: LinkTipInfo | null) => void
}

interface Body extends SimulationNodeDatum {
  x: number
  y: number
  /** 제자리(앵커) */
  ax: number
  ay: number
  r: number
  /** 노트는 겹침 방지에 들지 않는다 (펼칠 때 주제 원 안에서 나와야 한다) */
  note: boolean
}

interface EngineNode extends SceneNode {
  body: Body
  /** 나타나기 시작하는 시각 (엔진 시계, ms) */
  enterAt: number
  /** 떠다니는 정도 0 … 1 */
  float: number
  seed: number
  /** 접힌 크기의 반지름. 펼친 주제는 open에 따라 EXPANDED_SCALE배까지 커진다 */
  baseR: number
  /** 노트면 속한 주제 노드 */
  parent: EngineNode | null
  /** 펼침·접힘 전환의 출발 자리. 전환 중이 아니면 null */
  from: Point | null
}

interface EngineLink extends SceneLink {
  a: EngineNode
  b: EngineNode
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

/** 주제끼리만 겹치지 않게 미는 힘. 노트는 펼칠 때 주제 원 안에서 나와야 하므로 빠진다 */
function topicCollide() {
  const collide = forceCollide<Body>((d) => d.r + 3).strength(0.8)
  const force = (alpha: number) => collide(alpha)
  force.initialize = (nodes: Body[], random: () => number) =>
    collide.initialize(
      nodes.filter((n) => !n.note),
      random,
    )
  return force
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
  /** 원을 돌려 이 주제의 각도를 지킨다 (펼치거나 접은 주제가 제자리에 머문다) */
  private pin: { id: string; angle: number } | null = null
  /** 지금 펼친 주제 (바뀌면 선이 새 끝점으로 옮겨 가는 전환이다) */
  private expandedKey = ''
  /**
   * 보기를 펼친 묶음에 맞춰 자동으로 줄였으면 줄이기 전의 보기. 모두 접으면 그 보기로 돌아간다.
   * 그 사이 사용자가 직접 확대하거나 옮기면 null (사용자의 보기를 건드리지 않는다)
   */
  private autoFitFrom: View | null = null
  /** 확대로 펼치기가 켜져 있는지. 펼치는 문턱 위에서 사용자가 접으면 꺼지고, 문턱 아래로 내려가면 다시 켜진다 */
  private zoomArmed = true
  /** 지금 확대·이동이 시작될 때의 보기 (끝날 때 보기가 바뀌었는지 본다) */
  private gestureFrom: View | null = null
  /** 확대로 펼치기·접기를 알린 시각 (performance.now). 곧 오는 모델은 그 결과다 (보기를 그 주제에 붙여 둔다) */
  private zoomDrivenAt = Number.NEGATIVE_INFINITY
  /** 지금 확대·이동이 사용자의 입력에서 왔는지 (끝날 때 확대로 펼치기를 잰다) */
  private gesture = false
  /** 확대 단추의 이동이 끝나면 확대로 펼치기를 잰다 */
  private tweenCheck = false
  /** 펼침·접힘으로 노드가 옮겨 가는 중이면 그 시작 시각 */
  private morph: { at: number } | null = null
  private view: View = { x: 0, y: 0, k: 1 }
  /** Safari 트랙패드 핀치(GestureEvent) 중이면 시작할 때의 보기 */
  private pinch: View | null = null
  private viewTween: { from: View; to: View; at: number; ms: number } | null = null

  private nodes: EngineNode[] = []
  private fieldGlass: ReadonlySet<string> | null = null
  private links: EngineLink[] = []
  private selection: BridgeSelection = null
  private hover: BridgeHit = null
  private press: Press | null = null
  private panning = false
  private pointer: Point | null = null
  private tipId: string | null = null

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

  private readonly loop = new FrameLoop((now) => this.frame(now))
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
      .force('collide', topicCollide())
      .stop()

    this.target = select(canvas)
    this.zoomer = zoom<HTMLCanvasElement, unknown>()
      .scaleExtent(ZOOM_EXTENT)
      .clickDistance(4)
      .filter((event: Event) => this.allowZoom(event))
      .on('start', (event: D3ZoomEvent<HTMLCanvasElement, unknown>) => {
        this.gesture = !!event.sourceEvent
        this.gestureFrom = { ...this.view }
        const type = event.sourceEvent?.type
        if (type === 'mousedown' || type === 'touchstart') {
          this.panning = true
          this.setCursor()
        }
      })
      .on('zoom', (event: D3ZoomEvent<HTMLCanvasElement, unknown>) => {
        const { x, y, k } = event.transform
        this.view = { x, y, k }
        if (event.sourceEvent) {
          this.viewTween = null
          // 사용자가 직접 보기를 바꿨다. 접을 때 자동으로 되돌리지 않는다
          this.autoFitFrom = null
        }
        this.hooks.view(x, y, k)
        this.touched()
      })
      .on('end', () => {
        this.panning = false
        this.setCursor()
        this.rehover()
        const from = this.gestureFrom
        const moved =
          !!from && (from.x !== this.view.x || from.y !== this.view.y || from.k !== this.view.k)
        // 그냥 누른 것(보기가 그대로)은 확대로 펼치기를 재지 않는다
        if (this.gesture) this.checkZoomExpand(moved)
        this.gesture = false
        this.gestureFrom = null
      })
    this.target.call(this.zoomer).on('dblclick.zoom', null)

    this.listen(canvas, 'pointerdown', this.onPointerDown)
    this.listen(canvas, 'pointermove', this.onPointerMove)
    this.listen(canvas, 'pointerleave', this.onPointerLeave)
    // 확대가 아닌 휠은 d3-zoom이 거르고 여기서 화면 이동으로 받는다. 막아야 페이지가 스크롤되지 않는다
    this.listen(canvas, 'wheel', this.onWheel, { passive: false })
    // Safari는 트랙패드 핀치를 ctrlKey 휠이 아니라 GestureEvent로 보낸다. 막지 않으면 페이지 전체가 확대된다
    this.listen(canvas, 'gesturestart', this.onGestureStart)
    this.listen(canvas, 'gesturechange', this.onGestureChange)
    this.listen(canvas, 'gestureend', this.onGestureEnd)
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

  private listen<T extends Event>(
    target: EventTarget,
    type: string,
    handler: (event: T) => void,
    options?: AddEventListenerOptions,
  ) {
    const bound = handler as EventListener
    target.addEventListener(type, bound, options)
    this.cleanups.push(() => target.removeEventListener(type, bound, options))
  }

  destroy() {
    this.destroyed = true
    this.loop.cancel()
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
    // 펼친 주제가 바뀌었으면 선을 새로 긋지 않고, 옛 끝점의 선이 사라지는 동안 새 끝점의 선이 나타난다.
    // 노트는 주제 자리에서 나와 제자리로 가므로 선이 주제 중심에서 노트로 옮겨 가는 것처럼 이어진다
    const expandedKey = model.nodes
      .filter((n) => n.expanded)
      .map((n) => n.id)
      .join('|')
    const swap = this.entered && expandedKey !== this.expandedKey
    if (swap) {
      this.pinToggled(model)
      // 사용자가 접었다(확대·축소로 바뀐 것이 아니다). 펼치는 문턱 위였으면 확대로 다시 펼치지 않는다
      const now = new Set(model.nodes.filter((n) => n.expanded).map((n) => n.id))
      const closed = this.nodes.some((n) => n.node.expanded && !now.has(n.node.id))
      const byZoom = performance.now() - this.zoomDrivenAt < 600
      if (closed && !byZoom) this.zoomArmed = zoomArmAfterCollapse(this.view.k)
      // 모두 접었고 사용자가 확대해 보던 중이 아니면 원을 돌리지 않던 처음 배치로 돌아간다.
      // 확대해 보던 중이면 보던 자리가 화면에서 달아나지 않게 고정한 각도를 지킨다
      const atStart = this.autoFitFrom !== null || Math.abs(this.view.k - 1) < 0.01
      if (now.size === 0 && !byZoom && atStart) this.pin = null
    }
    this.expandedKey = expandedKey
    const oldNodes = new Map(this.nodes.map((n) => [n.node.id, n]))
    const live = model.nodes.map((node) => {
      const kept = oldNodes.get(node.id)
      if (kept) {
        oldNodes.delete(node.id)
        kept.node = node
        kept.leaving = false
        this.paintNode(kept)
        return kept
      }
      return this.makeNode(node, start)
    })
    const byId = new Map(live.map((n) => [n.node.id, n]))
    // 새 노트는 속한 주제의 지금 자리에서 나온다
    for (const n of live) {
      if (n.node.kind !== 'note' || !Number.isNaN(n.body.x)) continue
      const parent = byId.get(n.node.topicId)
      if (parent && !Number.isNaN(parent.body.x) && this.entered) {
        n.body.x = parent.body.x
        n.body.y = parent.body.y
        n.body.vx = 0
        n.body.vy = 0
      }
    }
    // 빠진 노트는 주제로 돌아가며 사라진다. 빠진 주제(미분류 등)는 바로 지운다
    const leaving: EngineNode[] = []
    for (const gone of oldNodes.values()) {
      if (gone.node.kind !== 'note' || !this.entered || !this.motion) continue
      gone.leaving = true
      leaving.push(gone)
    }
    this.nodes = [...live, ...leaving]
    for (const n of leaving) byId.set(n.node.id, n)
    for (const n of this.nodes)
      n.parent = n.node.kind === 'note' ? (byId.get(n.node.topicId) ?? n.parent) : null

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
        } else if (swap) {
          const made = this.makeLink(link, strand, lane, pull, a, b, Number.NEGATIVE_INFINITY, 1)
          made.presence = this.motion ? 0 : 1
          made.landed = true
          next.push(made)
        } else {
          next.push(this.makeLink(link, strand, lane, pull, a, b, start + 100, 520))
        }
      })
    }
    // 빠진 선은 잠깐 남아 사라진다
    for (const gone of oldLinks.values()) {
      if (byId.get(gone.a.node.id) !== gone.a || byId.get(gone.b.node.id) !== gone.b) continue
      if (!this.motion) continue
      gone.leaving = true
      next.push(gone)
    }
    this.links = next
    const before = this.pin ? this.anchorOf(this.pin.id) : null
    this.relayout()
    if (swap) {
      this.startMorph()
      this.reframe(before)
    }
    this.loadFonts()
    this.rehover()
    this.wake()
  }

  /**
   * 펼침·접힘 전환: 모든 노드가 지금 자리에서 새 자리로 MORPH_MS 동안 부드럽게 옮겨 간다. 새 노트는 주제 자리에서 나오고,
   * 빠지는 노트는 주제로 돌아간다 (주제도 움직이면 그 자리를 따라간다). 그동안 스프링은 쉰다
   */
  private startMorph() {
    if (!this.motion) return
    for (const n of this.nodes) {
      n.from = { x: n.body.x, y: n.body.y }
      n.body.vx = 0
      n.body.vy = 0
    }
    this.morph = { at: this.clock }
    this.hot = false
  }

  /** 펼침이 바뀐 주제를 찾아 원을 그 주제의 지금 각도에 고정한다 */
  private pinToggled(model: BridgeModel) {
    const layout = this.layout as (BridgeLayout & { angles?: ReadonlyMap<string, number> }) | null
    const was = new Map(this.nodes.map((n) => [n.node.id, n.node.expanded]))
    const toggled = model.nodes.find(
      (n) => n.kind === 'topic' && was.has(n.id) && was.get(n.id) !== n.expanded,
    )
    const angle = toggled ? layout?.angles?.get(toggled.id) : undefined
    if (toggled && angle !== undefined) this.pin = { id: toggled.id, angle }
  }

  private anchorOf(id: string): Point | null {
    const n = this.nodes.find((x) => x.node.id === id)
    return n ? { x: n.body.ax, y: n.body.ay } : null
  }

  /**
   * 펼침이 바뀐 뒤의 보기. 확대로 펼쳤으면 고정한 주제가 화면에서 제자리에 있도록 옮긴다.
   * 눌러서 펼쳤으면 그릴 것이 화면을 넘을 때 줄여 맞추고, 다 접혀 다시 들어오면 처음 보기로 돌아간다
   */
  private reframe(before: Point | null) {
    const layout = this.layout
    if (!layout) return
    const view = this.viewTween?.to ?? this.view
    if (performance.now() - this.zoomDrivenAt < 600) {
      this.zoomDrivenAt = Number.NEGATIVE_INFINITY
      const after = this.pin ? this.anchorOf(this.pin.id) : null
      if (before && after) {
        this.moveView({
          x: view.x - (after.x - before.x) * view.k,
          y: view.y - (after.y - before.y) * view.k,
          k: view.k,
        })
      }
      return
    }
    const b = layout.bounds
    const fits = b.minX >= 0 && b.minY >= 0 && b.maxX <= this.width && b.maxY <= this.height
    if (fits) {
      if (this.autoFitFrom) {
        const back = this.autoFitFrom
        this.autoFitFrom = null
        this.moveView(back)
      }
      return
    }
    const seen = {
      minX: b.minX * view.k + view.x,
      minY: b.minY * view.k + view.y,
      maxX: b.maxX * view.k + view.x,
      maxY: b.maxY * view.k + view.y,
    }
    if (seen.minX >= 0 && seen.minY >= 0 && seen.maxX <= this.width && seen.maxY <= this.height)
      return
    const k = Math.max(
      ZOOM_EXTENT[0],
      Math.min(1, this.width / (b.maxX - b.minX), this.height / (b.maxY - b.minY)),
    )
    // 이미 줄여 둔 상태에서 다시 맞추면 맨 처음 보기를 기억해 둔다
    if (!this.autoFitFrom) this.autoFitFrom = { ...view }
    this.moveView({
      x: (this.width - (b.minX + b.maxX) * k) / 2,
      y: (this.height - (b.minY + b.maxY) * k) / 2,
      k,
    })
  }

  /** 확대·이동이 끝났다. 문턱을 넘었으면 가운데 주제를 펼치고, 문턱 아래면 확대로 펼친 주제를 접는다 */
  private checkZoomExpand(moved = true) {
    const { k } = this.view
    const step = zoomGestureEnd(this.zoomArmed, k, moved)
    this.zoomArmed = step.armed
    if (step.action === 'close') {
      if (this.nodes.some((n) => n.node.expanded)) {
        this.zoomDrivenAt = performance.now()
        this.hooks.zoomExpand('close', null)
      }
      return
    }
    if (step.action !== 'open') return
    const c = this.world({ x: this.width / 2, y: this.height / 2 })
    const reach = (0.38 * Math.min(this.width, this.height)) / k
    let best: EngineNode | null = null
    let bestD = Infinity
    for (const n of this.nodes) {
      if (n.node.kind !== 'topic' || !n.node.expandable || !n.node.connected || n.leaving) continue
      const d = Math.hypot(n.body.x - c.x, n.body.y - c.y)
      if (d < reach && d < bestD) {
        best = n
        bestD = d
      }
    }
    if (!best || best.node.expanded) return
    this.zoomDrivenAt = performance.now()
    this.hooks.zoomExpand('open', best.node.id)
  }

  setSelection(selection: BridgeSelection) {
    this.selection = selection
    this.wake()
  }

  /** 배경이 새로 붙었다. 지금 상태를 한 번 더 그려 넘긴다 */
  /** WebGL 모래 배경이 유리구슬을 그려 주는 주제 id (라이트 테마). null이면 2D 대체 그림으로 모두 그린다 */
  setFieldGlass(ids: ReadonlySet<string> | null) {
    if (ids === this.fieldGlass) return
    this.fieldGlass = ids
    this.refresh()
  }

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
    // 확대 단추도 사용자가 직접 바꾼 보기다
    this.autoFitFrom = null
    const { x, y, k } = this.viewTween?.to ?? this.view
    const next = Math.max(ZOOM_EXTENT[0], Math.min(ZOOM_EXTENT[1], k * factor))
    const cx = this.width / 2
    const cy = this.height / 2
    this.moveView({
      x: cx - (cx - x) * (next / k),
      y: cy - (cy - y) * (next / k),
      k: next,
    })
    // 확대 단추로도 확대로 펼치기가 된다 (이동이 끝난 뒤에 잰다)
    this.tweenCheck = true
    if (!this.viewTween) this.checkZoomExpand()
  }

  zoomTo(scale: number) {
    // 슬라이더도 사용자가 직접 바꾼 보기다
    this.autoFitFrom = null
    this.viewTween = null
    this.tweenCheck = false
    const { x, y, k } = this.view
    const next = Math.max(ZOOM_EXTENT[0], Math.min(ZOOM_EXTENT[1], scale))
    if (next === k) return
    const cx = this.width / 2
    const cy = this.height / 2
    this.applyView({
      x: cx - (cx - x) * (next / k),
      y: cy - (cy - y) * (next / k),
      k: next,
    })
  }

  settleZoom(moved: boolean) {
    if (!this.viewTween) this.checkZoomExpand(moved)
  }

  resetView() {
    this.autoFitFrom = null
    this.moveView({ x: 0, y: 0, k: 1 })
    this.tweenCheck = true
    if (!this.viewTween) this.checkZoomExpand()
  }

  private moveView(to: View) {
    this.tweenCheck = false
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
      sprite: nodeSprite(node.colorKey, this.theme),
      dot: dotSprite(node.colorKey, this.theme),
      spark: sparkSprite(node.colorKey, this.theme),
      stroke: strokeRgb(node.colorKey, this.theme),
      appear: 0,
      emph: 0,
      hover: 0,
      selected: 0,
      pulse: 0,
      label: { text: node.name, dx: 0, dy: 1, align: 'center', baseline: 'top', oy: 0 },
      body: { x: Number.NaN, y: Number.NaN, ax: 0, ay: 0, r: 0, note: node.kind === 'note' },
      enterAt,
      float: 0,
      seed: hash(node.id),
      baseR: 0,
      leaving: false,
      parent: null,
      from: null,
      open: node.expanded ? 1 : 0,
      fade: node.dimmed ? 1 : 0,
      center: null,
    }
    return made
  }

  private paintNode(n: EngineNode) {
    n.sprite = nodeSprite(n.node.colorKey, this.theme)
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
    const live = this.nodes.filter((n) => !n.leaving)
    // 펼친 주제가 없어지면(모두 접힘) 원을 돌리지 않던 처음 자리로 돌아가지 않고 마지막 각도를 지킨다
    const pin = this.pin && live.some((n) => n.node.id === this.pin!.id) ? this.pin : undefined
    const layout = bridgeLayout(
      live.map((n) => n.node),
      { width: this.width, height: this.height },
      pin,
    )
    this.layout = layout
    const most = mostLinks(live.filter((n) => n.node.kind === 'topic').map((n) => n.node))
    let moved = false
    for (const n of live) {
      const anchor = layout.anchors.get(n.node.id) ?? layout.center
      n.baseR =
        n.node.kind === 'note'
          ? (layout.radii.get(n.node.id) ?? 6)
          : topicRadius(n.node, most, layout.compact)
      if (n.node.kind === 'note' || n.r === 0)
        n.r = n.baseR * (1 + (EXPANDED_SCALE - 1) * easeInOutCubic(n.open))
      n.body.r = layout.radii.get(n.node.id) ?? n.baseR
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
    // 사라지는 노트는 속한 주제로 돌아간다
    for (const n of this.nodes) {
      if (!n.leaving) continue
      n.body.ax = n.parent?.body.ax ?? n.body.x
      n.body.ay = n.parent?.body.ay ?? n.body.y
      moved = true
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

  /**
   * 이름의 자리(bridgeLayout이 정한 원의 바깥쪽)와 줄임. 배치가 비워 둔 폭을 넘는 이름은 줄인다.
   * 노트 제목은 노트 옆에 작게, 펼친 주제는 이름 아래에 "노트 n개가 이어짐"을 단다
   */
  private placeLabels() {
    const layout = this.layout
    if (!layout) return
    const { ctx } = this
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    const topicFont = `500 ${layout.compact ? 12 : 13}px ${this.palette.font}`
    const noteFont = `400 ${layout.compact ? 11 : 12}px ${this.palette.font}`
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
      const note = n.node.kind === 'note'
      if (n.leaving && place === undefined) continue
      ctx.font = note ? noteFont : topicFont
      const limit = note
        ? layout.noteLabelWidth
        : Math.min(layout.labelWidth, row.includes(n) ? Math.max(40, rowStep) : Infinity)
      n.label = {
        text: fitText(ctx, n.node.name, limit),
        dx: place?.dx ?? 0,
        dy: place?.dy ?? 1,
        align: place?.align ?? 'center',
        baseline: place?.baseline ?? 'top',
        oy: place?.oy ?? 0,
      }
      if (!note && n.node.expanded) {
        ctx.font = noteFont
        n.center = { sub: fitText(ctx, linkedNotesText(n.node.linkedNotes), layout.labelWidth) }
      } else if (!note && n.center && n.open <= 0) {
        n.center = null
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
    if (this.loop.pending || document.hidden) return
    this.lastDraw = performance.now() - SIM_STEP_MS
    this.loop.request()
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

  /**
   * 한 프레임. 그리는 도중 보기를 옮기면 zoom 이벤트로 wake가 다시 불린다.
   * 다음 프레임은 FrameLoop가 하나만 걸어 두므로 루프가 겹치지 않는다
   */
  private frame(now: number) {
    if (this.destroyed || document.hidden) return
    if (this.width === 0 || this.height === 0 || !this.layout) return
    // 빛 점만 흐를 때는 초당 30프레임으로 건너뛴다
    if (this.mode === 'ambient' && now - this.lastDraw < AMBIENT_FRAME_MS - 3) {
      this.loop.request()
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
    if (this.mode !== 'stopped') this.loop.request()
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
      if (t >= 1) {
        this.viewTween = null
        if (this.tweenCheck) {
          this.tweenCheck = false
          this.checkZoomExpand()
        }
      }
      busy = true
    }

    if (this.morph) {
      busy = true
      const t = Math.min(1, (this.clock - this.morph.at) / MORPH_MS)
      const e = easeInOutCubic(t)
      for (const n of this.nodes) {
        if (!n.from || (this.press?.dragging && this.press.node === n)) continue
        // 빠지는 노트는 움직이는 주제의 자리를 따라 돌아간다
        const tx = n.leaving && n.parent ? n.parent.body.x : n.body.ax
        const ty = n.leaving && n.parent ? n.parent.body.y : n.body.ay
        n.body.x = n.from.x + (tx - n.from.x) * e
        n.body.y = n.from.y + (ty - n.from.y) * e
      }
      if (t >= 1) {
        this.morph = null
        for (const n of this.nodes) n.from = null
      }
    }

    // 스프링: 끌던 노드를 놓거나 크기가 바뀌면 앵커로 돌아간다
    if (this.hot && !this.morph) {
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

    // 밝힐 것 (주제색·라벨 설계서 11장): 고른 것과 호버한 것, 거기에 닿은 선과 상대 주제.
    // 선(주제 쌍·노트 쌍)이나 그 카드를 고르면 양 끝 두 주제를 원래 색으로 남긴다 (노트 단계면 노트가 속한 주제도).
    // 주제를 고르면 그 주제가 가장 밝고 이어진 상대 주제는 중간이다. 호버는 같은 조명을 약하게 미리 보인다
    const { nodeLevel, linkLevel, dimLevel } = focusLevels(
      this.nodes,
      this.links,
      this.selection,
      this.hover,
    )
    const focused = dimLevel < 0
    const hoverId = this.hover?.id ?? null
    const hoverKind = this.hover?.kind ?? null
    const selectedId = this.selection?.id ?? null
    const selectedKind = this.selection?.kind ?? null
    const pickedLink = (l: EngineLink) =>
      selectedKind === 'link' && (selectedId === l.link.id || selectedId === l.link.topicPairId)

    const seconds = this.clock / 1000
    const amp = FLOAT_AMP * (1 - 0.72 * this.quiet)
    let gone = false
    for (const n of this.nodes) {
      const id = n.node.id
      if (n.leaving) {
        n.appear = toward(n.appear, 0, LEAVE_MS)
        if (n.appear <= 0) gone = true
      } else {
        n.appear = toward(n.appear, this.clock >= n.enterAt ? 1 : 0, NODE_ENTER_MS)
      }
      n.open = toward(n.open, n.node.expanded ? 1 : 0, OPEN_MS)
      n.fade = toward(n.fade, n.node.dimmed ? 1 : 0, OPEN_MS)
      if (n.node.kind === 'topic')
        n.r = n.baseR * (1 + (EXPANDED_SCALE - 1) * easeInOutCubic(n.open))
      n.emph = toward(n.emph, focused ? (nodeLevel.get(id) ?? dimLevel) : 0, EMPH_MS)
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
      // 노트는 작아서 떠다니는 폭도 작다
      const nodeAmp = n.node.kind === 'note' ? amp * 0.45 : amp
      n.x = n.body.x + fx * nodeAmp * n.float
      n.y = n.body.y + fy * nodeAmp * n.float
    }
    if (gone) {
      this.nodes = this.nodes.filter((n) => !(n.leaving && n.appear <= 0))
      this.links = this.links.filter((l) => this.nodes.includes(l.a) && this.nodes.includes(l.b))
      this.sim.nodes(this.nodes.map((n) => n.body))
    }

    let leftover = false
    for (const l of this.links) {
      const id = l.link.id
      if (l.leaving) {
        l.presence = toward(l.presence, 0, SWAP_MS)
        if (l.presence <= 0) leftover = true
      } else {
        l.presence = toward(l.presence, 1, SWAP_MS)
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
      const lit = linkLevel.has(id)
      const hovered = hoverKind === 'link' && hoverId === id
      const picked = pickedLink(l)
      l.emph = toward(l.emph, focused ? (linkLevel.get(id) ?? dimLevel) : 0, EMPH_MS)
      l.hover = toward(l.hover, hovered ? 1 : 0, EMPH_MS)
      l.selected = toward(l.selected, picked ? 1 : 0, EMPH_MS)
      // 선의 숫자는 호버하거나 고르거나 확대했을 때 보인다. 확인 전 가닥의 "확인할 연결 N"은 고른 주제(쌍)의 것만 보인다
      // ("확인할 연결 보기"로 모두 그려도 이름표는 고른 것에만. 주제색·라벨 설계서 11장).
      // 노트에 닿은 선은 짧고 많아서, 한 노트 쌍에 연결이 여럿일 때와 그 선을 가리키거나 골랐을 때만 수를 단다
      const noteLevel = l.a.node.kind === 'note' || l.b.node.kind === 'note'
      const labelled = noteLevel
        ? l.count > 1 || hovered || picked
        : l.kind === 'pending'
          ? l.link.pendingLabel !== false
          : lit || this.view.k >= LABEL_ZOOM
      l.label = toward(l.label, labelled && l.drawn >= 1 && !l.leaving ? 1 : 0, EMPH_MS)
      l.dots = toward(l.dots, l.drawn >= 1 && !l.leaving && this.motion ? 1 : 0, 900)

      const curve = this.curveOf(l)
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

  /**
   * 선의 곡선. 주제를 잇는 선은 원의 중심 쪽으로 휜다. 같은 주제의 노트 사이 선은 그 주제 쪽으로 휘어
   * 바깥쪽의 노트 제목 위를 지나지 않게 한다
   */
  private curveOf(l: EngineLink): Curve {
    const { a, b } = l
    if (a.node.kind === 'note' && b.node.kind === 'note' && a.parent && a.parent === b.parent) {
      return linkCurve(a, b, a.parent, 0.6 + 0.15 * l.lane)
    }
    return linkCurve(a, b, this.layout!.center, l.pull)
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
      morph: this.morph ? Math.min(1, (this.clock - this.morph.at) / MORPH_MS) : 1,
      fieldGlass: this.fieldGlass,
    })
    // 배경(별 무리·모래알)은 주제 쌍마다 한 흐름이다. 답한 연결의 첫 가닥만 넘긴다 (확인 전 연결은 배경에 흐르지 않는다).
    // 펼쳐서 노트 사이 선으로 갈라진 쌍은 가장 또렷한 가닥 하나를 주제 쌍의 이름으로 넘긴다
    const flows = new Map<string, EngineLink>()
    for (const l of this.links) {
      if (l.lane !== 0 || l.kind === 'pending') continue
      const had = flows.get(l.link.topicPairId)
      if (!had || l.presence > had.presence) flows.set(l.link.topicPairId, l)
    }
    this.hooks.scene(
      this.nodes.filter((n) => n.node.kind === 'topic'),
      [...flows.values()].map((l) => ({ ...l, link: { ...l.link, id: l.link.topicPairId } })),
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
      if (n.appear < 0.5 || n.leaving) continue
      // 노트는 작아서 판정을 조금 넓힌다
      nodes.push({
        id: n.node.id,
        center: { x: n.x, y: n.y },
        // 노트와 연결 없는 주제의 작은 점은 판정을 넓힌다
        radius:
          n.node.kind === 'note' ? n.r + 3 : n.node.connected ? n.r : Math.max(n.r, ISOLATED_HIT),
      })
    }
    const links: HitLink[] = []
    for (const l of this.links) {
      if (l.leaving || l.drawn < 1) continue
      // 가는 가닥(알고 있던 내용·확인 전)도 누르기 쉽게 판정 폭을 조금 넓힌다
      links.push({
        id: l.link.id,
        curve: this.curveOf(l),
        width: Math.max(l.width, 4),
      })
    }
    return hitTest(this.world(p), nodes, links, (touch ? 14 : 5) / this.view.k)
  }

  /** 휠·트랙패드 입력을 받는지 (BridgeCanvasProps.wheelZoom) */
  wheelZoom = true

  /** d3-zoom이 이 입력으로 확대·이동을 시작해도 되는지. 노드 위에서 누르면 노드 끌기라 막는다 */
  private allowZoom(event: Event): boolean {
    // d3-zoom은 확대 휠만 받는다. Safari 핀치 중에는 GestureEvent가 확대하므로 겹쳐 받지 않는다
    if (event.type === 'wheel') {
      return this.wheelZoom && !this.pinch && wheelZooms(event as WheelEvent)
    }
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

  /** 확대가 아닌 휠(트랙패드 두 손가락 쓸기, 마우스 휠)은 화면 이동이다 */
  private readonly onWheel = (event: WheelEvent) => {
    if (!this.wheelZoom) return
    if (wheelZooms(event)) {
      // 확대는 d3-zoom이 받는다. Safari 핀치 중에 온 확대 휠은 페이지 확대만 막는다
      if (this.pinch) event.preventDefault()
      return
    }
    event.preventDefault()
    if (this.press?.dragging) return
    const { dx, dy } = wheelPan(event, { width: this.width, height: this.height })
    if (dx === 0 && dy === 0) return
    // 사용자가 직접 옮긴 보기다. 진행 중인 이동을 멈추고, 접을 때 자동으로 되돌리지 않는다.
    // sourceEvent 없이 옮겨 확대로 펼치기를 재지 않는다 (배율이 그대로인 이동이다)
    this.viewTween = null
    this.tweenCheck = false
    this.autoFitFrom = null
    const { k } = this.view
    this.zoomer.translateBy(this.target, dx / k, dy / k)
  }

  private readonly onGestureStart = (event: Event) => {
    // iPad의 손가락 핀치는 d3-zoom이 터치로 받는다
    if (!this.wheelZoom || this.press?.touch) return
    event.preventDefault()
    this.pinch = { ...this.view }
  }

  private readonly onGestureChange = (event: Event) => {
    const from = this.pinch
    if (!from) return
    event.preventDefault()
    const gesture = event as Event & { scale?: number; clientX?: number; clientY?: number }
    const k = pinchScale(from.k, gesture.scale ?? 1, ZOOM_EXTENT[0], ZOOM_EXTENT[1])
    const rect = this.canvas.getBoundingClientRect()
    const point: [number, number] =
      gesture.clientX === undefined || gesture.clientY === undefined
        ? [this.width / 2, this.height / 2]
        : [gesture.clientX - rect.left, gesture.clientY - rect.top]
    this.viewTween = null
    this.tweenCheck = false
    this.autoFitFrom = null
    this.zoomer.scaleTo(this.target, k, point)
  }

  private readonly onGestureEnd = (event: Event) => {
    const from = this.pinch
    if (!from) return
    event.preventDefault()
    this.pinch = null
    // 핀치는 사용자의 확대다. 끝나면 d3-zoom의 휠 확대처럼 확대로 펼치기를 잰다
    const moved = from.x !== this.view.x || from.y !== this.view.y || from.k !== this.view.k
    this.checkZoomExpand(moved)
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
      if (!press.moved && !isTap(p.x - press.x, p.y - press.y, press.touch)) {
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
      const note = hit?.kind === 'node' ? press.node?.node : undefined
      if (note?.kind === 'note' && note.noteId) this.hooks.openNote(note.noteId)
      else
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
      this.hooks.tip(null)
      return
    }
    if (this.tipId !== link.link.id) {
      this.tipId = link.link.id
      this.hooks.tip(this.tipInfo(link))
      // 내용은 다음 렌더에 바뀐다. 그 크기로 한 번 더 놓는다
      requestAnimationFrame(() => this.moveTip())
    }
    this.tip.dataset.open = 'true'
    this.moveTip()
  }

  /** 선 말풍선의 내용: 양 끝의 주제 라벨(노트 단계면 노트 제목도)과 수 (주제색·라벨 설계서 4장·7장) */
  private tipInfo(l: EngineLink): LinkTipInfo {
    const end = (n: EngineNode): TipEnd => {
      const topic =
        n.node.kind === 'note'
          ? (n.parent ?? this.nodes.find((x) => x.node.id === n.node.topicId) ?? null)
          : n
      return {
        topicId: n.node.topicId,
        topicName: topic?.node.name ?? n.node.topicId,
        colorKey: topic?.node.colorKey ?? n.node.colorKey,
        note: n.node.kind === 'note' ? n.node.name : null,
      }
    }
    const link = l.link
    return {
      a: end(l.a),
      b: end(l.b),
      count: link.count,
      confused: link.confusedCount,
      known: link.knownCount,
      lost: link.lostCount,
      pending: link.pendingCount + (link.pendingHidden ?? 0),
    }
  }

  /**
   * 말풍선은 선에서 조금 띄워, 그 선의 양 끝 노드와 이름(노트 단계면 노트가 속한 주제의 것도)과 포인터 바로 아래를 가리지 않는 곳에 둔다.
   * 화면 가장자리에서는 안쪽으로 뒤집는다 (placeTip)
   */
  private moveTip() {
    if (this.tipId === null || !this.pointer || !this.layout) return
    const width = this.tip.offsetWidth
    const height = this.tip.offsetHeight
    const link = this.links.find((l) => l.link.id === this.tipId)
    const obstacles: TipRect[] = []
    let normal: { x: number; y: number } | null = null
    if (link) {
      const ends = new Set<EngineNode>([link.a, link.b])
      for (const n of [link.a, link.b]) if (n.parent) ends.add(n.parent)
      for (const n of ends)
        if (n.appear > 0)
          obstacles.push(...nodeScreenRects(this.ctx, n, this.view, this.layout, this.palette))
      normal = this.normalAt(link, this.world(this.pointer))
    }
    const gap = this.press?.touch ? 28 : 14
    const { x, y } = placeTip(
      this.pointer,
      { width, height },
      { width: this.width, height: this.height },
      obstacles,
      normal,
      gap,
    )
    this.tip.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`
  }

  /** 곡선 위에서 p와 가장 가까운 곳의 법선 (화면에서도 같은 방향이다) */
  private normalAt(l: EngineLink, p: Point): { x: number; y: number } | null {
    const pts = l.points
    let best = 0
    let bestD = Infinity
    for (let i = 0; i <= CURVE_SEGMENTS; i++) {
      const d = (pts[i * 2] - p.x) ** 2 + (pts[i * 2 + 1] - p.y) ** 2
      if (d < bestD) {
        bestD = d
        best = i
      }
    }
    const i0 = Math.max(0, best - 1)
    const i1 = Math.min(CURVE_SEGMENTS, best + 1)
    const tx = pts[i1 * 2] - pts[i0 * 2]
    const ty = pts[i1 * 2 + 1] - pts[i0 * 2 + 1]
    const len = Math.hypot(tx, ty)
    return len > 1e-6 ? { x: -ty / len, y: tx / len } : null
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
  fieldModel,
  onOpenNote,
  onZoomExpand,
  selection,
  onSelect,
  seenAt,
  wheelZoom = true,
  starfield = false,
  sand = false,
  seed = 'capstone',
  onScale,
  className,
  ref,
}: BridgeCanvasProps) {
  const { theme } = useTheme()
  const reduced = useReducedMotion()
  const rootRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const tipRef = useRef<HTMLDivElement>(null)
  const [tipStore] = useState(createTipStore)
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
  const onOpenNoteRef = useRef(onOpenNote)
  const onZoomExpandRef = useRef(onZoomExpand)
  const onScaleRef = useRef(onScale)
  // 들어올 때의 반짝임은 화면에 들어온 순간의 seenAt으로 정한다. 보는 중에 바뀌어도 다시 반짝이지 않는다
  const seenAtRef = useRef(seenAt)
  const latest = useRef({ model, selection, theme, reduced })

  useEffect(() => {
    onSelectRef.current = onSelect
    onOpenNoteRef.current = onOpenNote
    onZoomExpandRef.current = onZoomExpand
    onScaleRef.current = onScale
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
        openNote: (noteId) => onOpenNoteRef.current?.(noteId),
        zoomExpand: (action, topicId) => onZoomExpandRef.current?.(action, topicId),
        view: (x, y, k) => {
          onScaleRef.current?.(k)
          backdropRef.current?.setView(x, y, k)
          starRef.current?.setView(x, y, k)
        },
        scene: (nodes, links, view, quiet) => starRef.current?.setScene(nodes, links, view, quiet),
        tip: (info) => tipStore.set(info),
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
      tipStore.set(null)
    }
    // tipStore는 처음 한 번 만든 그대로다
  }, [tipStore])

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
  // 라이트 테마에서 모래 배경이 자리를 잡으면 유리구슬은 모래 셰이더가 아래 모래를 굴절시켜 그린다.
  // 배경이 셰이더 자리를 준 주제(앞에서부터 MAX_TOPICS개)만 넘긴다. 나머지와 노트는 2D 대체 그림으로 그린다
  const glassModel = fieldModel ?? model
  const fieldGlass = useMemo(
    () =>
      theme === 'light' && stars && star === 'settled'
        ? new Set(
            glassModel.nodes
              .slice(0, MAX_TOPICS)
              .filter((n) => n.kind === 'topic')
              .map((n) => n.id),
          )
        : null,
    [theme, stars, star, glassModel],
  )
  useEffect(() => engineRef.current?.setFieldGlass(fieldGlass), [fieldGlass])

  useImperativeHandle(ref, () => ({
    zoomBy: (factor) => engineRef.current?.zoomBy(factor),
    resetView: () => engineRef.current?.resetView(),
    zoomTo: (scale) => engineRef.current?.zoomTo(scale),
    settleZoom: (moved) => engineRef.current?.settleZoom(moved),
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
            model={fieldModel ?? model}
            seed={seed}
            onReady={onStarReady}
            onFail={onStarFail}
          />
        </Suspense>
      )}
      <canvas ref={canvasRef} className={styles.graph} aria-hidden="true" />
      <div ref={tipRef} className={styles.tooltip} data-open="false" aria-hidden="true">
        <LinkTip store={tipStore} />
      </div>
    </div>
  )
}
