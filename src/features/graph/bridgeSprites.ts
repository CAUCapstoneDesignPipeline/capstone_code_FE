// 전체 그래프 v2의 색과 스프라이트 (설계서 4.6 "그리기"). 주제 색별 노드·빛 점 그림을 미리 그려 두고 프레임마다 찍는다.
// 어두운 테마는 빛을 더해 겹치고('lighter'), 밝은 테마는 일반 합성에 옅은 색 후광을 쓴다.
import type { Theme } from '../../lib/theme'
import type { TopicColorKey } from '../../lib/topicColors'

export type Rgb = readonly [number, number, number]

// 하이라이트와 그늘에 섞는 색. 순백·순흑 대신 Oura 팔레트의 가장 밝은 면(#fbf7f0)과 글자색(#1c1b1a)을 쓴다
const WHITE: Rgb = [251, 247, 240]
const BLACK: Rgb = [28, 27, 26]

export function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
}

export function rgba(c: Rgb, alpha = 1): string {
  return `rgba(${Math.round(c[0])}, ${Math.round(c[1])}, ${Math.round(c[2])}, ${alpha})`
}

export function toLinear(v: number) {
  const c = v / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

function fromLinear(v: number) {
  const c = v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055
  return Math.max(0, Math.min(255, c * 255))
}

/** sRGB → OKLCH (밝기, 채도, 색상 각) */
export function toOklch(c: Rgb): [number, number, number] {
  const r = toLinear(c[0])
  const g = toLinear(c[1])
  const b = toLinear(c[2])
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  return [L, Math.hypot(A, B), Math.atan2(B, A)]
}

export function fromOklch(L: number, C: number, h: number): Rgb {
  const A = C * Math.cos(h)
  const B = C * Math.sin(h)
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3
  return [
    fromLinear(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    fromLinear(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    fromLinear(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ]
}

/**
 * 두 주제 색을 잇는 선의 색 띠. RGB로 섞으면 보색 사이가 회색으로 탁해지므로
 * 색상 각을 가까운 쪽으로 돌려 가며 섞는다 (OKLCH). 한쪽이 무채색이면 다른 쪽의 색상을 따른다.
 */
export function blendStops(a: Rgb, b: Rgb, steps = 6): string[] {
  const [l0, c0, h0] = toOklch(a)
  const [l1, c1, h1] = toOklch(b)
  const from = c0 < 0.03 ? h1 : h0
  const to = c1 < 0.03 ? h0 : h1
  let turn = to - from
  if (turn > Math.PI) turn -= Math.PI * 2
  if (turn < -Math.PI) turn += Math.PI * 2
  const stops: string[] = []
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    stops.push(rgba(fromOklch(l0 + (l1 - l0) * t, c0 + (c1 - c0) * t, from + turn * t)))
  }
  return stops
}

const tokens = new Map<string, Rgb>()
let probe: HTMLSpanElement | null = null

/** CSS 색 토큰을 숫자로 읽는다. 토큰 값은 테마에 따라서만 바뀐다. theme은 지금 <html data-theme>과 같아야 한다 */
function readToken(token: string, theme: Theme): Rgb | null {
  const key = `${theme}:${token}`
  const cached = tokens.get(key)
  if (cached) return cached
  const declared = getComputedStyle(document.documentElement).getPropertyValue(`--${token}`)
  if (!declared.trim()) return null
  if (!probe) {
    probe = document.createElement('span')
    probe.style.display = 'none'
    document.body.append(probe)
  }
  probe.style.color = `var(--${token})`
  const parts = getComputedStyle(probe).color.match(/[\d.]+/g)
  if (!parts || parts.length < 3) return null
  const rgb: Rgb = [Number(parts[0]), Number(parts[1]), Number(parts[2])]
  tokens.set(key, rgb)
  return rgb
}

export interface BridgePalette {
  theme: Theme
  /** 화면 바탕 */
  canvas: Rgb
  ink: Rgb
  /** 말풍선·배지처럼 바탕 위로 뜬 면 */
  raised: Rgb
  /** 빛(후광, 선의 번짐, 빛 점)을 겹치는 합성 방식 */
  glow: GlobalCompositeOperation
  /** 캔버스 글자에 쓰는 글꼴 목록 */
  font: string
}

const palettes = new Map<Theme, BridgePalette>()

const FALLBACK: Record<Theme, { canvas: Rgb; ink: Rgb; raised: Rgb }> = {
  light: { canvas: [247, 241, 232], ink: [28, 27, 26], raised: [251, 247, 240] },
  dark: { canvas: [20, 16, 12], ink: [247, 241, 232], raised: [42, 34, 27] },
}

export function bridgePalette(theme: Theme): BridgePalette {
  const cached = palettes.get(theme)
  if (cached) return cached
  const font = getComputedStyle(document.documentElement).getPropertyValue('--font-ui').trim()
  const palette: BridgePalette = {
    theme,
    canvas: readToken('color-canvas', theme) ?? FALLBACK[theme].canvas,
    ink: readToken('color-ink', theme) ?? FALLBACK[theme].ink,
    raised: readToken('color-surface-raised', theme) ?? FALLBACK[theme].raised,
    glow: theme === 'dark' ? 'lighter' : 'source-over',
    font: font || 'sans-serif',
  }
  palettes.set(theme, palette)
  return palette
}

/** 주제 색. 토큰이 없는 칸은 기타 색으로 돌린다 */
export function topicRgb(key: TopicColorKey, theme: Theme): Rgb {
  return (
    readToken(`color-${key}`, theme) ??
    readToken('color-topic-other', theme) ??
    (theme === 'dark' ? [168, 165, 160] : [110, 106, 99])
  )
}

/** 선과 배지 테두리에 쓰는 색. 밝은 테마에서는 바탕과 대비가 나게 조금 가라앉힌다 */
export function strokeRgb(key: TopicColorKey, theme: Theme): Rgb {
  const color = topicRgb(key, theme)
  return theme === 'dark' ? mix(color, WHITE, 0.06) : mix(color, BLACK, 0.1)
}

/**
 * 라이트 테마의 색유리 구슬에 쓰는 색 (주제색·라벨 설계서 10장 G3 "짙은 색유리 구슬").
 * 모두 주제 색과 같은 색상(OKLCH h)에서 밝기만 정한다. 검정을 섞지 않고 채도를 회색 쪽으로 빼지 않는다.
 * tint: 유리에 도는 색, deep: 빛 쪽 가장자리의 같은 색 그늘, shadow: 바닥 그림자, sand: 유리 아래 비치는 사구 색 (굴절 없는 대체 그림)
 */
export interface GlassTones {
  tint: Rgb
  deep: Rgb
  shadow: Rgb
  sand: Rgb
}

/** 유리에 도는 색의 세기 (G3: 0.68). 나머지는 아래 모래가 비친다 */
export const GLASS_TINT = 0.68

export function glassTones(color: Rgb): GlassTones {
  const [, C, h] = toOklch(color)
  return {
    tint: fromOklch(0.76, Math.min(0.115, C * 1.15), h),
    deep: fromOklch(0.6, Math.min(0.12, C * 1.15), h),
    shadow: fromOklch(0.62, Math.min(0.09, C), h),
    sand: fromOklch(0.87, Math.min(0.075, C * 0.9), h),
  }
}

/** 스프라이트의 몸통 반지름 (px). 화면 배율 2배, 확대 2배까지 또렷하다 */
const BODY_RADIUS = 96
const HALO_SIZE = 256
const DOT_SIZE = 64

/** 후광 스프라이트 한 변 ÷ 노드 지름 */
export const HALO_SPREAD = 2.3
/** 다크 테마의 빛나는 핵: 스프라이트 반지름 ÷ 노드 반지름 (빛이 노드 바깥으로 번지는 거리) */
const CORE_REACH = 2.6
/** 라이트 테마의 유리구슬 대체 그림: 바닥 그림자 자리까지 덮는 반지름 ÷ 노드 반지름 */
const GLASS_REACH = 1.6

export interface NodeSprite {
  /** 몸통. 한 변이 노드 지름 × bodyScale이 되게 찍는다 */
  body: HTMLCanvasElement
  bodyScale: number
  /** 몸통을 겹치는 합성 방식. 다크 테마의 핵은 빛을 더하고('lighter'), 라이트 테마의 유리는 덮는다 */
  blend: GlobalCompositeOperation
  /** 고르거나 올렸을 때의 후광. 한 변이 노드 지름 × HALO_SPREAD가 되게 찍는다. palette.glow로 합성한다 */
  halo: HTMLCanvasElement
  color: Rgb
}

const nodeSprites = new Map<string, NodeSprite>()
const sparkSprites = new Map<string, HTMLCanvasElement>()
const dotSprites = new Map<string, HTMLCanvasElement>()

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  return [canvas, canvas.getContext('2d')!]
}

/**
 * 다크 테마의 빛나는 핵 (Figma TC-12 C). 테두리·하이라이트 점·반사광 없이, 가운데가 가장 밝고(주제 색에 흰빛을 섞음)
 * 바깥으로 주제 색 빛이 번지며 사라진다. 빛을 더해 겹친다
 */
function drawCore(color: Rgb): HTMLCanvasElement {
  const size = Math.ceil(BODY_RADIUS * CORE_REACH) * 2
  const [canvas, ctx] = makeCanvas(size)
  const c = size / 2
  const g = ctx.createRadialGradient(c, c, 0, c, c, c)
  // [노드 반지름 단위의 거리, 흰빛을 섞는 정도, 불투명도]
  const stops: [number, number, number][] = [
    [0, 0.9, 1],
    [0.16, 0.72, 1],
    [0.4, 0.3, 0.95],
    [0.7, 0.08, 0.7],
    [1, 0, 0.42],
    [1.4, 0, 0.17],
    [1.9, 0, 0.055],
    [CORE_REACH, 0, 0],
  ]
  for (const [at, white, alpha] of stops)
    g.addColorStop(at / CORE_REACH, rgba(mix(color, WHITE, white), alpha))
  ctx.fillStyle = g
  ctx.fillRect(0, 0, size, size)
  return canvas
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)

/**
 * 라이트 테마의 색유리 구슬 대체 그림 (모래 셰이더를 쓸 수 없을 때). 굴절 없이 사구 색이 비치는 짙은 색유리의 면을 그린다.
 * 가장자리는 선이 아니라 빛 쪽(왼쪽 위)의 같은 색 그늘, 빛 반대쪽에 고이는 밝은 부분, 바닥 그림자로 만든다.
 * 하이라이트는 넓고 아주 옅다. 수치는 sandGlass 셰이더(GLASS_FRAGMENT)와 같다
 */
function drawGlass(color: Rgb, canvasRgb: Rgb): HTMLCanvasElement {
  const r = BODY_RADIUS
  const half = Math.ceil(r * GLASS_REACH)
  const size = half * 2
  const [canvas, ctx] = makeCanvas(size)
  const tones = glassTones(color)

  // 바닥 그림자: 빛 반대쪽(오른쪽 아래)으로 비킨 흐린 얼룩
  ctx.save()
  ctx.filter = `blur(${(r * 0.16).toFixed(1)}px)`
  ctx.fillStyle = rgba(tones.shadow, 0.32)
  ctx.beginPath()
  ctx.ellipse(half + r * 0.38, half + r * 0.58, r * 0.92, r * 0.86, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  const image = ctx.getImageData(0, 0, size, size)
  const data = image.data
  const sand = mix(canvasRgb, tones.sand, 0.7)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x + 0.5 - half
      const dy = y + 0.5 - half
      const dist = Math.hypot(dx, dy)
      const cover = clamp(r - dist + 0.5, 0, 1)
      if (cover <= 0) continue
      const rho = clamp(dist / r, 0, 1)
      // 유리 아래 비치는 사구 (가운데로 갈수록 확대되어 옅게 퍼진다고 보고 고르게 둔다)
      let col = mix(sand, tones.tint, GLASS_TINT)
      const side = clamp((dx + dy) / (r * 1.4), -1, 1)
      const shade = clamp(-side, 0, 1) ** 1.3 * rho ** 2.5 * 0.32
      col = mix(col, tones.deep, shade)
      const caustic =
        clamp(side, 0, 1) ** 1.4 *
        clamp((rho - 0.35) / 0.45, 0, 1) *
        clamp((1 - rho) / 0.1, 0, 1) *
        0.5
      col = mix(col, WHITE, caustic)
      const hl =
        Math.exp(-(((dx + r * 0.36) / (r * 0.42)) ** 2 + ((dy + r * 0.42) / (r * 0.3)) ** 2)) * 0.16
      col = mix(col, WHITE, hl)
      const i = (y * size + x) * 4
      const a = data[i + 3] / 255
      // 그림자 위에 덮는다
      const out = a * (1 - cover) + cover
      for (let k = 0; k < 3; k++)
        data[i + k] = out > 0 ? (col[k] * cover + data[i + k] * a * (1 - cover)) / out : 0
      data[i + 3] = out * 255
    }
  }
  ctx.putImageData(image, 0, 0)
  return canvas
}

/**
 * 고르거나 올렸을 때의 후광. 다크 테마는 주제 색 빛이 번지고(빛을 더한다),
 * 라이트 테마는 유리를 가리지 않게 가장자리 바깥에만 옅은 주제 색 빛이 돈다
 */
function drawHalo(color: Rgb, theme: Theme): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas(HALO_SIZE)
  const c = HALO_SIZE / 2
  const body = c / HALO_SPREAD
  if (theme === 'dark') {
    const g = ctx.createRadialGradient(c, c, body * 0.7, c, c, c)
    const stops: [number, number][] = [
      [0, 1],
      [0.12, 0.74],
      [0.28, 0.42],
      [0.5, 0.17],
      [0.74, 0.05],
      [1, 0],
    ]
    for (const [at, a] of stops) g.addColorStop(at, rgba(color, 0.5 * a))
    ctx.fillStyle = g
  } else {
    const glow = glassTones(color).tint
    const g = ctx.createRadialGradient(c, c, 0, c, c, c)
    const edge = body / c
    // 선으로 읽히지 않게 가장자리에서 바로 꺾이지 않고 넓게 퍼지며 사라진다
    g.addColorStop(0, rgba(glow, 0))
    g.addColorStop(edge * 0.7, rgba(glow, 0))
    g.addColorStop(edge, rgba(glow, 0.42))
    g.addColorStop(edge + (1 - edge) * 0.2, rgba(glow, 0.3))
    g.addColorStop(edge + (1 - edge) * 0.5, rgba(glow, 0.12))
    g.addColorStop(edge + (1 - edge) * 0.8, rgba(glow, 0.03))
    g.addColorStop(1, rgba(glow, 0))
    ctx.fillStyle = g
  }
  ctx.fillRect(0, 0, HALO_SIZE, HALO_SIZE)
  return canvas
}

/**
 * 주제·노트 노드 스프라이트. 다크 테마는 빛나는 핵, 라이트 테마는 색유리 구슬의 대체 그림이다.
 * 연결 없는 주제도 같은 그림을 작은 점으로 찍는다 (회색을 섞지 않는다)
 */
export function nodeSprite(key: TopicColorKey, theme: Theme): NodeSprite {
  const id = `${theme}:${key}`
  const cached = nodeSprites.get(id)
  if (cached) return cached
  const color = topicRgb(key, theme)
  const dark = theme === 'dark'
  const sprite: NodeSprite = {
    body: dark ? drawCore(color) : drawGlass(color, bridgePalette(theme).canvas),
    bodyScale: dark ? CORE_REACH : GLASS_REACH,
    blend: dark ? 'lighter' : 'source-over',
    halo: drawHalo(color, theme),
    color,
  }
  nodeSprites.set(id, sprite)
  return sprite
}

/**
 * 선을 따라 흐르는 빛 점. 어두운 테마는 흰 심에 주제 색 번짐을 더해 겹치고,
 * 밝은 테마는 흰 심을 주제 색 고리와 옅은 후광으로 감싼 구슬이다 (밝은 바탕에서는 빛을 더할 수 없다).
 */
export function dotSprite(key: TopicColorKey, theme: Theme): HTMLCanvasElement {
  const id = `${theme}:${key}`
  const cached = dotSprites.get(id)
  if (cached) return cached
  const [canvas, ctx] = makeCanvas(DOT_SIZE)
  const c = DOT_SIZE / 2
  const color = topicRgb(key, theme)
  const g = ctx.createRadialGradient(c, c, 0, c, c, c)
  if (theme === 'dark') {
    g.addColorStop(0, rgba(WHITE, 1))
    g.addColorStop(0.1, rgba(mix(color, WHITE, 0.7), 0.95))
    g.addColorStop(0.26, rgba(color, 0.5))
    g.addColorStop(0.55, rgba(color, 0.14))
    g.addColorStop(1, rgba(color, 0))
  } else {
    const deep = mix(color, BLACK, 0.18)
    g.addColorStop(0, rgba(WHITE, 1))
    g.addColorStop(0.07, rgba(mix(deep, WHITE, 0.75), 1))
    g.addColorStop(0.15, rgba(deep, 0.96))
    g.addColorStop(0.24, rgba(deep, 0.8))
    g.addColorStop(0.36, rgba(color, 0.26))
    g.addColorStop(0.7, rgba(color, 0.06))
    g.addColorStop(1, rgba(color, 0))
  }
  ctx.fillStyle = g
  ctx.fillRect(0, 0, DOT_SIZE, DOT_SIZE)
  dotSprites.set(id, canvas)
  return canvas
}

/**
 * 선이 그려질 때 끝을 이끄는 빛과 새 선을 훑는 빛. 빛 점보다 크게 찍으므로 심 없이 부드럽게 번지기만 한다.
 * 밝은 테마에서는 흰빛 대신 짙은 주제 색이 번진다.
 */
export function sparkSprite(key: TopicColorKey, theme: Theme): HTMLCanvasElement {
  const id = `${theme}:${key}`
  const cached = sparkSprites.get(id)
  if (cached) return cached
  const [canvas, ctx] = makeCanvas(DOT_SIZE)
  const c = DOT_SIZE / 2
  const color = topicRgb(key, theme)
  const g = ctx.createRadialGradient(c, c, 0, c, c, c)
  if (theme === 'dark') {
    g.addColorStop(0, rgba(mix(color, WHITE, 0.8), 0.9))
    g.addColorStop(0.16, rgba(mix(color, WHITE, 0.35), 0.6))
    g.addColorStop(0.45, rgba(color, 0.18))
    g.addColorStop(1, rgba(color, 0))
  } else {
    const deep = mix(color, BLACK, 0.12)
    g.addColorStop(0, rgba(deep, 0.85))
    g.addColorStop(0.18, rgba(deep, 0.5))
    g.addColorStop(0.5, rgba(color, 0.14))
    g.addColorStop(1, rgba(color, 0))
  }
  ctx.fillStyle = g
  ctx.fillRect(0, 0, DOT_SIZE, DOT_SIZE)
  sparkSprites.set(id, canvas)
  return canvas
}
