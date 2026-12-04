// 다크 모드의 별 무리 층 (3D 별 무리 적용계획 4장). FieldEngine 위에서 별 전체를 점 구름 하나로 그린다.
// 먼 별과 주제 성단의 별은 포인터 쪽으로 약하게 끌린다 (starfieldGravity).
import {
  BufferAttribute,
  BufferGeometry,
  CustomBlending,
  DynamicDrawUsage,
  Group,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  Points,
  ShaderMaterial,
} from 'three'
import { bridgePalette, topicRgb } from './bridgeSprites'
import {
  fullScreen,
  type FieldBuild,
  type FieldFrame,
  type FieldLayer,
  type FieldLayerContext,
} from './fieldEngine'
import { projectStar, type StarCamera } from './starfieldCamera'
import { gravityTuning, stepGravity, type StarGravity } from './starfieldGravity'
import { STAR_KIND, buildStarfield } from './starfieldModel'
import { STAR_FRAGMENT, STAR_VERTEX, VEIL_FRAGMENT, VEIL_VERTEX } from './starfieldShaders'

export class StarLayer implements FieldLayer {
  readonly object = new Group()
  readonly clear = bridgePalette('dark').canvas
  private readonly points: Points
  private readonly veil: Mesh
  private readonly veilMaterial: ShaderMaterial
  private readonly material: ShaderMaterial
  private readonly canvas: HTMLCanvasElement
  private readonly topics: Float32Array
  private geometry: BufferGeometry | null = null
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

  constructor(context: FieldLayerContext) {
    this.canvas = context.canvas
    this.topics = context.topics
    this.material = new ShaderMaterial({
      vertexShader: STAR_VERTEX,
      fragmentShader: STAR_FRAGMENT,
      uniforms: {
        uTopics: { value: context.topics },
        uLinks: { value: context.links },
        uEye: { value: [0, 0, 1] },
        uFocal: { value: 1 },
        uTime: { value: 0 },
        uEnter: { value: 0 },
        uDim: { value: 0 },
        uTwinkle: { value: 1 },
        uDpr: { value: 1 },
        uMaxPoint: { value: context.maxPoint },
        uViewport: { value: [1, 1] },
        uFade: { value: 1 },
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
    this.points.renderOrder = 1
    // 테마 전환 때만 보이는 바탕 막. 평소에는 렌더러의 바탕색이 같은 일을 한다
    const clear = this.clear
    this.veilMaterial = new ShaderMaterial({
      vertexShader: VEIL_VERTEX,
      fragmentShader: VEIL_FRAGMENT,
      uniforms: {
        uColor: { value: [clear[0] / 255, clear[1] / 255, clear[2] / 255] },
        uFade: { value: 1 },
      },
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
      blendSrcAlpha: OneFactor,
      blendDstAlpha: OneMinusSrcAlphaFactor,
    })
    this.veil = new Mesh(fullScreen(), this.veilMaterial)
    this.veil.frustumCulled = false
    this.veil.renderOrder = 0
    this.veil.visible = false
    this.object.add(this.veil, this.points)
  }

  setFade(fade: number) {
    this.material.uniforms.uFade.value = fade
    this.veilMaterial.uniforms.uFade.value = fade
    this.veil.visible = fade < 1
  }

  build({ input, seed, tier, viewport }: FieldBuild) {
    const field = buildStarfield(input, {
      seed,
      tier,
      viewport,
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
  }

  busy({ entered, pointer }: { entered: boolean; pointer: boolean }) {
    return entered && (this.gravityMoving || (pointer && this.gravity !== null))
  }

  frame(f: FieldFrame) {
    if (f.entered) this.pull(f.camera, f.clock, f.pointer, f.dt)
    const u = this.material.uniforms
    u.uViewport.value = [f.width, f.height]
    u.uEye.value = [f.camera.eyeX, f.camera.eyeY, f.camera.eyeZ]
    u.uFocal.value = f.camera.focal
    u.uTime.value = f.clock
    u.uEnter.value = f.enter
    u.uDim.value = f.quiet
    u.uTwinkle.value = f.tier === 'low' ? 0 : 1
    u.uDpr.value = f.dpr
  }

  /**
   * 먼 별과 주제 성단의 별을 포인터 쪽으로 끌고, 포인터가 없으면 제자리로 돌려보낸다. 움직이는 동안만 계산하고 올린다.
   * 성단 별의 제자리는 셰이더와 같은 계산(주제의 지금 자리 + 공전한 자리)으로 구한다
   */
  private pull(
    camera: StarCamera,
    clock: number,
    pointer: { x: number; y: number } | null,
    dt: number,
  ) {
    const gravity = this.gravity
    const attr = this.offsetAttr
    if (!gravity || !attr || gravity.count === 0) return
    if (!pointer && !this.gravityMoving) return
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
        const a = clock * motion[i * 2]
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
    this.gravityMoving = stepGravity(gravity, homes, weights, pointer, dt)
    // 개발용 데모와 확인을 위한 수치: 가장 많이 끌려간 거리 (px)
    let most = 0
    const off = gravity.offset
    for (let i = 0; i < off.length; i += 2) most = Math.max(most, Math.hypot(off[i], off[i + 1]))
    this.canvas.dataset.pull = most.toFixed(1)
    attr.clearUpdateRanges()
    attr.addUpdateRange(0, gravity.count * 2)
    attr.needsUpdate = true
  }

  dispose() {
    this.geometry?.dispose()
    this.material.dispose()
    this.veil.geometry.dispose()
    this.veilMaterial.dispose()
  }
}
