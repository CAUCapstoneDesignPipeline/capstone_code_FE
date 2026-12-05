// 전체 그래프 v2의 WebGL 배경 엔진 (다크 모드 별 무리, 라이트 모드 모래알의 공통 뼈대).
// 렌더러·카메라·프레임 루프·성능 등급 측정·장면 자리(주제·선) 채우기를 맡고, 무엇을 그릴지는 층(FieldLayer)이 정한다.
// 배경이라 입력을 받지 않는다. 확대·이동과 주제 원의 자리, 호버·선택의 밝기는 그래프 엔진이 프레임마다 넘긴다.
// WebGL2를 만들지 못하거나, 컨텍스트를 잃거나, 가장 낮은 성능 등급에서도 느리면 onFail로 알리고 2D 배경에 자리를 넘긴다.
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  PerspectiveCamera,
  SRGBColorSpace,
  Scene,
  WebGLRenderer,
  type Object3D,
} from 'three'
import type { BridgeModel } from './bridges'
import type { Rgb } from './bridgeSprites'
import { cameraFrustum, starCamera, type StarCamera, type StarView } from './starfieldCamera'
import { fieldSlots, type StarfieldInput, type StarTier } from './starfieldModel'
import { initialStarTier, markStarfieldBroken, pointerGravityAvailable } from './starfieldSupport'

/** 그래프 엔진의 노드 (BridgeCanvas의 EngineNode가 그대로 맞는다) */
export interface FieldSceneNode {
  node: { id: string }
  x: number
  y: number
  /** 호버·선택의 밝기 -1 … 1 */
  emph: number
  /** 나타난 정도 0 … 1 */
  appear: number
  /** 그래프가 그린 노드의 모양 (반지름, 몸통의 불투명도, 밝아진 정도). 라이트 모드 유리구슬이 같은 모양으로 그린다 */
  look?: { r: number; alpha: number; lift: number }
}

/** 그래프 엔진의 선. points는 곡선을 고르게 나눈 점 (x, y)의 목록이다 */
export interface FieldSceneLink {
  link: { id: string }
  points: Float32Array
  emph: number
  drawn: number
  presence: number
}

/** 층을 만들 때 엔진이 넘기는 값 */
export interface FieldLayerContext {
  canvas: HTMLCanvasElement
  renderer: WebGLRenderer
  /** 셰이더가 쓰는 주제 자리 (x, y, 밝기, 나타난 정도). 엔진이 프레임마다 채운다 */
  topics: Float32Array
  /** 셰이더가 쓰는 선 자리 (조절점 x, y, 밝기, 그려진 정도와 나타난 정도를 담은 값 packLinkState) */
  links: Float32Array
  /** 셰이더가 쓰는 주제 노드의 모양 (반지름, 몸통의 불투명도, 밝아진 정도, 0). 엔진이 프레임마다 채운다 */
  looks: Float32Array
  /** 이 기기가 그릴 수 있는 가장 큰 점 (px) */
  maxPoint: number
}

/** 층의 목록을 다시 만들 때의 값 */
export interface FieldBuild {
  input: StarfieldInput
  seed: string
  tier: StarTier
  viewport: { width: number; height: number }
}

/** 한 프레임의 값 */
export interface FieldFrame {
  camera: StarCamera
  /** 지난 프레임에서 흐른 시간 (s) */
  dt: number
  /** 엔진이 만들어진 뒤 흐른 시간 (s) */
  clock: number
  /** 들어올 때의 연출이 시작된 뒤 흐른 시간 (s). 아직 장면을 받지 않았으면 0 */
  enter: number
  /** 들어올 때의 연출이 끝났다 */
  entered: boolean
  /** 패널을 읽는 동안 전체를 낮추는 정도 0 … 1 */
  quiet: number
  tier: StarTier
  dpr: number
  width: number
  height: number
  /** 캔버스 안의 포인터 자리 (CSS px). 가리키는 포인터가 없거나 캔버스 밖이면 null */
  pointer: { x: number; y: number } | null
  /** 포인터 기울임 (-1 … 1). 기울임이 꺼진 등급이면 0 */
  tilt: { x: number; y: number }
  /** 마우스 단추를 누르고 있다 (화면을 끌어 옮기는 중) */
  pressed: boolean
}

/** 엔진 위에 얹는 그림의 갈래: 다크 모드의 별 무리, 라이트 모드의 모래알 */
export type FieldKind = 'stars' | 'sand'

/** 엔진 위에 얹는 그림 한 벌 (별 무리, 모래알) */
export interface FieldLayer {
  /** 장면에 넣을 물체 */
  readonly object: Object3D
  /** 바탕색 (sRGB 0 … 255) */
  readonly clear: Rgb
  /** 별·알갱이 목록을 다시 만든다 (모델, 크기, 성능 등급이 바뀌었을 때) */
  build(build: FieldBuild): void
  /** 그리기 직전에 부른다. 셰이더 값을 채우고, 층이 따로 계산할 것을 한다 */
  frame(frame: FieldFrame): void
  /**
   * 테마를 바꿀 때 이 층이 앞 층 위로 겹쳐 나타나는 정도 (0 … 1). 층은 자기 바탕까지 이 만큼만 덮는다.
   * 1이면 바탕을 다 덮는다
   */
  setFade(fade: number): void
  /** 층이 움직이는 중이라 초당 60프레임으로 그려야 하는지 */
  busy(frame: { entered: boolean; pointer: boolean }): boolean
  /** 장면을 다 그린 뒤 부른다. 그린 화면을 읽어 그 위에 더 그릴 층(라이트 모드 유리구슬)이 쓴다 */
  afterRender?(renderer: WebGLRenderer, camera: PerspectiveCamera): void
  dispose(): void
}

/**
 * 선의 그려진 정도(출발 쪽부터 0 → 1)와 나타난 정도(0 → 1)를 float 하나에 담는다. 각각 10비트이고 float32의
 * 가수(24비트) 안이라 셰이더에서 그대로 꺼낼 수 있다 (LINK_STATE_GLSL의 linkDrawn, linkPresence)
 */
export function packLinkState(drawn: number, presence: number): number {
  const q = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 1023)
  return q(drawn) * 1024 + q(presence)
}

export const LINK_STATE_GLSL = /* glsl */ `
float linkDrawn(float w) {
  return floor(w / 1024.0 + 0.5 / 1024.0) / 1023.0;
}
float linkPresence(float w) {
  return (w - floor(w / 1024.0 + 0.5 / 1024.0) * 1024.0) / 1023.0;
}
`

export type FieldLayerFactory = (context: FieldLayerContext) => FieldLayer

/**
 * 개발용 데모의 확인 도구가 켜는 값 (운영 화면은 기본값 그대로다).
 * preserve: 그린 뒤에도 픽셀을 읽을 수 있게 남긴다. tier: 성능 등급을 고정해 등급별 프레임을 잰다 (내리지 않는다).
 * gpu: 배열을 넣으면 프레임마다 GPU 시간을 쌓는다.
 * gpu: 배열을 넣으면 프레임마다 GPU 시간을 쌓는다
 */
export const fieldDebug: {
  preserve: boolean
  tier: StarTier | null
  /** GPU가 한 프레임을 그린 시간 (ms). 배열을 넣으면 timer query로 모은다 */
  gpu: number[] | null
  /** 확인 도구가 장면을 들여다볼 엔진 */
  engine: unknown
  /** 부동소수 렌더 타깃이 없는 기기처럼 군다 (쓸기 자국 없이 그린다) */
  noFloat: boolean
  /** WebGL을 만들지 못하는 기기처럼 군다 (2D 배경으로 돌아간다) */
  failWebgl: boolean
} = { preserve: false, tier: null, gpu: null, engine: null, noFloat: false, failWebgl: false }

const MAX_DPR: Record<StarTier, number> = { high: 2, mid: 2, low: 1.5 }
const LOWER: Record<StarTier, StarTier | null> = { high: 'mid', mid: 'low', low: null }
/** 성능을 재는 프레임 수와, 재기 전에 건너뛰는 프레임 수 (셰이더 준비 등) */
const MEASURE_FRAMES = 30
const MEASURE_SKIP = 6
/** 이보다 느리면 한 등급 내린다 (ms, 프레임 간격의 중앙값). 가장 낮은 등급에서 FAIL_MS보다 느리면 2D로 돌아간다 */
const SLOW_MS = 24
const FAIL_MS = 34
/** 쉬는 동안의 프레임 간격 (ms). 초당 30프레임 */
const IDLE_FRAME_MS = 1000 / 30
/** 입력이 있은 뒤 이만큼은 초당 60프레임으로 그린다 (ms) */
const ACTIVE_LINGER_MS = 700
/** 들어올 때의 연출 길이 (s). 그래프의 선이 답한 순서대로 그려지는 시간과 같다 */
export const ENTER_SECONDS = 1.6
/** 테마를 바꿀 때 두 층이 겹쳐 바뀌는 시간 (ms) */
export const FADE_MS = 600
/** 움직임 줄이기에서 멈춰 그리는 시각 (s). 들어올 때의 연출이 끝난 뒤의 한 장면이다 */
const STILL_CLOCK = 30

/** 화면 전체를 덮는 삼각형 하나 (정점 셰이더가 position.xy를 그대로 클립 좌표로 쓴다) */
export function fullScreen() {
  const geometry = new BufferGeometry()
  geometry.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3),
  )
  return geometry
}

export function fieldInput(model: BridgeModel): StarfieldInput {
  return {
    topics: model.nodes.map((n) => ({
      id: n.id,
      colorKey: n.colorKey,
      noteCount: n.noteCount,
      linkCount: n.linkCount,
      connected: n.connected,
    })),
    // 배경의 흐름은 답한 연결만 만든다. 확인 전 연결만 있는 쌍은 흐르지 않는다
    links: model.links
      .filter((l) => l.count > 0)
      .map((l) => ({
        id: l.id,
        sourceId: l.sourceId,
        targetId: l.targetId,
        count: l.count,
        confusedCount: l.confusedCount,
      })),
  }
}

export class FieldEngine {
  private readonly renderer: WebGLRenderer
  private readonly scene = new Scene()
  private readonly camera = new PerspectiveCamera()
  private readonly factories: Record<FieldKind, FieldLayerFactory>
  private readonly context: FieldLayerContext
  /** 만든 층. 테마를 오갈 때 다시 만들지 않고 쓴다. stale이면 다음에 보일 때 목록을 다시 만든다 */
  private readonly layers = new Map<FieldKind, { layer: FieldLayer; stale: boolean }>()
  private kind: FieldKind
  /** 테마 전환 중이면 앞 층과 시작 시각 */
  private fading: { from: FieldKind; start: number } | null = null
  /** 움직임 줄이기: 멈춘 그림 한 장을 그리고, 바뀔 때만 다시 그린다 */
  private still = false
  private dirty = true
  private readonly observer: ResizeObserver
  private readonly cleanups: (() => void)[] = []
  private readonly topics: Float32Array
  private readonly links: Float32Array
  private readonly looks: Float32Array
  private built = false
  private topicSlots: ReadonlyMap<string, number> = new Map()
  private linkSlots: ReadonlyMap<string, number> = new Map()

  private model: BridgeModel
  private input: StarfieldInput
  private tier: StarTier
  private width = 0
  private height = 0
  private dpr = 1
  private view: StarView = { x: 0, y: 0, k: 1 }
  private quiet = 0
  private readonly tilt = { x: 0, y: 0 }
  private readonly tiltTarget = { x: 0, y: 0 }
  private readonly tiltOn: boolean
  /** 마우스처럼 가리키는 포인터가 있으면 층이 포인터에 반응한다 (터치에서는 끈다) */
  private readonly pointerOn: boolean
  /** 캔버스 안의 포인터 자리 (CSS px). 캔버스 밖이거나 떠났으면 null */
  private pointer: { x: number; y: number } | null = null
  private pressed = false

  private raf = 0
  private clock = 0
  private last = 0
  private lastRender = -Infinity
  private activeUntil = 0
  private enterAt: number | null = null
  private measure: number[] = []
  private skip = MEASURE_SKIP
  private measured = false
  private ready = false
  private destroyed = false

  private readonly canvas: HTMLCanvasElement
  private readonly seed: string
  private readonly onReady: () => void
  private readonly onFail: (reason: string) => void

  constructor(
    canvas: HTMLCanvasElement,
    model: BridgeModel,
    seed: string,
    kind: FieldKind,
    factories: Record<FieldKind, FieldLayerFactory>,
    slots: { topics: number; links: number },
    onReady: () => void,
    onFail: (reason: string) => void,
  ) {
    this.canvas = canvas
    this.seed = seed
    this.onReady = onReady
    this.onFail = onFail
    this.kind = kind
    this.factories = factories
    this.model = model
    this.input = fieldInput(model)
    this.tier = fieldDebug.tier ?? initialStarTier()
    this.tiltOn = this.tier === 'high'
    this.pointerOn = pointerGravityAvailable()
    this.topics = new Float32Array(slots.topics * 4)
    this.links = new Float32Array(slots.links * 4)
    this.looks = new Float32Array(slots.topics * 4)

    // WebGL2가 없으면 three.js가 여기서 던진다. 부른 쪽이 잡아 2D로 돌아간다
    if (fieldDebug.failWebgl) throw new Error('webgl (개발용 데모가 실패를 흉내 냄)')
    this.renderer = new WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: fieldDebug.preserve,
    })
    const gl = this.renderer.getContext()
    const range = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE) as Float32Array | null
    this.context = {
      canvas,
      renderer: this.renderer,
      topics: this.topics,
      links: this.links,
      looks: this.looks,
      maxPoint: range ? range[1] : 64,
    }
    this.scene.add(this.ensure(kind).object)
    this.setClear(this.layer.clear)
    this.camera.matrixAutoUpdate = true

    this.listen(canvas, 'webglcontextlost', (event) => {
      event.preventDefault()
      this.fail('context-lost')
    })
    this.listen(document, 'visibilitychange', () => {
      if (!document.hidden) this.schedule()
    })
    if (this.tiltOn || this.pointerOn) {
      this.listen(window, 'pointermove', (event) => this.onPointer(event as PointerEvent))
      this.listen(window, 'pointerdown', (event) => this.onPointer(event as PointerEvent))
      this.listen(window, 'pointerup', (event) => this.onPointer(event as PointerEvent))
      this.listen(document.documentElement, 'pointerleave', () => {
        this.tiltTarget.x = 0
        this.tiltTarget.y = 0
        this.pointer = null
        this.schedule()
      })
    }

    this.observer = new ResizeObserver(() => this.resize())
    this.observer.observe(canvas)
    this.resize()
    // 화면 배율만 바뀌면(다른 모니터로 옮김, 브라우저 확대) ResizeObserver가 알리지 않는다
    this.watchDpr()
    this.schedule()
    if (fieldDebug.preserve || fieldDebug.gpu) fieldDebug.engine = this
  }

  /** 지금 보이는 층 */
  private get layer(): FieldLayer {
    return this.ensure(this.kind)
  }

  private ensure(kind: FieldKind): FieldLayer {
    let entry = this.layers.get(kind)
    if (!entry) {
      entry = { layer: this.factories[kind](this.context), stale: true }
      this.layers.set(kind, entry)
    }
    return entry.layer
  }

  /** 바탕은 CSS 토큰(sRGB) 그대로. 셰이더의 색도 sRGB 값을 그대로 내보낸다 */
  private setClear(clear: Rgb) {
    this.renderer.setClearColor(
      new Color().setRGB(clear[0] / 255, clear[1] / 255, clear[2] / 255, SRGBColorSpace),
      1,
    )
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

  private listen(target: EventTarget, type: string, handler: (event: Event) => void) {
    target.addEventListener(type, handler, { passive: type !== 'webglcontextlost' })
    this.cleanups.push(() => target.removeEventListener(type, handler))
  }

  destroy() {
    if (this.destroyed) return
    this.destroyed = true
    if (this.raf) cancelAnimationFrame(this.raf)
    this.observer.disconnect()
    for (const off of this.cleanups) off()
    for (const { layer } of this.layers.values()) layer.dispose()
    this.renderer.dispose()
    // 테마를 오가며 컨텍스트가 쌓이지 않게 바로 돌려준다 (contextlost 리스너는 이미 뗐다)
    this.renderer.forceContextLoss()
  }

  private fail(reason: string) {
    if (this.destroyed) return
    markStarfieldBroken()
    this.destroy()
    this.onFail(reason)
  }

  // ── 바깥에서 오는 값 ──────────────────────────────────────────────

  setModel(model: BridgeModel) {
    if (model === this.model) return
    this.model = model
    this.input = fieldInput(model)
    this.rebuild()
    this.wake()
  }

  /**
   * 그릴 층을 바꾼다 (테마 전환). 렌더러와 컨텍스트는 그대로 두고 새 층을 앞 층 위로 FADE_MS 동안 겹쳐 올린다.
   * 움직임 줄이기에서는 겹치지 않고 바로 바꾼다
   */
  setKind(kind: FieldKind) {
    if (kind === this.kind || this.destroyed) return
    const from = this.kind
    const incoming = this.ensure(kind)
    // 전환 중에 다시 바꾸면 겹치던 앞 층을 내린다
    if (this.fading && this.fading.from !== kind) {
      this.scene.remove(this.ensure(this.fading.from).object)
    }
    this.kind = kind
    if (this.width > 0 && this.layers.get(kind)?.stale) this.buildLayer(kind)
    const outgoing = this.ensure(from)
    outgoing.object.renderOrder = 0
    incoming.object.renderOrder = 1
    if (!incoming.object.parent) this.scene.add(incoming.object)
    if (this.still) {
      this.scene.remove(outgoing.object)
      incoming.setFade(1)
      this.setClear(incoming.clear)
      this.fading = null
    } else {
      incoming.setFade(0)
      this.setClear(outgoing.clear)
      this.fading = { from, start: performance.now() }
    }
    this.wake()
  }

  /** 움직임 줄이기를 켜고 끈다 */
  setStill(still: boolean) {
    if (still === this.still) return
    this.still = still
    this.dirty = true
    if (still && this.fading) this.finishFade()
    this.schedule()
  }

  setView(view: StarView) {
    this.view = view
    this.wake()
  }

  setScene(
    nodes: readonly FieldSceneNode[],
    links: readonly FieldSceneLink[],
    view: StarView,
    quiet: number,
  ) {
    if (this.destroyed) return
    this.view = view
    this.quiet = quiet
    const topics = this.topics
    // 장면에 없는 주제·선은 층에서 숨긴다 (presence 0)
    for (let i = 3; i < topics.length; i += 4) topics[i] = 0
    this.looks.fill(0)
    for (const n of nodes) {
      const slot = this.topicSlots.get(n.node.id)
      if (slot === undefined) continue
      topics[slot * 4] = n.x
      topics[slot * 4 + 1] = n.y
      topics[slot * 4 + 2] = n.emph
      topics[slot * 4 + 3] = n.appear
      if (n.look && n.appear > 0) {
        this.looks[slot * 4] = n.look.r
        this.looks[slot * 4 + 1] = n.look.alpha
        this.looks[slot * 4 + 2] = n.look.lift
      }
    }
    const out = this.links
    for (let i = 3; i < out.length; i += 4) out[i] = 0
    for (const l of links) {
      const slot = this.linkSlots.get(l.link.id)
      if (slot === undefined) continue
      // 2차 곡선의 조절점 = 2·P(0.5) − (시작 + 끝)/2
      const p = l.points
      const last = p.length - 2
      const mid = Math.round(last / 4) * 2
      out[slot * 4] = 2 * p[mid] - (p[0] + p[last]) / 2
      out[slot * 4 + 1] = 2 * p[mid + 1] - (p[1] + p[last + 1]) / 2
      out[slot * 4 + 2] = l.emph
      out[slot * 4 + 3] = packLinkState(l.drawn, l.presence)
    }
    if (this.enterAt === null) this.enterAt = this.clock
    this.dirty = true
    // 그래프가 그린 프레임과 같은 프레임에 그려 층이 주제 원에서 늦게 따라오지 않게 한다
    const now = performance.now()
    if (now - this.lastRender > 6) this.step(now)
  }

  // ── 크기와 목록 ──────────────────────────────────────────────────

  private resize() {
    const rect = this.canvas.getBoundingClientRect()
    const width = Math.round(rect.width)
    const height = Math.round(rect.height)
    const dpr = Math.min(MAX_DPR[this.tier], window.devicePixelRatio || 1)
    if (width === this.width && height === this.height && dpr === this.dpr) return
    const sized = width !== this.width || height !== this.height
    this.width = width
    this.height = height
    this.dpr = dpr
    if (width === 0 || height === 0) return
    this.renderer.setPixelRatio(dpr)
    this.renderer.setSize(width, height, false)
    if (sized || !this.built) this.rebuild()
    this.wake()
  }

  private rebuild() {
    if (this.width === 0 || this.height === 0) return
    const slots = fieldSlots(this.input)
    this.topicSlots = slots.topicSlots
    this.linkSlots = slots.linkSlots
    // 보이는 층만 다시 만들고, 숨은 층은 다음에 보일 때 만든다 (그 테마의 색 토큰을 읽을 수 있을 때)
    for (const entry of this.layers.values()) entry.stale = true
    this.buildLayer(this.kind)
    if (this.fading) this.buildLayer(this.fading.from)
    this.built = true
  }

  private buildLayer(kind: FieldKind) {
    const entry = this.layers.get(kind)
    if (!entry) return
    entry.layer.build({
      input: this.input,
      seed: this.seed,
      tier: this.tier,
      viewport: { width: this.width, height: this.height },
    })
    entry.stale = false
  }

  private finishFade() {
    if (!this.fading) return
    const from = this.ensure(this.fading.from)
    this.scene.remove(from.object)
    from.setFade(1)
    this.layer.setFade(1)
    this.setClear(this.layer.clear)
    this.fading = null
  }

  // ── 프레임 루프 ──────────────────────────────────────────────────

  private wake() {
    this.activeUntil = performance.now() + ACTIVE_LINGER_MS
    this.dirty = true
    this.schedule()
  }

  private schedule() {
    if (this.raf || this.destroyed || document.hidden) return
    this.raf = requestAnimationFrame(this.frame)
  }

  private readonly frame = (now: number) => {
    this.raf = 0
    if (this.destroyed || document.hidden) {
      // 가려지면 멈춘다. 돌아올 때 시간이 튀지 않게 마지막 시각을 지운다
      this.last = 0
      return
    }
    if (this.still) {
      // 멈춘 그림: 바뀐 것이 있을 때만 한 번 그리고 루프를 쉰다
      if (this.dirty) this.step(now)
      return
    }
    const tilting =
      Math.abs(this.tiltTarget.x - this.tilt.x) > 0.002 ||
      Math.abs(this.tiltTarget.y - this.tilt.y) > 0.002
    const entering = this.enterAt === null || this.clock - this.enterAt < ENTER_SECONDS
    const busy = this.layer.busy({ entered: !entering, pointer: this.pointer !== null })
    const active =
      now < this.activeUntil ||
      tilting ||
      entering ||
      busy ||
      !this.measured ||
      this.fading !== null
    if (active || now - this.lastRender >= IDLE_FRAME_MS - 3) this.step(now)
    this.schedule()
  }

  private step(now: number) {
    if (this.width === 0 || this.height === 0 || !this.built) return
    // 그래프 프레임(performance.now)과 이 루프(rAF 시각)에서 모두 부르므로 시각이 거꾸로 올 수 있다
    const still = this.still
    this.dirty = false
    const dt = still ? 0 : this.last ? Math.max(0, Math.min(100, now - this.last)) : 16
    if (this.last && !this.measured && !still) this.sample(now - this.last)
    if (this.destroyed) return
    this.last = Math.max(this.last, now)
    this.clock += dt / 1000

    const ease = 1 - Math.exp(-dt / 220)
    this.tilt.x += (this.tiltTarget.x - this.tilt.x) * ease
    this.tilt.y += (this.tiltTarget.y - this.tilt.y) * ease
    const tilt = still ? { x: 0, y: 0 } : this.tilt

    const camera = starCamera(this.view, { width: this.width, height: this.height }, tilt)
    const f = cameraFrustum(camera)
    this.camera.position.set(f.position[0], f.position[1], f.position[2])
    this.camera.projectionMatrix.makePerspective(f.left, f.right, f.top, f.bottom, f.near, f.far)
    this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert()

    const frame: FieldFrame = {
      camera,
      dt: dt / 1000,
      clock: still ? STILL_CLOCK : this.clock,
      enter: still ? STILL_CLOCK : this.enterAt === null ? 0 : this.clock - this.enterAt,
      entered: still || (this.enterAt !== null && this.clock - this.enterAt >= ENTER_SECONDS),
      quiet: this.quiet,
      tier: this.tier,
      dpr: this.dpr,
      width: this.width,
      height: this.height,
      pointer: still ? null : this.pointer,
      tilt,
      pressed: this.pressed,
    }
    if (this.fading) {
      // 테마 전환: 앞 층을 그대로 그리고, 새 층을 그 위로 겹쳐 올린다
      const t = Math.min(1, (now - this.fading.start) / FADE_MS)
      this.ensure(this.fading.from).frame(frame)
      this.layer.setFade(t * t * (3 - 2 * t))
      if (t >= 1) this.finishFade()
    }
    this.layer.frame(frame)
    if (fieldDebug.gpu) this.timeGpu()
    else this.draw()
    this.lastRender = now
    // 개발용 확인 도구가 그린 프레임의 확대·이동을 읽는다
    if (fieldDebug.preserve)
      this.canvas.dataset.view = `${this.view.x},${this.view.y},${this.view.k}`

    if (!this.ready) {
      this.ready = true
      this.onReady()
    }
  }

  /** 장면을 그리고, 그린 화면 위에 더 그리는 층(유리구슬)을 그린다. 테마 전환 중이면 두 층 모두 */
  private draw() {
    this.renderer.render(this.scene, this.camera)
    if (this.fading) this.ensure(this.fading.from).afterRender?.(this.renderer, this.camera)
    this.layer.afterRender?.(this.renderer, this.camera)
  }

  private readonly queries: WebGLQuery[] = []

  /** 개발용: GPU 시간을 timer query로 재며 그린다. 결과는 몇 프레임 뒤에 나오므로 지난 질의를 거둔다 */
  private timeGpu() {
    const gl = this.renderer.getContext() as WebGL2RenderingContext
    const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as {
      TIME_ELAPSED_EXT: number
      GPU_DISJOINT_EXT: number
    } | null
    if (!ext) {
      this.draw()
      return
    }
    while (this.queries.length > 0) {
      const query = this.queries[0]
      if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) break
      this.queries.shift()
      const ns = gl.getQueryParameter(query, gl.QUERY_RESULT) as number
      if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) fieldDebug.gpu?.push(ns / 1e6)
      gl.deleteQuery(query)
    }
    const query = gl.createQuery()!
    gl.beginQuery(ext.TIME_ELAPSED_EXT, query)
    this.draw()
    gl.endQuery(ext.TIME_ELAPSED_EXT)
    this.queries.push(query)
  }

  /** 처음 프레임들의 간격으로 성능 등급을 정한다. 느리면 목록을 줄이고, 가장 낮은 등급에서도 느리면 2D로 돌아간다 */
  private sample(interval: number) {
    if (this.skip > 0) {
      this.skip -= 1
      return
    }
    this.measure.push(interval)
    if (this.measure.length < MEASURE_FRAMES) return
    const sorted = [...this.measure].sort((a, b) => a - b)
    const median = sorted[Math.floor(sorted.length / 2)]
    this.measure = []
    this.skip = MEASURE_SKIP
    const lower = fieldDebug.tier ? null : LOWER[this.tier]
    if (median > SLOW_MS && lower) {
      this.tier = lower
      this.width = 0
      this.resize()
      return
    }
    if (median > FAIL_MS && !lower && !fieldDebug.tier) {
      this.fail('slow')
      return
    }
    this.measured = true
    this.canvas.dataset.tier = this.tier
  }

  private onPointer(event: PointerEvent) {
    if (event.pointerType === 'touch') return
    this.pressed = event.buttons !== 0
    const rect = this.canvas.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return
    const x = event.clientX - rect.left
    const y = event.clientY - rect.top
    if (this.tiltOn) {
      this.tiltTarget.x = Math.max(-1, Math.min(1, (x / rect.width) * 2 - 1))
      this.tiltTarget.y = Math.max(-1, Math.min(1, (y / rect.height) * 2 - 1))
    }
    if (this.pointerOn) {
      const inside = x >= 0 && y >= 0 && x <= rect.width && y <= rect.height
      this.pointer = inside ? { x, y } : null
    }
    this.schedule()
  }
}
