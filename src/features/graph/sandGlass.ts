// 라이트 모드 주제 노드의 짙은 색유리 구슬 (주제색·라벨 설계서 10장 G3). 모래를 다 그린 화면을 텍스처로 떠서,
// 구슬 자리마다 그 아래 모래를 가운데로 갈수록 크게 확대해 비춘다. 알갱이가 움직이면 구슬 안의 모래도 함께 움직인다.
// 테두리 선은 없다. 가장자리는 굴절, 빛 반대쪽에 고이는 밝은 부분, 빛 쪽의 같은 색 그늘, 바닥 그림자로 만든다.
// 수치는 output/graph-v2/render_light_nodes.py의 'deep' 스타일과 bridgeSprites의 2D 대체 그림(drawGlass)과 같다.
import {
  BufferAttribute,
  BufferGeometry,
  CustomBlending,
  DoubleSide,
  FramebufferTexture,
  LinearFilter,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  Scene,
  ShaderMaterial,
  Vector2,
  type Camera,
  type WebGLRenderer,
} from 'three'
import { GLASS_TINT, glassTones, type Rgb } from './bridgeSprites'
import { MAX_TOPICS } from './starfieldModel'

/** 가운데의 확대 정도: 가장자리에서 1, 가운데에서 1/GLASS_MAG배 넓이를 비춘다 */
const GLASS_MAG = 0.5
/** 바닥 그림자의 불투명도 (G3: 80/255) */
const GLASS_SHADOW = 0.32

const OVER = {
  transparent: true,
  depthTest: false,
  depthWrite: false,
  blending: CustomBlending,
  blendSrc: OneFactor,
  blendDst: OneMinusSrcAlphaFactor,
  blendSrcAlpha: OneFactor,
  blendDstAlpha: OneMinusSrcAlphaFactor,
  // 그래프 좌표는 y가 아래쪽이라 사각형이 뒤집혀 비친다
  side: DoubleSide,
} as const

const VERTEX = /* glsl */ `
uniform vec4 uTopics[${MAX_TOPICS}];
// 주제마다 (반지름, 몸통의 불투명도, 밝아진 정도, 0). 그래프 엔진이 프레임마다 채운다 (bridgeDraw의 nodeLook)
uniform vec4 uGlass[${MAX_TOPICS}];
uniform float uReach;

attribute float aSlot;
attribute vec3 aTint;
attribute vec3 aDeep;

varying vec2 vLocal;
varying vec2 vCenter;
varying vec4 vLook;
varying vec3 vTint;
varying vec3 vDeep;

void main() {
  vec4 topic = uTopics[int(aSlot)];
  vec4 look = uGlass[int(aSlot)];
  vLook = look;
  vTint = aTint;
  vDeep = aDeep;
  vLocal = position.xy * uReach;
  if (topic.w <= 0.0 || look.x <= 0.0 || look.y <= 0.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vCenter = vec2(0.0);
    return;
  }
  vec3 p = vec3(topic.xy + vLocal * look.x, 0.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(p.x, -p.y, 0.0, 1.0);
  vec4 c = projectionMatrix * viewMatrix * vec4(topic.x, -topic.y, 0.0, 1.0);
  vCenter = c.xy / c.w * 0.5 + 0.5;
}
`

/** 바닥 그림자: 빛 반대쪽(오른쪽 아래)으로 비킨 흐린 얼룩. 모래와 함께 떠서 구슬 안에도 비친다 */
const SHADOW_FRAGMENT = /* glsl */ `
uniform float uFade;
varying vec2 vLocal;
varying vec4 vLook;
varying vec3 vTint;

void main() {
  vec2 q = (vLocal - vec2(0.38, 0.58)) / vec2(0.92, 0.86);
  float d = length(q);
  float a = (1.0 - smoothstep(0.55, 1.3, d)) * ${GLASS_SHADOW.toFixed(2)} * vLook.y * uFade;
  if (a <= 0.002) discard;
  // vTint 자리에 그림자 색을 실어 보낸다
  gl_FragColor = vec4(vTint * a, a);
}
`

const GLASS_FRAGMENT = /* glsl */ `
uniform sampler2D uFrame;
uniform vec2 uBuffer;
uniform float uFade;
uniform vec3 uRaised;
varying vec2 vLocal;
varying vec2 vCenter;
varying vec4 vLook;
varying vec3 vTint;
varying vec3 vDeep;

void main() {
  float rho = length(vLocal);
  float aa = max(fwidth(rho), 1e-4);
  float cover = 1.0 - smoothstep(1.0 - aa, 1.0 + aa * 0.5, rho);
  if (cover <= 0.0) discard;
  float lift = vLook.z;
  rho = min(rho, 1.0);
  // 굴절: 화면에서 구슬 가운데 쪽 모래를 크게 비춘다 (가장자리로 갈수록 덜 확대된다)
  vec2 frag = gl_FragCoord.xy / uBuffer;
  float k = ${GLASS_MAG.toFixed(2)} + ${(1 - GLASS_MAG).toFixed(2)} * pow(rho, 2.6);
  vec3 sand = texture2D(uFrame, vCenter + (frag - vCenter) * k).rgb;
  vec3 body = mix(sand, vTint, ${GLASS_TINT.toFixed(2)});
  // 빛은 왼쪽 위에서 온다 (그래프 좌표는 y가 아래쪽)
  float side = clamp((vLocal.x + vLocal.y) / 1.4, -1.0, 1.0);
  float shade = pow(clamp(-side, 0.0, 1.0), 1.3) * pow(rho, 2.5) * 0.32;
  body = mix(body, vDeep, shade);
  // 빛 반대쪽 안쪽 가장자리에 고이는 밝은 부분 (고르거나 올리면 조금 더 밝다)
  float caustic = pow(clamp(side, 0.0, 1.0), 1.4) * clamp((rho - 0.35) / 0.45, 0.0, 1.0)
    * clamp((1.0 - rho) / 0.1, 0.0, 1.0) * 0.5 * (1.0 + 0.5 * lift);
  body = mix(body, uRaised, clamp(caustic, 0.0, 1.0));
  // 넓고 아주 옅은 하이라이트
  vec2 h = (vLocal + vec2(0.36, 0.42)) / vec2(0.42, 0.3);
  body = mix(body, uRaised, exp(-dot(h, h)) * 0.16);
  // 고르거나 올리면 유리 전체가 조금 밝아진다
  body = mix(body, uRaised, 0.12 * lift);
  float a = cover * vLook.y * uFade;
  gl_FragColor = vec4(body * a, a);
}
`

const unit = (c: Rgb): [number, number, number] => [c[0] / 255, c[1] / 255, c[2] / 255]

/**
 * 구슬 한 벌. shadow는 모래 장면 안에서 알갱이 다음에 그리고(바닥 그림자가 떠지는 화면에 들어간다),
 * render는 장면을 다 그린 뒤 부른다
 */
export class SandGlass {
  /** 모래 장면에 넣는 바닥 그림자 */
  readonly shadow: Mesh
  private readonly glassScene = new Scene()
  private readonly glass: Mesh
  private readonly shadowMaterial: ShaderMaterial
  private readonly glassMaterial: ShaderMaterial
  private geometry: BufferGeometry | null = null
  private shadowGeometry: BufferGeometry | null = null
  private frame: FramebufferTexture | null = null
  private readonly buffer = new Vector2()
  private readonly looks: Float32Array

  constructor(topics: Float32Array, looks: Float32Array, raised: Rgb) {
    this.looks = looks
    this.shadowMaterial = new ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: SHADOW_FRAGMENT,
      uniforms: {
        uTopics: { value: topics },
        uGlass: { value: looks },
        uReach: { value: 1.7 },
        uFade: { value: 1 },
      },
      ...OVER,
    })
    this.glassMaterial = new ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: GLASS_FRAGMENT,
      uniforms: {
        uTopics: { value: topics },
        uGlass: { value: looks },
        uReach: { value: 1.06 },
        uFrame: { value: null },
        uBuffer: { value: [1, 1] },
        uFade: { value: 1 },
        uRaised: { value: unit(raised) },
      },
      ...OVER,
    })
    this.shadow = new Mesh(new BufferGeometry(), this.shadowMaterial)
    this.shadow.frustumCulled = false
    this.glass = new Mesh(new BufferGeometry(), this.glassMaterial)
    this.glass.frustumCulled = false
    this.glassScene.add(this.glass)
  }

  /** 주제마다 사각형 하나. color는 그 자리(slot) 주제의 주제 색이다 */
  build(colors: readonly { slot: number; color: Rgb }[]) {
    const n = colors.length
    const corners = new Float32Array(n * 4 * 3)
    const slots = new Float32Array(n * 4)
    const tints = new Float32Array(n * 4 * 3)
    const deeps = new Float32Array(n * 4 * 3)
    const shadows = new Float32Array(n * 4 * 3)
    const index: number[] = []
    colors.forEach(({ slot, color }, i) => {
      const tones = glassTones(color)
      ;[
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].forEach(([x, y], k) => {
        const v = i * 4 + k
        corners.set([x, y, 0], v * 3)
        slots[v] = slot
        tints.set(unit(tones.tint), v * 3)
        deeps.set(unit(tones.deep), v * 3)
        shadows.set(unit(tones.shadow), v * 3)
      })
      index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3)
    })
    const make = (tint: Float32Array) => {
      const g = new BufferGeometry()
      g.setAttribute('position', new BufferAttribute(corners, 3))
      g.setAttribute('aSlot', new BufferAttribute(slots, 1))
      g.setAttribute('aTint', new BufferAttribute(tint, 3))
      g.setAttribute('aDeep', new BufferAttribute(deeps, 3))
      g.setIndex(index)
      return g
    }
    this.geometry?.dispose()
    this.shadowGeometry?.dispose()
    this.geometry = make(tints)
    this.shadowGeometry = make(shadows)
    this.glass.geometry = this.geometry
    this.shadow.geometry = this.shadowGeometry
  }

  setFade(fade: number) {
    this.shadowMaterial.uniforms.uFade.value = fade
    this.glassMaterial.uniforms.uFade.value = fade
  }

  /** 보이는 구슬이 있는지 */
  private visible(): boolean {
    for (let i = 1; i < this.looks.length; i += 4) if (this.looks[i] > 0) return true
    return false
  }

  /** 장면을 다 그린 화면을 떠서 그 위에 구슬을 그린다 */
  render(renderer: WebGLRenderer, camera: Camera) {
    if (!this.geometry || !this.visible()) return
    renderer.getDrawingBufferSize(this.buffer)
    const w = Math.max(1, Math.floor(this.buffer.x))
    const h = Math.max(1, Math.floor(this.buffer.y))
    if (!this.frame || this.frame.image.width !== w || this.frame.image.height !== h) {
      this.frame?.dispose()
      this.frame = new FramebufferTexture(w, h)
      this.frame.minFilter = LinearFilter
      this.frame.magFilter = LinearFilter
    }
    renderer.copyFramebufferToTexture(this.frame)
    const u = this.glassMaterial.uniforms
    u.uFrame.value = this.frame
    u.uBuffer.value = [w, h]
    const autoClear = renderer.autoClear
    renderer.autoClear = false
    renderer.render(this.glassScene, camera)
    renderer.autoClear = autoClear
  }

  dispose() {
    this.geometry?.dispose()
    this.shadowGeometry?.dispose()
    this.frame?.dispose()
    this.shadowMaterial.dispose()
    this.glassMaterial.dispose()
  }
}
