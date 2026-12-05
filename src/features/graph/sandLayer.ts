// 라이트 모드의 모래알 층. FieldEngine 위에서 둔덕의 몸과 알갱이를 그린다.
// 별 무리와 달리 빛을 더하지 않고 미리 곱한 색을 겹쳐 올린다 (over). 깊이 테스트가 없어 그리는 순서가 가리는 순서다.
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  CustomBlending,
  DoubleSide,
  Group,
  HalfFloatType,
  LinearFilter,
  Mesh,
  NoBlending,
  OneFactor,
  OneMinusSrcAlphaFactor,
  OrthographicCamera,
  Points,
  RGFormat,
  RepeatWrapping,
  Scene,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
  type Camera,
  type WebGLRenderer,
} from 'three'
import { bridgePalette, fromOklch, mix, toOklch, topicRgb, type Rgb } from './bridgeSprites'
import {
  fieldDebug,
  fullScreen,
  type FieldBuild,
  type FieldFrame,
  type FieldLayer,
  type FieldLayerContext,
} from './fieldEngine'
import { bakeFloorTile, createFloor, floorWorld } from './sandFloor'
import { SAND_PALETTE, buildSandfield } from './sandModel'
import {
  SWEEP_FRAGMENT,
  SWEEP_REST,
  SWEEP_SPREAD,
  SWEEP_TAU,
  SWEEP_TEXELS,
  SWEEP_VERTEX,
  sweepCover,
  sweepRadius,
} from './sandSweep'
import { SandGlass } from './sandGlass'
import { DUNE_FRAGMENT, DUNE_VERTEX, SAND_FRAGMENT, SAND_VERTEX } from './sandShaders'
import { MAX_TOPICS } from './starfieldModel'

/**
 * 알갱이 외형의 세기. 개발용 데모가 화면을 보며 고를 수 있게 바꿀 수 있다 (운영 화면은 기본값 그대로다).
 * shadow: 알갱이 그림자의 불투명도 (DESIGN.md: 부드럽고 따뜻하고 낮은 불투명도. 0.18 이하),
 * highlight: 햇빛 하이라이트의 세기, blur: 초점 흐림 (높이 1px당 착란원 px)
 */
export const sandTuning = {
  shadow: 0.12,
  highlight: 0.4,
  blur: 0.015,
  /** 둔덕 아래 접지 그림자의 불투명도 */
  ground: 0.14,
}

export const SAND_DEFAULTS = { ...sandTuning }

/** 값을 바꾼다 (개발용 데모). 바꾼 뒤의 값을 돌려준다 */
export function tuneSand(values: Partial<typeof sandTuning>) {
  Object.assign(sandTuning, values)
  return { ...sandTuning }
}

const unit = (c: Rgb): [number, number, number] => [c[0] / 255, c[1] / 255, c[2] / 255]

const OVER = {
  transparent: true,
  depthTest: false,
  depthWrite: false,
  blending: CustomBlending,
  blendSrc: OneFactor,
  blendDst: OneMinusSrcAlphaFactor,
  blendSrcAlpha: OneFactor,
  blendDstAlpha: OneMinusSrcAlphaFactor,
} as const

/**
 * 쓸기 자국의 GPU 계산 (sandSweep의 SweepGrid와 같은 식). RG16F 텍스처 두 장을 번갈아 읽고 쓴다.
 * 부동소수 렌더 타깃을 쓸 수 없는 기기에서는 만들지 않는다 (자국 없이 그린다)
 */
class SweepPass {
  private targets: [WebGLRenderTarget, WebGLRenderTarget]
  private readonly material: ShaderMaterial
  private readonly scene = new Scene()
  private readonly camera = new OrthographicCamera()
  cover = SWEEP_TEXELS * 3
  /** 지금 읽을 텍스처 */
  get texture() {
    return this.targets[0].texture
  }

  constructor() {
    const target = () =>
      new WebGLRenderTarget(SWEEP_TEXELS, SWEEP_TEXELS, {
        type: HalfFloatType,
        format: RGFormat,
        depthBuffer: false,
        generateMipmaps: false,
        minFilter: LinearFilter,
        magFilter: LinearFilter,
        wrapS: RepeatWrapping,
        wrapT: RepeatWrapping,
      })
    this.targets = [target(), target()]
    this.material = new ShaderMaterial({
      vertexShader: SWEEP_VERTEX,
      fragmentShader: SWEEP_FRAGMENT,
      uniforms: {
        uPrev: { value: null },
        uTexel: { value: 1 / SWEEP_TEXELS },
        uDecay: { value: 1 },
        uFresh: { value: 1 },
        uSpread: { value: 0 },
        uCover: { value: this.cover },
        uA: { value: [0, 0] },
        uB: { value: [0, 0] },
        uRadius: { value: 10 },
        uStamp: { value: 0 },
      },
      depthTest: false,
      depthWrite: false,
      blending: NoBlending,
    })
    const quad = new Mesh(fullScreen(), this.material)
    quad.frustumCulled = false
    this.scene.add(quad)
  }

  /** 한 걸음 메우고, a → b가 있으면 찍는다 (그래프 좌표) */
  step(
    renderer: WebGLRenderer,
    dt: number,
    stroke: { a: [number, number]; b: [number, number]; radius: number } | null,
  ) {
    const u = this.material.uniforms
    u.uPrev.value = this.targets[0].texture
    u.uDecay.value = Math.exp(-dt / SWEEP_TAU)
    // 갓 쓸린 표시는 0.6초쯤에 사라진다
    u.uFresh.value = Math.exp(-dt / 0.25)
    u.uSpread.value = Math.min(0.24, SWEEP_SPREAD * dt)
    u.uCover.value = this.cover
    u.uStamp.value = stroke ? 1 : 0
    if (stroke) {
      u.uA.value = stroke.a
      u.uB.value = stroke.b
      u.uRadius.value = stroke.radius
    }
    const previous = renderer.getRenderTarget()
    renderer.setRenderTarget(this.targets[1])
    renderer.render(this.scene, this.camera)
    renderer.setRenderTarget(previous)
    this.targets = [this.targets[1], this.targets[0]]
  }

  /** 자국을 모두 지운다 (덮는 넓이가 바뀌었을 때) */
  clear(renderer: WebGLRenderer) {
    const previous = renderer.getRenderTarget()
    const color = new Color()
    renderer.getClearColor(color)
    const alpha = renderer.getClearAlpha()
    renderer.setClearColor(0x000000, 0)
    for (const t of this.targets) {
      renderer.setRenderTarget(t)
      renderer.clear(true, false, false)
    }
    renderer.setRenderTarget(previous)
    renderer.setClearColor(color, alpha)
  }

  dispose() {
    for (const t of this.targets) t.dispose()
    this.material.dispose()
  }
}

export class SandLayer implements FieldLayer {
  readonly object = new Group()
  readonly clear: Rgb
  private readonly grains: Points
  private readonly bodies: Mesh
  private readonly grounds: Mesh
  private readonly material: ShaderMaterial
  private readonly bodyMaterial: ShaderMaterial
  /** 접지 그림자만 그리는 재질. 모든 둔덕의 몸보다 먼저 그려 이웃 둔덕 위에 그림자가 얹히지 않게 한다 */
  private readonly groundMaterial: ShaderMaterial
  /** 주제마다 둔덕의 (밑면 반지름, 꼭대기 높이, 생김새, 팔을 돌린 각) */
  private readonly dunes = new Float32Array(MAX_TOPICS * 4)
  private geometry: BufferGeometry | null = null
  private bodyGeometry: BufferGeometry | null = null
  private readonly renderer: WebGLRenderer
  private readonly tile: WebGLRenderTarget
  private readonly floor: ReturnType<typeof createFloor>
  private readonly buffer = new Vector2()
  /** 쓸기 자국. 부동소수 렌더 타깃이 없는 기기에서는 null */
  private readonly sweep: SweepPass | null
  /** 지난 프레임의 포인터 자리 (그래프 좌표). 끌어 옮기는 중이거나 포인터가 없으면 null */
  private sweepFrom: [number, number] | null = null
  private sweepScreen: { x: number; y: number } | null = null
  private lastStamp = -Infinity
  private clock = 0
  /** 주제 노드의 짙은 색유리 구슬 (주제색·라벨 설계서 10장) */
  private readonly glass: SandGlass

  constructor(context: FieldLayerContext) {
    const palette = bridgePalette('light')
    this.clear = palette.canvas
    this.renderer = context.renderer
    // 바람결 타일은 처음 한 번만 굽는다
    this.tile = bakeFloorTile(context.renderer)
    this.floor = createFloor(this.tile.texture, unit(palette.canvas))
    const ext = context.renderer.extensions
    this.sweep =
      !fieldDebug.noFloat &&
      (ext.has('EXT_color_buffer_float') || ext.has('EXT_color_buffer_half_float'))
        ? new SweepPass()
        : null
    context.canvas.dataset.sweep = this.sweep ? 'on' : 'off'
    // 그림자 색: clay를 바탕 쪽으로 옅게 섞은 따뜻한 갈색
    const shadow = mix(SAND_PALETTE.clay, palette.canvas, 0.3)
    const sand = unit(mix(SAND_PALETTE.goldPale, palette.canvas, 0.55))
    this.material = new ShaderMaterial({
      vertexShader: SAND_VERTEX,
      fragmentShader: SAND_FRAGMENT,
      uniforms: {
        uTopics: { value: context.topics },
        uLinks: { value: context.links },
        uEye: { value: [0, 0, 1] },
        uFocal: { value: 1 },
        uTime: { value: 0 },
        uEnter: { value: 0 },
        uDim: { value: 0 },
        uDpr: { value: 1 },
        uMaxPoint: { value: context.maxPoint },
        uWrap: { value: [1, 1] },
        uBlur: { value: sandTuning.blur },
        uSpark: { value: 1 },
        uSand: { value: sand },
        uDunes: { value: this.dunes },
        uDuneCount: { value: 0 },
        uTilt: { value: [0, 0] },
        uSweep: { value: this.sweep?.texture ?? null },
        uSweepCover: { value: 1 },
        uSweepOn: { value: 0 },
        uShadow: { value: sandTuning.shadow },
        uHighlight: { value: sandTuning.highlight },
        uShadowColor: { value: unit(shadow) },
        uRaised: { value: unit(palette.raised) },
        uFade: { value: 1 },
      },
      ...OVER,
    })
    const duneMaterial = (pass: number) =>
      new ShaderMaterial({
        vertexShader: DUNE_VERTEX,
        fragmentShader: DUNE_FRAGMENT,
        uniforms: {
          uTopics: { value: context.topics },
          uDunes: { value: this.dunes },
          uEnter: { value: 0 },
          uK: { value: 1 },
          uDim: { value: 0 },
          uSand: { value: sand },
          uShadowColor: { value: unit(shadow) },
          uGround: { value: sandTuning.ground },
          uSweep: { value: this.sweep?.texture ?? null },
          uSweepCover: { value: 1 },
          uSweepOn: { value: 0 },
          uFade: { value: 1 },
          // 0: 접지 그림자만, 1: 둔덕의 몸만
          uPass: { value: pass },
        },
        ...OVER,
        // 그래프 좌표는 y가 아래쪽이라 뒤집혀 비친다
        side: DoubleSide,
      })
    this.groundMaterial = duneMaterial(0)
    this.bodyMaterial = duneMaterial(1)
    // 그리는 순서: 바닥 → 모든 둔덕의 접지 그림자 → 둔덕의 몸 → 알갱이
    this.grounds = new Mesh(new BufferGeometry(), this.groundMaterial)
    this.grounds.frustumCulled = false
    this.grounds.renderOrder = 1
    this.bodies = new Mesh(new BufferGeometry(), this.bodyMaterial)
    this.bodies.frustumCulled = false
    this.bodies.renderOrder = 2
    this.grains = new Points(new BufferGeometry(), this.material)
    this.grains.frustumCulled = false
    this.grains.renderOrder = 3
    // 구슬의 바닥 그림자는 알갱이 위에 깔아 구슬 안에도 비치게 한다. 구슬은 장면을 다 그린 뒤 그린다 (afterRender)
    this.glass = new SandGlass(context.topics, context.looks, palette.raised)
    this.glass.shadow.renderOrder = 4
    this.object.add(this.floor.mesh, this.grounds, this.bodies, this.grains, this.glass.shadow)
  }

  build({ input, seed, tier, viewport }: FieldBuild) {
    const field = buildSandfield(input, {
      seed,
      tier,
      viewport,
      color: (key) => topicRgb(key, 'light'),
    })
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(field.position, 3))
    geometry.setAttribute('aRef', new BufferAttribute(field.ref, 4))
    geometry.setAttribute('aLook', new BufferAttribute(field.look, 4))
    geometry.setAttribute('aShape', new BufferAttribute(field.shape, 4))
    geometry.setAttribute('aMotion', new BufferAttribute(field.motion, 4))
    geometry.setAttribute('aColor', new BufferAttribute(field.color, 3))
    geometry.setAttribute('aColor2', new BufferAttribute(field.color2, 3))
    geometry.setAttribute('aSlope', new BufferAttribute(field.slope, 2))
    geometry.setDrawRange(0, field.count)
    this.material.uniforms.uWrap.value = field.wrap
    this.material.uniforms.uDuneCount.value = field.dunes.length
    if (this.sweep) {
      const cover = sweepCover(viewport)
      if (cover !== this.sweep.cover) {
        this.sweep.cover = cover
        this.sweep.clear(this.renderer)
      }
    }
    this.geometry?.dispose()
    this.geometry = geometry
    this.grains.geometry = geometry

    // 둔덕의 몸: 주제마다 사각형 하나 (모서리 ±1). 채도를 낮춰 주제 색은 알갱이가 더 많이 띤다
    this.dunes.fill(0)
    const n = field.dunes.length
    const corners = new Float32Array(n * 4 * 3)
    const slots = new Float32Array(n * 4)
    const colors = new Float32Array(n * 4 * 3)
    const index: number[] = []
    field.dunes.forEach((dune, i) => {
      this.dunes.set([dune.radius, dune.height, dune.form, dune.phase], dune.slot * 4)
      const [L, C, h] = toOklch(dune.color)
      // 연결 없는 주제의 무더기는 바닥 모래 쪽으로 옅다
      const faint = input.topics[dune.slot]?.connected === false
      const base = unit(fromOklch(faint ? L + (0.95 - L) * 0.45 : L, C * (faint ? 0.4 : 0.6), h))
      ;[
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].forEach(([x, y], k) => {
        corners.set([x, y, 0], (i * 4 + k) * 3)
        slots[i * 4 + k] = dune.slot
        colors.set(base, (i * 4 + k) * 3)
      })
      index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3)
    })
    const body = new BufferGeometry()
    body.setAttribute('position', new BufferAttribute(corners, 3))
    body.setAttribute('aSlot', new BufferAttribute(slots, 1))
    body.setAttribute('aColor', new BufferAttribute(colors, 3))
    body.setIndex(index)
    this.bodyGeometry?.dispose()
    this.bodyGeometry = body
    this.bodies.geometry = body
    this.grounds.geometry = body
    // 셰이더 자리는 fieldSlots와 같이 앞에서부터 MAX_TOPICS개다
    this.glass.build(
      input.topics
        .slice(0, MAX_TOPICS)
        .map((t, slot) => ({ slot, color: topicRgb(t.colorKey, 'light') })),
    )
  }

  setFade(fade: number) {
    for (const m of [this.material, this.bodyMaterial, this.groundMaterial, this.floor.material])
      m.uniforms.uFade.value = fade
    this.glass.setFade(fade)
  }

  afterRender(renderer: WebGLRenderer, camera: Camera) {
    this.glass.render(renderer, camera)
  }

  busy() {
    // 쓰는 동안은 초당 60프레임으로 그린다 (메우는 동안은 쉬는 빠르기로 충분하다)
    return this.clock - this.lastStamp < 0.4
  }

  frame(f: FieldFrame) {
    this.clock = f.clock
    this.stepSweep(f)
    const u = this.material.uniforms
    u.uEye.value = [f.camera.eyeX, f.camera.eyeY, f.camera.eyeZ]
    u.uFocal.value = f.camera.focal
    u.uTime.value = f.clock
    u.uEnter.value = f.enter
    u.uDim.value = f.quiet
    u.uDpr.value = f.dpr
    u.uSpark.value = f.tier === 'low' ? 0 : 1
    u.uTilt.value = [f.tilt.x, f.tilt.y]
    u.uShadow.value = sandTuning.shadow
    u.uHighlight.value = sandTuning.highlight
    u.uBlur.value = sandTuning.blur
    for (const m of [this.groundMaterial, this.bodyMaterial]) {
      const b = m.uniforms
      b.uEnter.value = f.enter
      b.uK.value = f.camera.k
      b.uDim.value = f.quiet
      b.uGround.value = sandTuning.ground
    }
    const fl = this.floor.material.uniforms
    this.renderer.getDrawingBufferSize(this.buffer)
    fl.uPlane.value = [f.camera.planeLeft, f.camera.planeTop]
    fl.uK.value = f.camera.k
    fl.uBuffer.value = [this.buffer.x, this.buffer.y]
    fl.uSize.value = [f.width, f.height]
  }

  /**
   * 쓸기 자국: 포인터가 지난 프레임의 자리에서 움직였으면 그 사이를 찍는다. 끌어 옮기는 중과 터치에서는 찍지 않는다.
   * 마지막으로 찍은 뒤 SWEEP_REST초가 지나면 다 메워졌으므로 계산을 멈춘다
   */
  private stepSweep(f: FieldFrame) {
    const sweep = this.sweep
    if (!sweep) return
    let stroke: { a: [number, number]; b: [number, number]; radius: number } | null = null
    const pointer = f.pointer
    if (pointer && !f.pressed && f.entered) {
      const here = floorWorld(f.camera, pointer.x, pointer.y)
      const moved =
        this.sweepScreen === null ||
        Math.hypot(pointer.x - this.sweepScreen.x, pointer.y - this.sweepScreen.y) >= 0.5
      // 한 프레임에 160px 넘게 건너뛴 것은 포인터가 화면 밖에서 들어온 것으로 보고 잇지 않는다
      const jump =
        this.sweepScreen !== null &&
        Math.hypot(pointer.x - this.sweepScreen.x, pointer.y - this.sweepScreen.y) > 160
      if (this.sweepFrom && moved && !jump)
        stroke = { a: this.sweepFrom, b: here, radius: sweepRadius(f.camera.k, sweep.cover) }
      if (moved || !this.sweepFrom) {
        this.sweepFrom = here
        this.sweepScreen = { x: pointer.x, y: pointer.y }
      }
    } else {
      this.sweepFrom = null
      this.sweepScreen = null
    }
    if (stroke) this.lastStamp = f.clock
    const active = f.clock - this.lastStamp < SWEEP_REST
    if (active) sweep.step(this.renderer, Math.min(f.dt, 0.05), stroke)
    const on = active ? 1 : 0
    for (const m of [this.material, this.bodyMaterial, this.groundMaterial, this.floor.material]) {
      m.uniforms.uSweep.value = sweep.texture
      m.uniforms.uSweepCover.value = sweep.cover
      m.uniforms.uSweepOn.value = on
    }
  }

  dispose() {
    this.glass.dispose()
    this.sweep?.dispose()
    this.geometry?.dispose()
    this.bodyGeometry?.dispose()
    this.material.dispose()
    this.bodyMaterial.dispose()
    this.groundMaterial.dispose()
    this.floor.mesh.geometry.dispose()
    this.floor.material.dispose()
    this.tile.dispose()
  }
}
