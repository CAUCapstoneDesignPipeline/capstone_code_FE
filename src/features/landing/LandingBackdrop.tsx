import { useEffect, useRef } from 'react'
import styles from './Landing.module.css'
import { usePointerLerp } from './hooks'

/** 화면 배율 상한 (작업계획 7장) */
const MAX_DPR = 2

/** 옅은 형광펜 자국. 위치·크기는 화면 비율, depth가 클수록 포인터 반대쪽으로 더 움직인다 */
const STROKES = [
  { x: 0.08, y: 0.18, w: 0.16, h: 0.022, tilt: -0.05, color: '255 225 74', alpha: 0.2, depth: 1 },
  { x: 0.74, y: 0.12, w: 0.2, h: 0.026, tilt: 0.03, color: '124 240 197', alpha: 0.18, depth: 0.6 },
  {
    x: 0.82,
    y: 0.58,
    w: 0.12,
    h: 0.02,
    tilt: -0.08,
    color: '201 242 107',
    alpha: 0.22,
    depth: 1.3,
  },
  {
    x: 0.04,
    y: 0.72,
    w: 0.18,
    h: 0.024,
    tilt: 0.04,
    color: '124 240 197',
    alpha: 0.14,
    depth: 0.8,
  },
  { x: 0.46, y: 0.9, w: 0.14, h: 0.02, tilt: -0.02, color: '255 225 74', alpha: 0.16, depth: 1.1 },
] as const
/** 포인터가 화면 끝에 있을 때 가장 많이 움직이는 거리 (px) */
const TRAVEL = 22

interface Props {
  /** false면 그림은 두고 움직이지 않는다 (움직임 줄이기) */
  moving: boolean
}

/**
 * 배경 캔버스 (작업계획 3장 "배경"). 종이 위에 옅은 형광펜 자국 몇 개가 포인터 반대쪽으로 조금 움직인다.
 * Canvas 2D 한 장이고 입력을 받지 않는다. 포인터가 멈추면 프레임 루프도 멈추고,
 * 글을 읽는 구간(data-calm)이 화면 가운데에 있으면 움직이지 않는다.
 */
export function LandingBackdrop({ moving }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const offset = useRef({ x: 0, y: 0 })
  const calm = useRef(0)
  const draw = useRef<() => void>(() => {})

  useEffect(() => {
    const el = canvas.current
    const ctx = el?.getContext('2d')
    if (!el || !ctx) return
    let width = 0
    let height = 0
    const paint = () => {
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, el.width, el.height)
      const dpr = el.width / Math.max(1, width)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      for (const s of STROKES) {
        const w = s.w * width
        const h = Math.max(10, s.h * height)
        const x = s.x * width - offset.current.x * TRAVEL * s.depth
        const y = s.y * height - offset.current.y * TRAVEL * s.depth
        ctx.save()
        ctx.translate(x + w / 2, y + h / 2)
        ctx.rotate(s.tilt)
        ctx.fillStyle = `rgb(${s.color} / ${s.alpha})`
        ctx.beginPath()
        // 끝이 살짝 기운 펜 자국
        ctx.moveTo(-w / 2 + h * 0.3, -h / 2)
        ctx.lineTo(w / 2, -h / 2 + h * 0.12)
        ctx.lineTo(w / 2 - h * 0.25, h / 2)
        ctx.lineTo(-w / 2, h / 2 - h * 0.1)
        ctx.closePath()
        ctx.fill()
        ctx.restore()
      }
    }
    const resize = () => {
      width = window.innerWidth
      height = window.innerHeight
      const dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1)
      el.width = Math.round(width * dpr)
      el.height = Math.round(height * dpr)
      paint()
    }
    draw.current = paint
    resize()
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [])

  // 글을 읽는 구간이 화면 가운데에 있는지 센다
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) calm.current += e.isIntersecting ? 1 : -1
        calm.current = Math.max(0, calm.current)
      },
      { rootMargin: '-45% 0px -45% 0px' },
    )
    for (const el of document.querySelectorAll('[data-calm]')) observer.observe(el)
    return () => observer.disconnect()
  }, [])

  usePointerLerp(
    (x, y) => {
      if (calm.current > 0) return
      offset.current = { x, y }
      draw.current()
    },
    { enabled: moving, rate: 3 },
  )

  return <canvas ref={canvas} className={styles.backdrop} aria-hidden="true" />
}
