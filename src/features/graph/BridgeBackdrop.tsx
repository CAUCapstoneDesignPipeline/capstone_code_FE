// 전체 그래프 v2의 배경 캔버스 (설계서 4.6 "레이어"). 먼 별과 옅은 빛을 그리고 포인터 반대쪽으로 조금 움직인다.
// 장식이라 입력을 받지 않는다. 포인터 위치는 window에서 듣는다.
import { useEffect, useImperativeHandle, useRef, type Ref } from 'react'
import type { Theme } from '../../lib/theme'
import styles from './BridgeCanvas.module.css'
import { bridgePalette, fromOklch, mix, rgba, topicRgb, type Rgb } from './bridgeSprites'
import { GRAIN_SIZES, SAND_PALETTE, sandTone } from './sandModel'

export interface BridgeBackdropHandle {
  /** 그래프의 확대·이동 (d3-zoom의 x, y, k). 배경이 깊이에 따라 조금 따라 움직인다 */
  setView: (x: number, y: number, k: number) => void
}

export interface BridgeBackdropProps {
  theme: Theme
  /** true면 패럴랙스를 끄고 가만히 있는 그림만 그린다 (prefers-reduced-motion) */
  still: boolean
  /**
   * 라이트 모드의 모래알 배경을 쓰기로 했는데 WebGL을 쓸 수 없을 때(또는 불러오는 동안) 그리는 2D 모래 배경.
   * 별 대신 그림자가 진 모래 알갱이, 옅은 빛 대신 바람결을 그린다
   */
  sand?: boolean
  ref?: Ref<BridgeBackdropHandle>
}

const MAX_DPR = 2
/** 레이어가 화면 밖으로 넉넉히 나가 있는 폭 (px). 패럴랙스로 밀려도 가장자리가 드러나지 않는다 */
const MARGIN = 48

/** 깊이별 별 레이어. 가까울수록 크고 적고 많이 움직인다 */
const STAR_LAYERS = [
  { per: 5200, size: [0.45, 0.95], alpha: [0.25, 0.6], shift: 7, pan: 0.015 },
  { per: 13000, size: [0.7, 1.3], alpha: [0.4, 0.85], shift: 15, pan: 0.035 },
  { per: 42000, size: [1.1, 1.8], alpha: [0.6, 1], shift: 28, pan: 0.06 },
] as const

/** 옅은 빛의 자리(화면에 대한 비율)와 크기, 색 칸 */
const WASHES = [
  { x: 0.2, y: 0.24, r: 0.62, key: 'topic-1', alpha: 1 },
  { x: 0.84, y: 0.7, r: 0.58, key: 'topic-7', alpha: 0.85 },
  { x: 0.62, y: 0.1, r: 0.4, key: 'topic-2', alpha: 0.5 },
] as const

function mulberry32(seed: number) {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function layerCanvas(width: number, height: number, dpr: number) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * dpr))
  canvas.height = Math.max(1, Math.round(height * dpr))
  const ctx = canvas.getContext('2d')!
  ctx.scale(dpr, dpr)
  return { canvas, ctx }
}

function drawStars(
  layer: (typeof STAR_LAYERS)[number],
  index: number,
  width: number,
  height: number,
  dpr: number,
  theme: Theme,
) {
  const w = width + MARGIN * 2
  const h = height + MARGIN * 2
  const { canvas, ctx } = layerCanvas(w, h, dpr)
  const palette = bridgePalette(theme)
  const random = mulberry32(977 + index * 131)
  const count = Math.min(520, Math.round((w * h) / layer.per))
  // 어두운 테마는 바탕 글자색의 별, 밝은 테마는 연한 회색 점
  const base: Rgb = theme === 'dark' ? palette.ink : mix(palette.ink, palette.canvas, 0.25)
  const strength = theme === 'dark' ? 0.78 : 0.34
  for (let i = 0; i < count; i++) {
    const x = random() * w
    const y = random() * h
    const size = layer.size[0] + random() * (layer.size[1] - layer.size[0])
    const alpha = (layer.alpha[0] + random() * (layer.alpha[1] - layer.alpha[0])) * strength
    const tint = random()
    let color = base
    if (theme === 'dark') {
      // 별 몇 개만 따뜻한 회색(#cabfb0)과 노트 A 금색(#ddaa61) 쪽으로 기울인다
      if (tint < 0.16) color = [202, 191, 176]
      else if (tint > 0.88) color = mix(palette.ink, [221, 170, 97], 0.35)
    }
    if (theme === 'dark' && index === 2 && size > 1.45) {
      // 가까운 큰 별에는 옅은 번짐을 둔다
      const g = ctx.createRadialGradient(x, y, 0, x, y, size * 4.5)
      g.addColorStop(0, rgba(color, alpha * 0.34))
      g.addColorStop(1, rgba(color, 0))
      ctx.fillStyle = g
      ctx.fillRect(x - size * 5, y - size * 5, size * 10, size * 10)
    }
    ctx.fillStyle = rgba(color, alpha)
    ctx.beginPath()
    ctx.arc(x, y, size, 0, Math.PI * 2)
    ctx.fill()
  }
  return canvas
}

/** 2D 모래 배경의 알갱이 한 겹. 왼쪽 위 빛에 맞춰 오른쪽 아래로 옅은 그림자를 둔다 */
function drawGrains(
  layer: (typeof STAR_LAYERS)[number],
  index: number,
  width: number,
  height: number,
  dpr: number,
) {
  const w = width + MARGIN * 2
  const h = height + MARGIN * 2
  const { canvas, ctx } = layerCanvas(w, h, dpr)
  const palette = bridgePalette('light')
  const random = mulberry32(4211 + index * 131)
  const count = Math.min(2600, Math.round((w * h) / (layer.per * 0.22)))
  const tone = sandTone()
  const shadow = mix(SAND_PALETTE.clay, palette.canvas, 0.3)
  for (let i = 0; i < count; i++) {
    const x = random() * w
    const y = random() * h
    const roll = random()
    const group = roll < 0.58 ? 0 : roll < 0.88 ? 1 : 2
    const g = GRAIN_SIZES[group]
    // 2D 배경은 확대·이동을 따라 커지지 않으므로 반지름으로 반쯤 쓴다
    const r = (g.min + random() * (g.max - g.min)) * 0.5 * (0.8 + index * 0.15)
    const mineral = random() < 0.1
    const color: Rgb = mineral
      ? random() < 0.3
        ? SAND_PALETTE.goldDeep
        : SAND_PALETTE.goldPale
      : fromOklch(tone[0] + (random() - 0.5) * 0.08, tone[1] + (random() - 0.5) * 0.03, tone[2])
    const alpha = 0.55 + random() * 0.4
    ctx.fillStyle = rgba(shadow, 0.12 * alpha)
    ctx.beginPath()
    ctx.ellipse(x + r * 0.3, y + r * 0.36, r * 1.05, r * 0.9, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = rgba(color, alpha)
    ctx.beginPath()
    ctx.ellipse(x, y, r, r * (0.7 + random() * 0.3), random() * Math.PI, 0, Math.PI * 2)
    ctx.fill()
    if (r > 1.2) {
      ctx.fillStyle = rgba(palette.raised, 0.45 * alpha)
      ctx.beginPath()
      ctx.arc(x - r * 0.3, y - r * 0.35, r * 0.35, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  return canvas
}

/** 2D 모래 배경의 바람결: 거의 세로로 선 물결 줄. 빛을 받는 쪽은 밝게, 반대쪽은 옅게 어둡게 긋는다 */
function drawRipples(width: number, height: number, dpr: number) {
  const w = width + MARGIN * 2
  const h = height + MARGIN * 2
  const { canvas, ctx } = layerCanvas(w, h, dpr)
  const palette = bridgePalette('light')
  const random = mulberry32(733)
  const shade = mix(SAND_PALETTE.clay, palette.canvas, 0.2)
  const spacing = 23
  for (let x0 = -spacing; x0 < w + spacing; x0 += spacing * (0.85 + random() * 0.3)) {
    const a = random() * 6.283
    const b = random() * 6.283
    const path = (dx: number) => {
      ctx.beginPath()
      for (let y = -8; y <= h + 8; y += 6) {
        const x = x0 + dx + y * 0.23 + 5 * Math.sin(y / 90 + a) + 2.5 * Math.sin(y / 31 + b)
        if (y === -8) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      ctx.stroke()
    }
    ctx.lineWidth = 1.6
    ctx.strokeStyle = rgba(shade, 0.12)
    path(1.4)
    ctx.lineWidth = 1.2
    ctx.strokeStyle = rgba(palette.raised, 0.65)
    path(-1.2)
  }
  return canvas
}

/** 옅은 빛은 흐릿해서 낮은 해상도로 그려 늘려 쓴다 */
function drawWashes(width: number, height: number, theme: Theme) {
  const w = width + MARGIN * 2
  const h = height + MARGIN * 2
  const { canvas, ctx } = layerCanvas(w, h, 0.25)
  const reach = Math.max(w, h)
  const strength = theme === 'dark' ? 0.105 : 0.075
  for (const wash of WASHES) {
    const color = topicRgb(wash.key, theme)
    const cx = wash.x * w
    const cy = wash.y * h
    const r = wash.r * reach
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r)
    g.addColorStop(0, rgba(color, strength * wash.alpha))
    g.addColorStop(0.45, rgba(color, strength * wash.alpha * 0.42))
    g.addColorStop(1, rgba(color, 0))
    ctx.fillStyle = g
    ctx.fillRect(0, 0, w, h)
  }
  return canvas
}

export function BridgeBackdrop({ theme, still, sand = false, ref }: BridgeBackdropProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const viewRef = useRef({ x: 0, y: 0, k: 1 })
  const redrawRef = useRef<() => void>(() => {})

  useImperativeHandle(ref, () => ({
    setView(x, y, k) {
      viewRef.current = { x, y, k }
      redrawRef.current()
    },
  }))

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const palette = bridgePalette(theme)

    let width = 0
    let height = 0
    let dpr = 1
    let stars: HTMLCanvasElement[] = []
    let washes: HTMLCanvasElement | null = null
    // 포인터 위치 (-1 … 1, 가운데가 0). target을 current가 부드럽게 따라간다
    const target = { x: 0, y: 0 }
    const current = { x: 0, y: 0 }
    let frame = 0
    let last = 0

    const draw = () => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, width, height)
      const view = viewRef.current
      const clamp = (v: number) => Math.max(-MARGIN, Math.min(MARGIN, v))
      if (washes) {
        const ox = clamp(-current.x * 10 + view.x * 0.01)
        const oy = clamp(-current.y * 10 + view.y * 0.01)
        ctx.drawImage(washes, ox - MARGIN, oy - MARGIN, width + MARGIN * 2, height + MARGIN * 2)
      }
      // 포인터 가까이에 따라오는 옅은 빛
      const lx = width * (0.5 + current.x * 0.32)
      const ly = height * (0.5 + current.y * 0.32)
      const reach = Math.max(width, height) * 0.55
      const light = ctx.createRadialGradient(lx, ly, 0, lx, ly, reach)
      if (theme === 'dark') {
        ctx.globalCompositeOperation = 'lighter'
        light.addColorStop(0, rgba(palette.ink, 0.05))
        light.addColorStop(0.5, rgba(palette.ink, 0.018))
        light.addColorStop(1, rgba(palette.ink, 0))
      } else {
        light.addColorStop(0, rgba(palette.raised, 0.7))
        light.addColorStop(0.55, rgba(palette.raised, 0.22))
        light.addColorStop(1, rgba(palette.raised, 0))
      }
      ctx.fillStyle = light
      ctx.fillRect(0, 0, width, height)
      ctx.globalCompositeOperation = 'source-over'

      STAR_LAYERS.forEach((layer, i) => {
        const image = stars[i]
        if (!image) return
        const ox = clamp(-current.x * layer.shift + view.x * layer.pan)
        const oy = clamp(-current.y * layer.shift + view.y * layer.pan)
        ctx.drawImage(image, ox - MARGIN, oy - MARGIN, width + MARGIN * 2, height + MARGIN * 2)
      })
      // 가장자리를 바탕색으로 살짝 눌러 가운데의 그래프로 눈이 가게 한다
      const edge = ctx.createRadialGradient(
        width / 2,
        height / 2,
        Math.min(width, height) * 0.42,
        width / 2,
        height / 2,
        Math.hypot(width, height) * 0.62,
      )
      edge.addColorStop(0, rgba(palette.canvas, 0))
      edge.addColorStop(1, rgba(palette.canvas, theme === 'dark' ? 0.55 : 0.4))
      ctx.fillStyle = edge
      ctx.fillRect(0, 0, width, height)
    }

    const tick = (now: number) => {
      frame = 0
      const dt = Math.min(64, now - last)
      last = now
      const ease = 1 - Math.exp(-dt / 190)
      current.x += (target.x - current.x) * ease
      current.y += (target.y - current.y) * ease
      const settled =
        Math.abs(target.x - current.x) < 0.002 && Math.abs(target.y - current.y) < 0.002
      if (settled) {
        current.x = target.x
        current.y = target.y
      }
      draw()
      // 따라잡으면 프레임 루프를 멈춘다
      if (!settled && !document.hidden) schedule()
    }
    const schedule = () => {
      if (frame) return
      last = performance.now()
      frame = requestAnimationFrame(tick)
    }
    redrawRef.current = schedule

    const rebuild = () => {
      const rect = canvas.getBoundingClientRect()
      width = Math.round(rect.width)
      height = Math.round(rect.height)
      dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1)
      if (width === 0 || height === 0) return
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      const grains = sand && theme === 'light'
      stars = STAR_LAYERS.map((layer, i) =>
        grains
          ? drawGrains(layer, i, width, height, dpr)
          : drawStars(layer, i, width, height, dpr, theme),
      )
      washes = grains ? drawRipples(width, height, dpr) : drawWashes(width, height, theme)
      draw()
    }

    const onPointer = (event: PointerEvent) => {
      if (still || event.pointerType === 'touch') return
      const rect = canvas.getBoundingClientRect()
      if (rect.width === 0 || rect.height === 0) return
      const nx = ((event.clientX - rect.left) / rect.width) * 2 - 1
      const ny = ((event.clientY - rect.top) / rect.height) * 2 - 1
      target.x = Math.max(-1.2, Math.min(1.2, nx))
      target.y = Math.max(-1.2, Math.min(1.2, ny))
      schedule()
    }
    const onLeave = () => {
      target.x = 0
      target.y = 0
      if (!still) schedule()
    }
    const onVisible = () => {
      if (!document.hidden) schedule()
    }

    const observer = new ResizeObserver(rebuild)
    observer.observe(canvas)
    rebuild()
    window.addEventListener('pointermove', onPointer, { passive: true })
    document.documentElement.addEventListener('pointerleave', onLeave)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      observer.disconnect()
      window.removeEventListener('pointermove', onPointer)
      document.documentElement.removeEventListener('pointerleave', onLeave)
      document.removeEventListener('visibilitychange', onVisible)
      if (frame) cancelAnimationFrame(frame)
      redrawRef.current = () => {}
    }
  }, [theme, still, sand])

  return <canvas ref={canvasRef} className={styles.backdrop} aria-hidden="true" />
}
