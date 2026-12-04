// 라이트 모드 모래알 배경의 바닥: 바람이 만든 잔물결(풍문).
// 물결은 처음 한 번 1024² 타일에 구워 두고, 바닥은 화면의 각 픽셀을 그래프 좌표(z = 0 평면)로 되돌려 타일을 읽는다.
// z = 0 평면은 카메라가 d3-zoom과 꼭 같게 비추므로(starfieldCamera) 바닥은 확대·이동·기울임에도 그래프에서 미끄러지지 않는다.
import {
  CustomBlending,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  NoBlending,
  OneFactor,
  OneMinusSrcAlphaFactor,
  OrthographicCamera,
  RepeatWrapping,
  Scene,
  ShaderMaterial,
  WebGLRenderTarget,
  type Texture,
  type WebGLRenderer,
} from 'three'
import { SWEEP_DEPTH, SWEEP_READ_GLSL } from './sandSweep'
import { fullScreen } from './fieldEngine'
import type { StarCamera } from './starfieldCamera'

/** 타일 한 장이 덮는 그래프 넓이 (px). 물결 22줄이 들어간다 (파장 약 23px) */
export const FLOOR_TILE = 512
/** 굽는 타일의 해상도 (텍셀). 확대 4배에서도 텍셀 하나가 화면 1px 안팎이다 */
export const FLOOR_TEXELS = 1024
/** 바닥 명암의 폭 (바탕색에 곱하는 ±). 설계: ±3% */
export const FLOOR_RIPPLE = 0.03

/** 화면 좌표(CSS px)의 점이 놓인 그래프 좌표. 바닥 셰이더와 같은 계산이다 */
export function floorWorld(camera: StarCamera, x: number, y: number): [number, number] {
  return [camera.planeLeft + x / camera.k, camera.planeTop + y / camera.k]
}

const NOISE = /* glsl */ `
float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

/** 주기 P(칸)로 되풀이되는 값 잡음. 타일의 이음매가 보이지 않는다 */
float periodicNoise(vec2 q, float P) {
  vec2 i = floor(q);
  vec2 f = q - i;
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(mod(i, P));
  float b = hash(mod(i + vec2(1.0, 0.0), P));
  float c = hash(mod(i + vec2(0.0, 1.0), P));
  float d = hash(mod(i + vec2(1.0, 1.0), P));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

/** 타일 좌표(0…1) 위의 주기 fBm. 0 … 약 0.94 */
float fbm(vec2 uv) {
  float sum = 0.0;
  float amp = 0.5;
  float P = 6.0;
  for (int o = 0; o < 4; o++) {
    sum += amp * periodicNoise(uv * P, P);
    P *= 2.0;
    amp *= 0.5;
  }
  return sum;
}
`

const BAKE_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`

const BAKE_FRAGMENT = /* glsl */ `
varying vec2 vUv;
${NOISE}

/**
 * 물결의 높이 (0 … 1). 바람 쪽 비탈이 길고 완만하며(70%) 반대쪽이 짧고 가파르다(30%).
 * 물결 줄의 방향 (22, 5)는 정수라 타일 끝에서 이어진다. fBm으로 줄을 비틀고 세기도 자리마다 다르게 한다
 */
float ripple(vec2 uv) {
  float warp = (fbm(uv) - 0.47) * 1.7 + (fbm(uv + vec2(0.37, 0.61)) - 0.47) * 0.7;
  float t = fract(22.0 * uv.x + 5.0 * uv.y + warp);
  float h = t < 0.7 ? t / 0.7 : (1.0 - t) / 0.3;
  h = h * h * (3.0 - 2.0 * h);
  return h * (0.55 + 0.9 * fbm(uv + vec2(0.11, 0.83)));
}

void main() {
  // 기울기 (그래프 px당 높이). 물결 높이는 1.2px로 본다
  float e = 1.0 / ${FLOOR_TEXELS.toFixed(1)};
  float px = ${FLOOR_TILE.toFixed(1)} * e;
  float dx = (ripple(vUv + vec2(e, 0.0)) - ripple(vUv - vec2(e, 0.0))) / (2.0 * px) * 1.2;
  float dy = (ripple(vUv + vec2(0.0, e)) - ripple(vUv - vec2(0.0, e))) / (2.0 * px) * 1.2;
  // 빛은 왼쪽 위에서 비스듬히 (y 아래쪽 좌표). 평평한 면의 밝기를 0으로 둔 차이를 -1 … 1로 담는다
  vec3 sun = normalize(vec3(-0.45, -0.55, 0.7));
  vec3 n = normalize(vec3(-dx, -dy, 1.0));
  float shade = dot(n, sun) / sun.z - 1.0;
  gl_FragColor = vec4(0.5 + 0.5 * clamp(shade / 0.35, -1.0, 1.0), 0.0, 0.0, 1.0);
}
`

const FLOOR_VERTEX = /* glsl */ `
void main() {
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`

const FLOOR_FRAGMENT = /* glsl */ `
uniform sampler2D uTile;
uniform vec2 uPlane;
uniform float uK;
uniform vec2 uBuffer;
uniform vec2 uSize;
uniform vec3 uCanvas;
uniform float uRipple;
uniform sampler2D uSweep;
uniform float uSweepCover;
uniform float uSweepOn;
// 테마를 바꿀 때 앞 층 위로 깔리는 정도 (평소 1이라 불투명하다)
uniform float uFade;

${NOISE}
${SWEEP_READ_GLSL}

float smoothNoise(vec2 q) {
  vec2 i = floor(q);
  vec2 f = q - i;
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
}

void main() {
  // 이 픽셀의 그래프 좌표 (z = 0 평면). gl_FragCoord는 아래에서 위로 센다
  vec2 screen = vec2(gl_FragCoord.x, uBuffer.y - gl_FragCoord.y) * (uSize / uBuffer);
  vec2 world = uPlane + screen / uK;
  // 같은 타일을 두 배율·방향으로 읽어 넓은 얼룩으로 섞는다. 되풀이가 눈에 띄지 않고 물결 방향이 자리마다 조금 바뀐다
  float a = texture2D(uTile, world / ${FLOOR_TILE.toFixed(1)}).r;
  vec2 turned = mat2(0.8, -0.6, 0.6, 0.8) * world;
  float b = texture2D(uTile, turned / ${(FLOOR_TILE * 1.37).toFixed(1)} + vec2(0.31, 0.17)).r;
  float mask = smoothstep(0.3, 0.7, smoothNoise(world / 700.0));
  float shade = mix(a, b, mask) * 2.0 - 1.0;
  // 쓸기 자국: 골 안의 물결은 지워지고, 자국의 비탈이 빛을 받는다. 갓 쓸린 모래는 조금 어둡다
  vec2 sweep = sweepAt(world);
  shade *= 1.0 - clamp(-sweep.x / ${SWEEP_DEPTH.toFixed(1)}, 0.0, 1.0);
  vec2 slope = sweepSlope(world);
  vec3 sun = normalize(vec3(-0.45, -0.55, 0.7));
  float relief = dot(normalize(vec3(-slope, 1.0)), sun) / sun.z - 1.0;
  // 아주 넓은 밝기 얼룩 (±1%)
  float blot = smoothNoise(world / 1300.0 + 7.3) - 0.5;
  vec3 color = uCanvas * (1.0 + uRipple * shade + 0.02 * blot + 0.3 * relief - 0.05 * sweep.y);
  gl_FragColor = vec4(color * uFade, uFade);
}
`

/** 물결 타일을 한 번 굽는다. 텍스처는 되풀이되고 작게 비칠 때를 위해 밉맵을 갖는다 */
export function bakeFloorTile(renderer: WebGLRenderer): WebGLRenderTarget {
  const target = new WebGLRenderTarget(FLOOR_TEXELS, FLOOR_TEXELS, {
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: LinearMipmapLinearFilter,
    magFilter: LinearFilter,
    wrapS: RepeatWrapping,
    wrapT: RepeatWrapping,
  })
  const material = new ShaderMaterial({
    vertexShader: BAKE_VERTEX,
    fragmentShader: BAKE_FRAGMENT,
    depthTest: false,
    depthWrite: false,
    blending: NoBlending,
  })
  const quad = new Mesh(fullScreen(), material)
  quad.frustumCulled = false
  const scene = new Scene()
  scene.add(quad)
  const previous = renderer.getRenderTarget()
  renderer.setRenderTarget(target)
  renderer.render(scene, new OrthographicCamera())
  renderer.setRenderTarget(previous)
  quad.geometry.dispose()
  material.dispose()
  return target
}

/** 바닥을 그리는 물체. 맨 먼저 그린다 (평소 불투명, 테마 전환 때는 uFade만큼) */
export function createFloor(tile: Texture, canvas: readonly [number, number, number]) {
  const material = new ShaderMaterial({
    vertexShader: FLOOR_VERTEX,
    fragmentShader: FLOOR_FRAGMENT,
    uniforms: {
      uTile: { value: tile },
      uPlane: { value: [0, 0] },
      uK: { value: 1 },
      uBuffer: { value: [1, 1] },
      uSize: { value: [1, 1] },
      uCanvas: { value: canvas },
      uRipple: { value: FLOOR_RIPPLE },
      uSweep: { value: null },
      uSweepCover: { value: 1 },
      uSweepOn: { value: 0 },
      uFade: { value: 1 },
    },
    transparent: true,
    depthTest: false,
    depthWrite: false,
    // 미리 곱한 색의 over. 평소에는 불투명이라 그냥 덮는다
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
    blendSrcAlpha: OneFactor,
    blendDstAlpha: OneMinusSrcAlphaFactor,
  })
  const mesh = new Mesh(fullScreen(), material)
  mesh.frustumCulled = false
  mesh.renderOrder = 0
  return { mesh, material }
}
