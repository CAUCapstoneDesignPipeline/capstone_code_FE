// 라이트 모드 모래알 셰이더. 알갱이 전체를 점 구름 하나로 한 번에 그린다 (미리 곱한 색의 over 합성).
// 알갱이의 자리 계산은 sandModel의 position 뜻과 starfieldCamera의 좌표(그래프 좌표, y 아래쪽, z 화면 쪽)를 따른다.
// 빛은 왼쪽 위에서 비스듬히 온다. 화면 좌표(y 아래쪽)와 점의 gl_PointCoord(원점 왼쪽 위)가 같은 방향이라 같은 벡터를 쓴다.
import { LINK_STATE_GLSL } from './fieldEngine'
import { SWEEP_READ_GLSL } from './sandSweep'
import {
  CRESCENT_BITE,
  CRESCENT_OFFSET,
  STAR_ARMS,
  STAR_DEPTH,
  WIND as WIND_DIR,
} from './sandModel'
import { MAX_LINKS, MAX_TOPICS } from './starfieldModel'

/** 그림자 자리를 내려고 점을 알갱이보다 이만큼 크게 그린다 */
export const GRAIN_PAD = 1.35

const LIGHT = 'normalize(vec3(-0.45, -0.55, 0.7))'
const REPOSE = Math.tan((34 * Math.PI) / 180).toFixed(4)
/** 바람 방향 (그래프 좌표, 단위 벡터). 바닥 물결 줄(22, 5)에 수직으로 분다 (sandModel의 WIND) */
const WIND = `vec2(${WIND_DIR[0]}, ${WIND_DIR[1]})`

/**
 * 둔덕의 생김새 (sandModel의 duneSdf, duneHeightAt와 같은 식). dune = (밑면 반지름, 꼭대기 높이, 생김새, 팔을 돌린 각).
 * 생김새 0 돔, 1 성사구(팔 다섯), 2 바르한(바람 아래쪽이 파인 초승달)
 */
const DUNE_SHAPE = /* glsl */ `
float duneSdf(vec2 p, vec4 dune) {
  float R = max(1.0, dune.x);
  float r = length(p);
  if (dune.z > 0.5 && dune.z < 1.5) {
    float edge = R * (0.86 + ${STAR_DEPTH.toFixed(3)} * cos(${STAR_ARMS.toFixed(1)} * atan(p.y, p.x) + dune.w));
    return (r - edge) * 0.8;
  }
  if (dune.z > 1.5) {
    vec2 c = ${WIND} * ${CRESCENT_OFFSET.toFixed(3)} * R;
    return max(r - R, ${CRESCENT_BITE.toFixed(3)} * R - length(p - c));
  }
  return r - R;
}
float duneHeightAt(vec2 p, vec4 dune) {
  float inside = -duneSdf(p, dune);
  if (inside <= 0.0) return 0.0;
  float H = dune.y;
  float a = ${REPOSE} * inside;
  float k = 0.6 * H;
  float hh = max(k - abs(a - H), 0.0) / max(k, 1e-4);
  return max(0.0, min(a, H) - hh * hh * k / 4.0);
}
`
/** 바람에 밀리는 바닥 알갱이가 한 번에 가는 거리 (px) */
const DRIFT = '36.0'
/** 들어올 때 알갱이가 떨어지기 시작하는 높이 (px) */
const FALL = '90.0'

/**
 * 둔덕 비탈의 명암. shade는 평평한 면을 1로 둔 빛의 세기다. 빛을 향한 비탈(> 1)만 밝은 면 색 쪽으로 밝히고
 * 반대쪽은 어둡게 하지 않는다: 둔덕 색의 휘도 하한이 라벨과 선의 대비를 지킨다 (완료 기준 3)
 */
const SLOPE_LIGHT = /* glsl */ `
vec3 slopeLight(vec3 color, float shade) {
  return mix(color, vec3(0.984, 0.969, 0.941), clamp((shade - 1.0) * 1.3, 0.0, 0.65));
}
`

export const SAND_VERTEX = /* glsl */ `
${SLOPE_LIGHT}
uniform vec4 uTopics[${MAX_TOPICS}];
uniform vec4 uLinks[${MAX_LINKS}];
uniform vec3 uEye;
uniform float uFocal;
uniform float uTime;
uniform float uEnter;
uniform float uDim;
uniform float uDpr;
uniform float uMaxPoint;
uniform vec2 uWrap;
uniform float uBlur;
uniform float uSpark;
uniform vec3 uSand;
// 주제마다 둔덕의 (밑면 반지름, 꼭대기 높이). 바닥 알갱이가 둔덕 아래에 묻히게 한다
uniform vec4 uDunes[${MAX_TOPICS}];
uniform int uDuneCount;
uniform vec2 uTilt;
${DUNE_SHAPE}
uniform sampler2D uSweep;
uniform float uSweepCover;
uniform float uSweepOn;

attribute vec4 aRef;
attribute vec4 aLook;
attribute vec4 aShape;
attribute vec4 aMotion;
attribute vec3 aColor;
attribute vec3 aColor2;
attribute vec2 aSlope;

varying vec3 vColor;
varying float vAlpha;
varying vec4 vShape;
varying float vPhase;
varying float vFacet;
varying float vSpark;
varying float vEdge;
varying float vSize;
${LINK_STATE_GLSL}
${SWEEP_READ_GLSL}
vec3 toLinear(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
}

vec3 fromLinear(vec3 c) {
  c = max(c, 0.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

vec3 oklab(vec3 srgb) {
  vec3 c = toLinear(srgb);
  float l = pow(0.4122214708 * c.r + 0.5363325363 * c.g + 0.0514459929 * c.b, 1.0 / 3.0);
  float m = pow(0.2119034982 * c.r + 0.6806995451 * c.g + 0.1073969566 * c.b, 1.0 / 3.0);
  float s = pow(0.0883024619 * c.r + 0.2817188376 * c.g + 0.6299787005 * c.b, 1.0 / 3.0);
  return vec3(
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  );
}

vec3 srgb(vec3 o) {
  float l = o.x + 0.3963377774 * o.y + 0.2158037573 * o.z;
  float m = o.x - 0.1055613458 * o.y - 0.0638541728 * o.z;
  float s = o.x - 0.0894841775 * o.y - 1.291485548 * o.z;
  l = l * l * l;
  m = m * m * m;
  s = s * s * s;
  return clamp(fromLinear(vec3(
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
  )), 0.0, 1.0);
}

void main() {
  float kind = aRef.x;
  vec3 p = position;
  float light = 0.0;
  float presence = 1.0;
  vec3 color = aColor;

  // 들어올 때: 알갱이가 위에서 떨어져 한 번 작게 튀고 앉는다 (둔덕은 가운데 알갱이부터)
  float e = clamp((uEnter - aMotion.y) / 0.9, 0.0, 1.0);
  float drop = e < 0.72 ? 1.0 - (e / 0.72) * (e / 0.72) : 0.09 * sin(3.14159265 * (e - 0.72) / 0.28);
  float show = smoothstep(0.0, 0.15, e);

  if (kind < 0.5) {
    // 바닥 알갱이. 약 10%는 바람에 밀려 가며 살짝 뛰어오른다 (닫힌 식이라 시간이 아무리 흘러도 같은 범위다)
    if (aMotion.x > 0.0) {
      float u = fract(uTime * aMotion.x / ${DRIFT} + aLook.z / 6.2831853);
      p.xy += ${WIND} * (u - 0.5) * ${DRIFT};
      p.z += sin(3.14159265 * u) * 1.5;
      show *= sin(3.14159265 * u);
    }
    // 카메라 둘레의 넓이 uWrap 안으로 돌려 써서 어디로 옮겨도 비지 않는다 (경계는 화면 밖이다)
    vec2 halfWrap = 0.5 * uWrap;
    p.xy = uEye.xy + mod(p.xy - uEye.xy + halfWrap, uWrap) - halfWrap;
    // 둔덕 밑면 안에 떨어진 알갱이는 둔덕에 묻혀 보이지 않는다
    for (int i = 0; i < ${MAX_TOPICS}; i++) {
      if (i >= uDuneCount) break;
      vec4 topic = uTopics[i];
      if (topic.w <= 0.0) continue;
      float d = duneSdf(p.xy - topic.xy, uDunes[i]) / max(1.0, uDunes[i].x);
      presence = min(presence, mix(1.0, smoothstep(-0.18, 0.0, d), topic.w));
    }
    p.z += drop * ${FALL};
  } else if (kind < 1.5) {
    // 둔덕: 주제 원의 지금 자리에 놓인다. 둔덕은 돌지 않는다 (그리는 순서가 높이 순으로 남는다)
    vec4 topic = uTopics[int(aRef.y)];
    vec3 local = position;
    if (aMotion.x > 0.0) {
      // 약 5%는 꼭대기 가장자리에서 밑면까지 비탈을 굴러 내린다 (점점 빨라진다)
      float u = fract(uTime * aMotion.x + aLook.z / 6.2831853);
      float run = u * u;
      local.xy += aMotion.zw * run;
      local.z *= 1.0 - run;
      show *= smoothstep(0.0, 0.1, u) * (1.0 - smoothstep(0.85, 1.0, u));
    }
    p = vec3(topic.xy + local.xy, local.z + drop * ${FALL});
    light = topic.z;
    presence = topic.w;
    // 사라질 때(주제가 장면에서 빠질 때) 알갱이가 바람에 흩어진다
    p.xy += ${WIND} * (1.0 - presence) * 40.0 * (0.5 + fract(aLook.z * 3.7));
  } else {
    // 둔덕 사이로 날리는 띠: 그래프의 선과 같은 2차 곡선을 따라 출발 주제에서 도착 주제로 간다
    vec4 A = uTopics[int(aRef.y)];
    vec4 B = uTopics[int(aRef.z)];
    vec4 L = uLinks[int(aRef.w)];
    float len = max(40.0, distance(A.xy, B.xy));
    // 이해 안 됨: 알갱이가 멈칫거리며 간다 (빠르기가 0 가까이까지 떨어졌다 돌아온다)
    float clock = uTime + aMotion.z * 0.42 * sin(uTime * 2.3 + aLook.z);
    float t = fract(position.x + clock * aMotion.x / len);
    vec2 P = mix(mix(A.xy, L.xy, t), mix(L.xy, B.xy, t), t);
    vec2 d = 2.0 * (1.0 - t) * (L.xy - A.xy) + 2.0 * t * (B.xy - L.xy);
    vec2 n = normalize(vec2(-d.y, d.x) + vec2(1e-5, 0.0));
    // 양 끝에서 넓어져 둔덕에 섞인다
    float widen = 0.6 + 0.8 * (1.0 - sin(3.14159265 * t));
    p = vec3(P + n * position.y * widen, position.z);
    light = L.z;
    presence = linkPresence(L.w) * min(A.w, B.w);
    // 선이 그려지는 만큼 출발 쪽부터 날린다
    float drawn = linkDrawn(L.w);
    show = drawn >= 1.0 ? 1.0 : 1.0 - smoothstep(drawn - 0.06, drawn, t);
    // 이해 안 됨: 띠가 군데군데 끊긴다
    if (aMotion.z > 0.5) show *= smoothstep(0.3, 0.42, fract(t * 6.0 + aLook.z));
    // 출발 색에서 도착 색으로 섞는다. OKLab에서 섞어 가운데가 탁해지지 않게 한다
    color = srgb(mix(oklab(aColor), oklab(aColor2), t));
  }

  if (kind < 1.5) {
    // 쓸기 자국: 알갱이가 골에서 둑 쪽으로 밀려나고, 골에서는 가라앉고 둑에서는 솟는다
    p.xy += sweepSlope(p.xy) * 18.0;
    p.z += sweepAt(p.xy).x;
  }

  float depth = uEye.z - p.z;
  gl_Position = projectionMatrix * viewMatrix * vec4(p.x, -p.y, p.z, 1.0);
  vShape = aShape;
  vPhase = aLook.z;
  // 햇빛 반짝임: 알갱이의 면이 천천히 돌고 포인터 기울임에도 돈다 (낮은 등급에서는 멈춘다)
  vFacet = aLook.z + uSpark * (uTime * 0.5 * (fract(aLook.z * 3.1) - 0.5) + dot(uTilt, vec2(1.6, 1.1)));
  if (depth <= 1.0 || presence <= 0.0 || show <= 0.0) {
    gl_PointSize = 0.0;
    vAlpha = 0.0;
    vColor = color;
    vSpark = 0.0;
    vEdge = 1.0;
    vSize = 0.0;
    return;
  }

  float scale = uFocal / depth;
  float size = aLook.x * scale;
  float alpha = aLook.y * presence * show;

  float lit = max(light, 0.0);
  float dim = max(-light, 0.0);
  if (kind > 0.5 && kind < 1.5) {
    // 둔덕 비탈의 명암: 빛을 향한 비탈은 밝아지고 반대쪽은 거의 그대로다 (라벨과 선 아래가 어두워지지 않게)
    vec3 n = normalize(vec3(-aSlope.x, -aSlope.y, 1.0));
    vec3 sun = ${LIGHT};
    color = slopeLight(color, dot(n, sun) / sun.z);
  }
  // 밝힌 둔덕·띠는 모래 바탕에서 조금 더 멀어지고, 나머지는 모래 바탕 쪽으로 채도가 빠진다
  color = mix(uSand, color, 1.0 + 0.3 * lit);
  // 고른 것이 있을 때 전체를 낮추는 정도(uDim)는 밝힌 주제에는 걸지 않는다: 고른 연결의 두 주제는 원래 색으로 남는다
  color = mix(color, uSand, 0.55 * dim + 0.3 * uDim * (1.0 - min(lit, 1.0)));
  alpha *= 1.0 - 0.25 * dim;
  vSpark = aLook.w * uSpark * (1.0 + 1.2 * lit) * (1.0 - 0.6 * uDim * (1.0 - min(lit, 1.0)));

  // 초점은 바닥(z = 0)에 맞춘다. 높이 있는 알갱이는 착란원만큼 커지고 옅어진다
  float coc = abs(p.z) * uBlur * scale;
  alpha *= (size * size) / ((size + coc) * (size + coc));
  float px = (size + coc) * uDpr;
  // 1.5px보다 작은 알갱이는 크기 대신 불투명도를 줄인다 (고해상도에서 반짝이며 뭉개지지 않게)
  if (px < 1.5) {
    alpha *= (px / 1.5) * (px / 1.5);
    px = 1.5;
  }
  // 가장자리의 부드러움: 화면 1px에 흐림을 더한다 (알갱이 반지름을 1로 둔 단위)
  vEdge = max(2.0 / px, coc / (size + coc));
  vSize = px;
  px *= ${GRAIN_PAD.toFixed(2)};
  gl_PointSize = min(px, uMaxPoint);
  vAlpha = clamp(alpha, 0.0, 1.0);
  vColor = color;
}
`

export const SAND_FRAGMENT = /* glsl */ `
// 테마를 바꿀 때 겹쳐 나타나는 정도 (평소 1)
uniform float uFade;
uniform float uShadow;
uniform float uHighlight;
uniform vec3 uShadowColor;
uniform vec3 uRaised;

varying vec3 vColor;
varying float vAlpha;
varying vec4 vShape;
varying float vPhase;
varying float vFacet;
varying float vSpark;
varying float vEdge;
varying float vSize;

/** 알갱이 모양 안에서의 거리 (1이 가장자리). 돌린 타원에 2·3차 물결을 더한 모양이다 */
float grain(vec2 q) {
  float c = cos(vShape.y);
  float s = sin(vShape.y);
  vec2 r = vec2(c * q.x + s * q.y, -s * q.x + c * q.y);
  r.y /= vShape.x;
  float th = atan(r.y, r.x);
  float rim = 1.0 + vShape.z * cos(2.0 * th + vPhase) + vShape.w * cos(3.0 * th + vPhase * 1.7);
  return length(r) * (1.0 + vShape.z + vShape.w) / rim;
}

void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  if (vAlpha <= 0.0) discard;
  vec2 q = c * ${GRAIN_PAD.toFixed(2)};
  float d = grain(q);
  float body = 1.0 - smoothstep(1.0 - vEdge, 1.0 + vEdge * 0.5, d);
  // 그림자: 빛 반대쪽(오른쪽 아래)으로 비킨 같은 모양을 흐리게 깐다
  float ds = grain(q - vec2(0.22, 0.27));
  // 화면에서 3px보다 작은 알갱이는 그림자가 먼지처럼 보여 줄인다
  float shade = (1.0 - smoothstep(0.7, 1.25, ds)) * uShadow * smoothstep(1.5, 4.0, vSize);
  if (body <= 0.0 && shade <= 0.002) discard;

  // 알갱이를 타원체로 보고 감싸는 빛을 준다 (어두운 쪽도 너무 꺼지지 않게)
  vec3 sun = ${LIGHT};
  float dd = min(d, 1.0);
  vec3 n = vec3(normalize(q + vec2(1e-5)) * dd, sqrt(max(0.0, 1.0 - dd * dd)));
  float wrap = (dot(n, sun) + 0.5) / 1.5;
  vec3 color = vColor * mix(0.94, 1.06, wrap);
  // 하이라이트: 알갱이마다 면이 조금씩 다른 쪽을 보고 있어 일부만 빛난다
  vec3 facet = normalize(n + vec3(cos(vFacet), sin(vFacet), 0.0) * 0.35);
  float spec = pow(max(dot(facet, normalize(sun + vec3(0.0, 0.0, 1.0))), 0.0), 28.0);
  color = mix(color, uRaised, clamp(spec * uHighlight * (0.45 + vSpark), 0.0, 1.0));

  float a = body * vAlpha * uFade;
  float sa = shade * vAlpha * uFade;
  // 미리 곱한 색: 알갱이를 그림자 위에 얹는다
  gl_FragColor = vec4(color * a + uShadowColor * sa * (1.0 - a), a + sa * (1.0 - a));
}
`

/**
 * 둔덕의 몸: 주제마다 사각형 하나에 접지 그림자와 매끈한 둔덕 면을 그린다. 알갱이는 이 위에 얹혀 결을 낸다.
 * 높이 h(r) = min(H, tan34°·(R − r))의 비탈 법선으로 빛을 계산해 둔덕이 솟아 보이게 한다
 */
export const DUNE_VERTEX = /* glsl */ `
uniform vec4 uTopics[${MAX_TOPICS}];
uniform vec4 uDunes[${MAX_TOPICS}];
uniform float uEnter;
uniform float uK;

attribute float aSlot;
attribute vec3 aColor;

varying vec2 vLocal;
varying vec3 vColor;
varying float vAlpha;
varying vec4 vDune;
varying float vLight;
varying vec2 vWorld;
varying float vGrain;
varying float vReveal;

// 둔덕 사각형은 그림자 자리까지 덮도록 밑면 반지름보다 넓다
const float REACH = 1.45;

void main() {
  vec4 topic = uTopics[int(aSlot)];
  vec4 dune = uDunes[int(aSlot)];
  float R = max(1.0, dune.x);
  vLocal = position.xy * REACH;
  vec3 p = vec3(topic.xy + vLocal * R, 0.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(p.x, -p.y, 0.0, 1.0);
  vWorld = p.xy;
  // 면의 모래 결은 결 하나가 화면에서 1.5px보다 작아지면 줄인다 (이동할 때 반짝이지 않게)
  vGrain = smoothstep(1.5, 3.0, uK * 1.6);
  // 둔덕은 알갱이보다 조금 먼저 깔린다
  float e = clamp((uEnter - 0.1) / 0.9, 0.0, 1.0);
  e = 1.0 - pow(1.0 - e, 3.0);
  vAlpha = topic.w * smoothstep(0.0, 0.3, e);
  vReveal = e;
  vColor = aColor;
  vDune = dune;
  vLight = topic.z;
}
`

export const DUNE_FRAGMENT = /* glsl */ `
${SLOPE_LIGHT}
uniform vec3 uShadowColor;
uniform vec3 uSand;
uniform float uDim;
uniform float uGround;
uniform float uFade;
uniform float uPass;
uniform sampler2D uSweep;
uniform float uSweepCover;
uniform float uSweepOn;

varying vec2 vLocal;
varying vec3 vColor;
varying float vAlpha;
varying vec4 vDune;
varying float vLight;
varying vec2 vWorld;
varying float vGrain;
varying float vReveal;
${DUNE_SHAPE}

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

${SWEEP_READ_GLSL}

/** 바닥에 고정된 부드러운 값 잡음 (결 하나 = 1.6 그래프 px) */
float grainNoise(vec2 world) {
  vec2 q = world / 1.6;
  vec2 i = floor(q);
  vec2 f = q - i;
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
}

void main() {
  if (vAlpha <= 0.0) discard;
  vec3 sun = ${LIGHT};
  float R = max(1.0, vDune.x);
  // 들어올 때 가운데부터 넓어진다 (생김새를 작게 줄였다가 편다)
  vec2 p = vLocal * R / max(0.001, vReveal);
  // 접지 그림자: 빛 반대쪽(오른쪽 아래)으로 비킨, 같은 생김새의 넓고 흐린 얼룩
  float gd = duneSdf((p - vec2(0.1, 0.13) * R) / 1.2, vDune) / R;
  float ground = (1.0 - smoothstep(-0.55, 0.15, gd)) * uGround;

  // 둔덕 면: 높이의 기울기로 법선을 구한다 (비탈은 바깥·위쪽을 본다)
  float e = 1.0;
  float gx = duneHeightAt(p + vec2(e, 0.0), vDune) - duneHeightAt(p - vec2(e, 0.0), vDune);
  float gy = duneHeightAt(p + vec2(0.0, e), vDune) - duneHeightAt(p - vec2(0.0, e), vDune);
  vec3 n = normalize(vec3(-gx / (2.0 * e), -gy / (2.0 * e), 1.0));
  float shade = dot(n, sun) / sun.z;
  // 쓸기 자국의 비탈도 빛을 받는다
  vec2 sw = sweepSlope(vWorld);
  float relief = dot(normalize(vec3(-sw, 1.0)), sun) / sun.z - 1.0;
  vec3 color = slopeLight(vColor, shade) * (1.0 + 0.3 * relief - 0.05 * sweepAt(vWorld).y);
  // 모래 결: 알갱이 사이로 보이는 면도 매끈하지 않게
  color *= 1.0 + (grainNoise(vWorld) - 0.5) * 0.1 * vGrain;
  float dim = max(-vLight, 0.0);
  float lit = min(max(vLight, 0.0), 1.0);
  color = mix(color, uSand, 0.55 * dim + 0.3 * uDim * (1.0 - lit));
  // 밑면 가장자리는 알갱이가 흩어지며 바닥으로 사라진다
  // 들어올 때 가운데부터 넓어진다
  float body = 1.0 - smoothstep(-0.14, 0.0, duneSdf(p, vDune) / R);
  float a = body * 0.9 * vAlpha * uFade;
  float ga = ground * vAlpha * (1.0 - 0.4 * dim) * uFade;
  // 접지 그림자와 몸을 따로 그린다 (그림자를 먼저 모두 깔아 이웃 둔덕의 몸 위로 그림자가 얹히지 않게)
  if (uPass < 0.5) {
    if (ga <= 0.0) discard;
    gl_FragColor = vec4(uShadowColor * ga, ga);
  } else {
    if (a <= 0.0) discard;
    gl_FragColor = vec4(color * a, a);
  }
}
`
