// 라이트 모드의 모래알 층. FieldEngine 위에서 둔덕의 몸과 알갱이를 그린다.
// 별 무리와 달리 빛을 더하지 않고 미리 곱한 색을 겹쳐 올린다 (over). 깊이 테스트가 없어 그리는 순서가 가리는 순서다.
import {
  BufferAttribute,
  BufferGeometry,
  CustomBlending,
  DoubleSide,
  Group,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  Points,
  ShaderMaterial,
  Vector2,
  type WebGLRenderTarget,
  type WebGLRenderer,
} from 'three'
import { bridgePalette, fromOklch, mix, toOklch, topicRgb, type Rgb } from './bridgeSprites'
import type { FieldBuild, FieldFrame, FieldLayer, FieldLayerContext } from './fieldEngine'
import { bakeFloorTile, createFloor } from './sandFloor'
import { SAND_PALETTE, buildSandfield } from './sandModel'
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

export class SandLayer implements FieldLayer {
  readonly object = new Group()
  readonly clear: Rgb
  private readonly grains: Points
  private readonly bodies: Mesh
  private readonly material: ShaderMaterial
  private readonly bodyMaterial: ShaderMaterial
  /** 주제마다 둔덕의 (밑면 반지름, 꼭대기 높이, 0, 0) */
  private readonly dunes = new Float32Array(MAX_TOPICS * 4)
  private geometry: BufferGeometry | null = null
  private bodyGeometry: BufferGeometry | null = null
  private readonly renderer: WebGLRenderer
  private readonly tile: WebGLRenderTarget
  private readonly floor: ReturnType<typeof createFloor>
  private readonly buffer = new Vector2()

  constructor(context: FieldLayerContext) {
    const palette = bridgePalette('light')
    this.clear = palette.canvas
    this.renderer = context.renderer
    // 바람결 타일은 처음 한 번만 굽는다
    this.tile = bakeFloorTile(context.renderer)
    this.floor = createFloor(this.tile.texture, unit(palette.canvas))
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
        uShadow: { value: sandTuning.shadow },
        uHighlight: { value: sandTuning.highlight },
        uShadowColor: { value: unit(shadow) },
        uRaised: { value: unit(palette.raised) },
      },
      ...OVER,
    })
    this.bodyMaterial = new ShaderMaterial({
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
      },
      ...OVER,
      // 그래프 좌표는 y가 아래쪽이라 뒤집혀 비친다
      side: DoubleSide,
    })
    // 그리는 순서: 바닥 → 둔덕의 몸(접지 그림자 포함) → 알갱이
    this.bodies = new Mesh(new BufferGeometry(), this.bodyMaterial)
    this.bodies.frustumCulled = false
    this.bodies.renderOrder = 1
    this.grains = new Points(new BufferGeometry(), this.material)
    this.grains.frustumCulled = false
    this.grains.renderOrder = 2
    this.object.add(this.floor.mesh, this.bodies, this.grains)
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
      this.dunes.set([dune.radius, dune.height, 0, 0], dune.slot * 4)
      const [L, C, h] = toOklch(dune.color)
      const base = unit(fromOklch(L, C * 0.6, h))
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
  }

  busy() {
    return false
  }

  frame(f: FieldFrame) {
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
    const b = this.bodyMaterial.uniforms
    b.uEnter.value = f.enter
    b.uK.value = f.camera.k
    b.uDim.value = f.quiet
    b.uGround.value = sandTuning.ground
    const fl = this.floor.material.uniforms
    this.renderer.getDrawingBufferSize(this.buffer)
    fl.uPlane.value = [f.camera.planeLeft, f.camera.planeTop]
    fl.uK.value = f.camera.k
    fl.uBuffer.value = [this.buffer.x, this.buffer.y]
    fl.uSize.value = [f.width, f.height]
  }

  dispose() {
    this.geometry?.dispose()
    this.bodyGeometry?.dispose()
    this.material.dispose()
    this.bodyMaterial.dispose()
    this.floor.mesh.geometry.dispose()
    this.floor.material.dispose()
    this.tile.dispose()
  }
}
