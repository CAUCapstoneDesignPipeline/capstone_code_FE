// 전체 그래프 v2의 다크 모드 배경: WebGL 3D 별 무리 (3D 별 무리 적용계획 4장).
// BridgeCanvas가 다크 모드이고 기능 플래그 graph_v2_starfield가 켜져 있을 때만 따로 불러온다 (three.js가 이 묶음에만 들어간다).
// 배경이라 입력을 받지 않는다. 확대·이동과 주제 원의 자리, 호버·선택의 밝기는 그래프 엔진이 프레임마다 넘긴다.
// WebGL2를 만들지 못하거나, 컨텍스트를 잃거나, 가장 낮은 성능 등급에서도 느리면 onFail로 알리고 2D 배경에 자리를 넘긴다.
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  CustomBlending,
  DynamicDrawUsage,
  OneFactor,
  PerspectiveCamera,
  Points,
  SRGBColorSpace,
  Scene,
  ShaderMaterial,
  WebGLRenderer,
} from 'three'
import styles from './BridgeCanvas.module.css'
import type { BridgeModel } from './bridges'
import { bridgePalette, topicRgb } from './bridgeSprites'
import { cameraFrustum, projectStar, starCamera, type StarView } from './starfieldCamera'
import { gravityTuning, stepGravity, type StarGravity } from './starfieldGravity'
import {
  MAX_LINKS,
  MAX_TOPICS,
  STAR_KIND,
  buildStarfield,
  type StarfieldInput,
  type StarTier,
} from './starfieldModel'
import { STAR_FRAGMENT, STAR_VERTEX } from './starfieldShaders'
import { initialStarTier, markStarfieldBroken, pointerGravityAvailable } from './starfieldSupport'

/** 그래프 엔진의 노드 (BridgeCanvas의 EngineNode가 그대로 맞는다) */
export interface StarSceneNode {
  node: { id: string }
  x: number
  y: number
  /** 호버·선택의 밝기 -1 … 1 */
  emph: number
  /** 나타난 정도 0 … 1 */
  appear: number
}

/** 그래프 엔진의 선. points는 곡선을 고르게 나눈 점 (x, y)의 목록이다 */
export interface StarSceneLink {
  link: { id: string }
  points: Float32Array
  emph: number
  drawn: number
  presence: number
}

export interface BridgeStarfieldHandle {
  /** BridgeBackdrop과 같은 계약: 그래프의 확대·이동 (d3-zoom의 x, y, k) */
  setView: (x: number, y: number, k: number) => void
  /** 그래프가 그린 프레임의 노드·선 상태. 받으면 바로 같은 프레임에 그린다 */
  setScene: (
    nodes: readonly StarSceneNode[],
    links: readonly StarSceneLink[],
    view: StarView,
    quiet: number,
  ) => void
}

export interface BridgeStarfieldProps {
  model: BridgeModel
  /** 별 배치의 씨앗 (사용자 id) */
  seed: string
  /** 첫 프레임을 그렸다 */
  onReady: () => void
  /** 별 무리를 쓸 수 없다. 2D 배경으로 돌아간다 */
  onFail: (reason: string) => void
  ref?: Ref<BridgeStarfieldHandle>
}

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
const ENTER_SECONDS = 1.6

function starInput(model: BridgeModel): StarfieldInput {
  return {
    topics: model.nodes.map((n) => ({
      id: n.id,
      colorKey: n.colorKey,
      noteCount: n.noteCount,
      connected: n.connected,
    })),
    links: model.links.map((l) => ({
      id: l.id,
      sourceId: l.sourceId,
      targetId: l.targetId,
      count: l.count,
      confusedCount: l.confusedCount,
    })),
  }
}

class StarEngine {
  private readonly renderer: WebGLRenderer
  private readonly scene = new Scene()
  private readonly camera = new PerspectiveCamera()
  private readonly material: ShaderMaterial
  private readonly points: Points
  private readonly observer: ResizeObserver
  private readonly cleanups: (() => void)[] = []
  private readonly topics = new Float32Array(MAX_TOPICS * 4)
  private readonly links = new Float32Array(MAX_LINKS * 4)
  private geometry: BufferGeometry | null = null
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
  /** 마우스처럼 가리키는 포인터가 있으면 먼 별이 포인터 쪽으로 끌린다 (터치에서는 끈다) */
  private readonly gravityOn: boolean
  private gravity: StarGravity | null = null
  private gravityHomes = new Float32Array(0)
  private gravityMass = new Float32Array(0)
  private gravityWeights = new Float32Array(0)
  /** 포인터 중력을 받는 구간(먼 별·성단·빛 안개)의 자리·갈래·공전 */
  private pullPositions: Float32Array = new Float32Array(0)
  private pullRefs: Float32Array = new Float32Array(0)
  private pullMotion: Float32Array = new Float32Array(0)
  private offsetAttr: BufferAttribute | null = null
  private gravityMoving = false
  /** 캔버스 안의 포인터 자리 (CSS px). 캔버스 밖이거나 떠났으면 null */
  private pointer: { x: number; y: number } | null = null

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
    onReady: () => void,
    onFail: (reason: string) => void,
  ) {
    this.canvas = canvas
    this.seed = seed
    this.onReady = onReady
    this.onFail = onFail
    this.model = model
    this.input = starInput(model)
    this.tier = initialStarTier()
    this.tiltOn = this.tier === 'high'
    this.gravityOn = pointerGravityAvailable()

    // WebGL2가 없으면 three.js가 여기서 던진다. 부른 쪽이 잡아 2D로 돌아간다
    this.renderer = new WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
    })
    const palette = bridgePalette('dark')
    // 바탕은 CSS 토큰(sRGB) 그대로. 셰이더의 별 색도 sRGB 값을 그대로 내보낸다
    this.renderer.setClearColor(
      new Color().setRGB(
        palette.canvas[0] / 255,
        palette.canvas[1] / 255,
        palette.canvas[2] / 255,
        SRGBColorSpace,
      ),
      1,
    )
    const range = this.renderer
      .getContext()
      .getParameter(this.renderer.getContext().ALIASED_POINT_SIZE_RANGE) as Float32Array | null
    this.material = new ShaderMaterial({
      vertexShader: STAR_VERTEX,
      fragmentShader: STAR_FRAGMENT,
      uniforms: {
        uTopics: { value: this.topics },
        uLinks: { value: this.links },
        uEye: { value: [0, 0, 1] },
        uFocal: { value: 1 },
        uTime: { value: 0 },
        uEnter: { value: 0 },
        uDim: { value: 0 },
        uTwinkle: { value: 1 },
        uDpr: { value: 1 },
        uMaxPoint: { value: range ? range[1] : 64 },
        uViewport: { value: [1, 1] },
      },
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneFactor,
    })
    this.points = new Points(new BufferGeometry(), this.material)
    this.points.frustumCulled = false
    this.scene.add(this.points)
    this.camera.matrixAutoUpdate = true

    this.listen(canvas, 'webglcontextlost', (event) => {
      event.preventDefault()
      this.fail('context-lost')
    })
    this.listen(document, 'visibilitychange', () => {
      if (!document.hidden) this.schedule()
    })
    if (this.tiltOn || this.gravityOn) {
      this.listen(window, 'pointermove', (event) => this.onPointer(event as PointerEvent))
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
    this.schedule()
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
    this.geometry?.dispose()
    this.material.dispose()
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
    this.input = starInput(model)
    this.rebuild()
    this.wake()
  }

  setView(view: StarView) {
    this.view = view
    this.wake()
  }

  setScene(
    nodes: readonly StarSceneNode[],
    links: readonly StarSceneLink[],
    view: StarView,
    quiet: number,
  ) {
    if (this.destroyed) return
    this.view = view
    this.quiet = quiet
    const topics = this.topics
    // 장면에 없는 주제·선은 성단·흐름을 숨긴다 (presence 0)
    for (let i = 3; i < topics.length; i += 4) topics[i] = 0
    for (const n of nodes) {
      const slot = this.topicSlots.get(n.node.id)
      if (slot === undefined) continue
      topics[slot * 4] = n.x
      topics[slot * 4 + 1] = n.y
      topics[slot * 4 + 2] = n.emph
      topics[slot * 4 + 3] = n.appear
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
      out[slot * 4 + 3] = l.drawn * l.presence
    }
    if (this.enterAt === null) this.enterAt = this.clock
    // 그래프가 그린 프레임과 같은 프레임에 그려 성단이 주제 원에서 늦게 따라오지 않게 한다
    const now = performance.now()
    if (now - this.lastRender > 6) this.step(now)
  }

  // ── 크기와 별 목록 ────────────────────────────────────────────────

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
    if (sized || !this.geometry) this.rebuild()
    this.wake()
  }

  private rebuild() {
    if (this.width === 0 || this.height === 0) return
    const field = buildStarfield(this.input, {
      seed: this.seed,
      tier: this.tier,
      viewport: { width: this.width, height: this.height },
      color: (key) => topicRgb(key, 'dark'),
      ink: bridgePalette('dark').ink,
    })
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(field.position, 3))
    geometry.setAttribute('aRef', new BufferAttribute(field.ref, 4))
    geometry.setAttribute('aLook', new BufferAttribute(field.look, 4))
    geometry.setAttribute('aColor', new BufferAttribute(field.color, 3))
    geometry.setAttribute('aColor2', new BufferAttribute(field.color2, 3))
    geometry.setAttribute('aMotion', new BufferAttribute(field.motion, 2))
    // 포인터 중력: 끌리는 별(먼 별·성단)은 목록의 앞쪽에 모여 있어 그 구간만 고쳐 올린다
    const offsets = new Float32Array(field.count * 2)
    const offsetAttr = new BufferAttribute(offsets, 2).setUsage(DynamicDrawUsage)
    geometry.setAttribute('aOffset', offsetAttr)
    this.offsetAttr = offsetAttr
    const n = field.pullCount
    this.gravity = {
      count: n,
      offset: offsets.subarray(0, n * 2),
      velocity: new Float32Array(n * 2),
    }
    this.gravityHomes = new Float32Array(n * 2)
    this.gravityWeights = new Float32Array(n)
    this.gravityMass = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      // 별마다 끌리는 정도를 조금씩 달리해 한 덩어리로 움직이지 않게 한다
      const phase = field.look[i * 4 + 2]
      const kind = field.ref[i * 4]
      // 빛 안개는 끌리지 않는다 (0). 성단 별의 몫(clusterPull)은 프레임마다 곱한다
      const pulls = kind === STAR_KIND.far || kind === STAR_KIND.cluster
      this.gravityMass[i] = pulls ? 0.7 + 0.6 * ((phase * 3.7) % 1) : 0
    }
    this.pullPositions = field.position.subarray(0, n * 3)
    this.pullRefs = field.ref.subarray(0, n * 4)
    this.pullMotion = field.motion.subarray(0, n * 2)
    this.gravityMoving = false
    this.geometry?.dispose()
    this.geometry = geometry
    this.points.geometry = geometry
    this.topicSlots = field.topicSlots
    this.linkSlots = field.linkSlots
  }

  // ── 프레임 루프 ──────────────────────────────────────────────────

  private wake() {
    this.activeUntil = performance.now() + ACTIVE_LINGER_MS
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
    const tilting =
      Math.abs(this.tiltTarget.x - this.tilt.x) > 0.002 ||
      Math.abs(this.tiltTarget.y - this.tilt.y) > 0.002
    const entering = this.enterAt === null || this.clock - this.enterAt < ENTER_SECONDS
    const pulling = this.gravityMoving || (this.pointer !== null && this.gravity !== null)
    const active = now < this.activeUntil || tilting || entering || pulling || !this.measured
    if (active || now - this.lastRender >= IDLE_FRAME_MS - 3) this.step(now)
    this.schedule()
  }

  private step(now: number) {
    if (this.width === 0 || this.height === 0 || !this.geometry) return
    // 그래프 프레임(performance.now)과 이 루프(rAF 시각)에서 모두 부르므로 시각이 거꾸로 올 수 있다
    const dt = this.last ? Math.max(0, Math.min(100, now - this.last)) : 16
    if (this.last && !this.measured) this.sample(now - this.last)
    if (this.destroyed) return
    this.last = Math.max(this.last, now)
    this.clock += dt / 1000

    const ease = 1 - Math.exp(-dt / 220)
    this.tilt.x += (this.tiltTarget.x - this.tilt.x) * ease
    this.tilt.y += (this.tiltTarget.y - this.tilt.y) * ease

    const camera = starCamera(this.view, { width: this.width, height: this.height }, this.tilt)
    const f = cameraFrustum(camera)
    this.camera.position.set(f.position[0], f.position[1], f.position[2])
    this.camera.projectionMatrix.makePerspective(f.left, f.right, f.top, f.bottom, f.near, f.far)
    this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert()

    const entered = this.enterAt !== null && this.clock - this.enterAt >= ENTER_SECONDS
    if (entered) this.pull(camera, dt / 1000)

    const u = this.material.uniforms
    u.uViewport.value = [this.width, this.height]
    u.uEye.value = [camera.eyeX, camera.eyeY, camera.eyeZ]
    u.uFocal.value = camera.focal
    u.uTime.value = this.clock
    u.uEnter.value = this.enterAt === null ? 0 : this.clock - this.enterAt
    u.uDim.value = this.quiet
    u.uTwinkle.value = this.tier === 'low' ? 0 : 1
    u.uDpr.value = this.dpr
    this.renderer.render(this.scene, this.camera)
    this.lastRender = now

    if (!this.ready) {
      this.ready = true
      this.onReady()
    }
  }

  /**
   * 먼 별과 주제 성단의 별을 포인터 쪽으로 끌고, 포인터가 없으면 제자리로 돌려보낸다. 움직이는 동안만 계산하고 올린다.
   * 성단 별의 제자리는 셰이더와 같은 계산(주제의 지금 자리 + 공전한 자리)으로 구한다
   */
  private pull(camera: ReturnType<typeof starCamera>, dt: number) {
    const gravity = this.gravity
    const attr = this.offsetAttr
    if (!gravity || !attr || gravity.count === 0) return
    if (!this.pointer && !this.gravityMoving) return
    const homes = this.gravityHomes
    const weights = this.gravityWeights
    const pos = this.pullPositions
    const refs = this.pullRefs
    const motion = this.pullMotion
    const topics = this.topics
    const mass = this.gravityMass
    for (let i = 0; i < gravity.count; i++) {
      if (mass[i] === 0) {
        // 빛 안개는 끌리지 않는다 (용수철만 받아 제자리에 머문다)
        weights[i] = 0
        continue
      }
      let x = pos[i * 3]
      let y = pos[i * 3 + 1]
      let z = pos[i * 3 + 2]
      // 끌리는 몫: 성단 별은 clusterPull배, 아직 나타나지 않은 주제의 성단은 0
      let share = 1
      if (refs[i * 4] === STAR_KIND.cluster) {
        share = gravityTuning.clusterPull
        const slot = refs[i * 4 + 1] * 4
        const a = this.clock * motion[i * 2]
        const c = Math.cos(a)
        const sn = Math.sin(a)
        const oz = z / 1.6
        x = topics[slot] + x * c - oz * sn
        y = topics[slot + 1] + y
        z = (pos[i * 3] * sn + oz * c) * 1.6
        share *= topics[slot + 3]
      }
      const p = projectStar(camera, x, y, z)
      homes[i * 2] = p.x
      homes[i * 2 + 1] = p.y
      // 가까운 별일수록 많이 끌린다
      weights[i] = mass[i] * share * Math.max(0.45, Math.min(1.3, p.scale))
    }
    this.gravityMoving = stepGravity(gravity, homes, weights, this.pointer, dt)
    // 개발용 데모와 확인을 위한 수치: 가장 많이 끌려간 거리 (px)
    let most = 0
    const off = gravity.offset
    for (let i = 0; i < off.length; i += 2) most = Math.max(most, Math.hypot(off[i], off[i + 1]))
    this.canvas.dataset.pull = most.toFixed(1)
    attr.clearUpdateRanges()
    attr.addUpdateRange(0, gravity.count * 2)
    attr.needsUpdate = true
  }

  /** 처음 프레임들의 간격으로 성능 등급을 정한다. 느리면 별을 줄이고, 가장 낮은 등급에서도 느리면 2D로 돌아간다 */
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
    const lower = LOWER[this.tier]
    if (median > SLOW_MS && lower) {
      this.tier = lower
      this.width = 0
      this.resize()
      return
    }
    if (median > FAIL_MS && !lower) {
      this.fail('slow')
      return
    }
    this.measured = true
    this.canvas.dataset.tier = this.tier
  }

  private onPointer(event: PointerEvent) {
    if (event.pointerType === 'touch') return
    const rect = this.canvas.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return
    const x = event.clientX - rect.left
    const y = event.clientY - rect.top
    if (this.tiltOn) {
      this.tiltTarget.x = Math.max(-1, Math.min(1, (x / rect.width) * 2 - 1))
      this.tiltTarget.y = Math.max(-1, Math.min(1, (y / rect.height) * 2 - 1))
    }
    if (this.gravityOn) {
      const inside = x >= 0 && y >= 0 && x <= rect.width && y <= rect.height
      this.pointer = inside ? { x, y } : null
    }
    this.schedule()
  }
}

/** lazy로 불러오는 별 무리 배경. 실패하면 onFail만 부르고 아무것도 그리지 않는다 */
export default function BridgeStarfield({
  model,
  seed,
  onReady,
  onFail,
  ref,
}: BridgeStarfieldProps) {
  const layerRef = useRef<HTMLDivElement>(null)
  const engineRef = useRef<StarEngine | null>(null)
  const [ready, setReady] = useState(false)
  const latest = useRef({ model, onReady, onFail })

  useEffect(() => {
    latest.current = { model, onReady, onFail }
  })

  useEffect(() => {
    const layer = layerRef.current
    if (!layer) return
    // 엔진마다 새 캔버스를 쓴다. 지운 엔진은 컨텍스트를 돌려주므로 같은 캔버스를 다시 쓸 수 없다 (StrictMode의 두 번 붙이기 등)
    const canvas = document.createElement('canvas')
    canvas.className = styles.starfield
    layer.prepend(canvas)
    let engine: StarEngine
    try {
      engine = new StarEngine(
        canvas,
        latest.current.model,
        seed,
        () => {
          setReady(true)
          latest.current.onReady()
        },
        (reason) => latest.current.onFail(reason),
      )
    } catch {
      canvas.remove()
      markStarfieldBroken()
      latest.current.onFail('webgl')
      return
    }
    engineRef.current = engine
    return () => {
      engineRef.current = null
      engine.destroy()
      canvas.remove()
    }
  }, [seed])

  useEffect(() => engineRef.current?.setModel(model), [model])

  useImperativeHandle(ref, () => ({
    setView: (x, y, k) => engineRef.current?.setView({ x, y, k }),
    setScene: (nodes, links, view, quiet) => engineRef.current?.setScene(nodes, links, view, quiet),
  }))

  return (
    <div ref={layerRef} className={styles.starLayer} data-ready={ready} aria-hidden="true">
      <div className={styles.starVignette} />
    </div>
  )
}
