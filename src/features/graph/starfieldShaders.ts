// 전체 그래프 v2의 별 무리 셰이더 (3D 별 무리 적용계획 4.4). 별 전체를 점 구름 하나로 한 번에 그린다.
// 별의 자리 계산은 starfieldModel의 position 뜻과 starfieldCamera의 좌표(그래프 좌표, y 아래쪽, z 화면 쪽)를 따른다.
import { LINK_STATE_GLSL } from './fieldEngine'
import { MAX_LINKS, MAX_TOPICS } from './starfieldModel'

export const STAR_VERTEX = /* glsl */ `
uniform vec4 uTopics[${MAX_TOPICS}];
uniform vec4 uLinks[${MAX_LINKS}];
uniform vec3 uEye;
uniform float uFocal;
uniform float uTime;
uniform float uEnter;
uniform float uDim;
uniform float uTwinkle;
uniform float uDpr;
uniform float uMaxPoint;
uniform vec2 uViewport;

attribute vec4 aRef;
attribute vec4 aLook;
attribute vec3 aColor;
attribute vec3 aColor2;
attribute vec2 aMotion;
// 포인터 중력으로 끌려간 거리 (화면 px). 먼 별만 0이 아니다
attribute vec2 aOffset;

varying vec3 vColor;
varying float vAlpha;
varying float vSoft;
${LINK_STATE_GLSL}
void main() {
  float kind = aRef.x;
  vec3 p = position;
  float light = 0.0;
  float presence = 1.0;
  vec3 color = aColor;

  if (kind > 0.5 && kind < 1.5) {
    // 주제 성단: 주제 중심 둘레를 천천히 돈다 (깊이 쪽으로 길쭉한 공)
    vec4 topic = uTopics[int(aRef.y)];
    float a = uTime * aMotion.x;
    float c = cos(a);
    float s = sin(a);
    float oz = position.z / 1.6;
    p = vec3(topic.xy + vec2(position.x * c - oz * s, position.y), (position.x * s + oz * c) * 1.6);
    light = topic.z;
    presence = topic.w;
  } else if (kind > 2.5) {
    // 성단 둘레의 옅은 빛 안개
    vec4 topic = uTopics[int(aRef.y)];
    p = vec3(topic.xy + position.xy, position.z);
    light = topic.z;
    presence = topic.w;
  } else if (kind > 1.5) {
    // 연결의 흐름: 그래프의 선과 같은 2차 곡선을 따라 흐른다. 양 끝에서 넓어져 성단에 섞인다
    vec4 A = uTopics[int(aRef.y)];
    vec4 B = uTopics[int(aRef.z)];
    vec4 L = uLinks[int(aRef.w)];
    float len = max(40.0, distance(A.xy, B.xy));
    float t = fract(position.x + uTime * aMotion.x / len);
    vec2 P = mix(mix(A.xy, L.xy, t), mix(L.xy, B.xy, t), t);
    vec2 d = 2.0 * (1.0 - t) * (L.xy - A.xy) + 2.0 * t * (B.xy - L.xy);
    vec2 n = normalize(vec2(-d.y, d.x) + vec2(1e-5, 0.0));
    float widen = 0.55 + 0.9 * (1.0 - sin(3.14159265 * t));
    p = vec3(P + n * position.y * widen, position.z * widen);
    light = L.z;
    presence = linkDrawn(L.w) * linkPresence(L.w) * min(A.w, B.w);
    color = mix(aColor, aColor2, t);
  }

  // 들어올 때: 깊은 곳에서 날아와 제자리에 앉는다
  float e = clamp((uEnter - aMotion.y) / 1.05, 0.0, 1.0);
  e = 1.0 - pow(1.0 - e, 3.0);
  p.z -= (1.0 - e) * uFocal * 1.6;

  float depth = uEye.z - p.z;
  gl_Position = projectionMatrix * viewMatrix * vec4(p.x, -p.y, p.z, 1.0);
  gl_Position.xy += aOffset * vec2(2.0 / uViewport.x, -2.0 / uViewport.y) * gl_Position.w;
  if (depth <= 1.0 || presence <= 0.0) {
    gl_PointSize = 0.0;
    vAlpha = 0.0;
    vColor = color;
    vSoft = 0.0;
    return;
  }

  float scale = uFocal / depth;
  bool haze = kind > 2.5;
  // 별은 원근보다 느리게 커진다. 빛 안개는 넓이라 원근 그대로 커진다
  float size = haze ? aLook.x * scale : aLook.x * pow(scale, 0.65);
  float alpha = aLook.y * e * presence;

  float lit = max(light, 0.0);
  float dim = max(-light, 0.0);
  alpha *= 1.0 + 0.9 * lit - 0.62 * dim;
  size *= 1.0 + 0.25 * lit;
  // 패널을 읽는 동안은 전체를 낮춘다
  // 고른 것이 있을 때 전체를 낮추는 정도(uDim)는 밝힌 주제(고른 연결의 두 주제)에는 걸지 않는다
  alpha *= 1.0 - 0.38 * uDim * (1.0 - min(lit, 1.0));

  float twinkle = aLook.w * uTwinkle * (1.0 - 0.7 * uDim);
  alpha *= 1.0 + twinkle * sin(uTime * (1.1 + fract(aLook.z * 7.13) * 2.3) + aLook.z);

  // 카메라 바로 앞을 지나가는 별은 사라진다 (큰 얼룩이 되지 않게)
  alpha *= smoothstep(30.0, 240.0, depth);

  float px = size * uDpr;
  // 1px보다 작은 별은 크기 대신 밝기를 줄인다 (고해상도에서 반짝이며 뭉개지지 않게)
  if (px < 1.5) {
    alpha *= (px / 1.5) * (px / 1.5);
    px = 1.5;
  }
  gl_PointSize = min(px, uMaxPoint);
  vAlpha = clamp(alpha, 0.0, 1.0);
  vColor = color;
  vSoft = haze ? 1.0 : 0.0;
}
`

export const STAR_FRAGMENT = /* glsl */ `
// 테마를 바꿀 때 겹쳐 나타나는 정도 (평소 1)
uniform float uFade;
varying vec3 vColor;
varying float vAlpha;
varying float vSoft;

void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(c, c);
  if (r2 > 1.0 || vAlpha <= 0.0) discard;
  float a = vSoft > 0.5
    ? exp(-r2 * 3.2) * (1.0 - r2)
    : exp(-r2 * 6.0) + 0.14 * exp(-r2 * 1.7) * (1.0 - r2);
  a *= vAlpha * uFade;
  // 미리 곱한 색을 더한다: 겹친 곳이 자연스럽게 밝아진다
  gl_FragColor = vec4(vColor * a, a);
}
`

/** 테마를 바꿀 때 별 무리의 바탕을 앞 층 위로 깔아 올리는 막 (미리 곱한 색) */
export const VEIL_VERTEX = /* glsl */ `
void main() {
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`

export const VEIL_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uFade;
void main() {
  gl_FragColor = vec4(uColor * uFade, uFade);
}
`
