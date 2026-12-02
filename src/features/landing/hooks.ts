// 랜딩 공통 기반 훅 (작업계획 5장). 애니메이션 라이브러리 없이 화면 진입, 스크롤 진행률, 포인터 보간 세 가지만 다룬다.
import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import { lerpStep, normalizedPointer, pinnedProgress, sceneAt, settled } from './motion'

export { useReducedMotion } from '../graph/bridgeMotion'

/** 미디어 쿼리 하나를 따른다. 서버 그리기와 테스트에서는 false */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {}
      const list = window.matchMedia(query)
      list.addEventListener('change', onChange)
      return () => list.removeEventListener('change', onChange)
    },
    () =>
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia(query).matches
        : false,
    () => false,
  )
}

/** 좁은 화면: 고정 장면을 세로로 쌓고 배경 캔버스와 카드 기울기를 끈다 (작업계획 7장) */
export const NARROW_QUERY = '(max-width: 760px)'
/** 마우스처럼 위에 떠 있을 수 있는 포인터가 있는 기기 */
export const FINE_POINTER_QUERY = '(hover: hover) and (pointer: fine)'

/**
 * 요소가 화면에 들어왔는지. once면 한 번 들어온 뒤로는 계속 true다 (들어올 때 한 번 재생하는 연출).
 * IntersectionObserver가 없으면 바로 true (연출 없이 완성된 상태로 보인다).
 */
export function useInView<T extends Element>(
  ref: RefObject<T | null>,
  { once = true, threshold = 0.35, rootMargin = '0px' } = {},
): boolean {
  const [inView, setInView] = useState(
    () => typeof window !== 'undefined' && typeof IntersectionObserver === 'undefined',
  )
  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setInView(true)
          if (once) observer.disconnect()
        } else if (!once) {
          setInView(false)
        }
      },
      { threshold, rootMargin },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref, once, threshold, rootMargin])
  return inView
}

/** CSS 스크롤 타임라인(animation-timeline: view())을 쓸 수 있는지 */
export function supportsScrollTimeline(): boolean {
  return (
    typeof CSS !== 'undefined' &&
    typeof CSS.supports === 'function' &&
    CSS.supports('animation-timeline', 'view()') &&
    CSS.supports('animation-range', 'contain 0% contain 100%')
  )
}

/**
 * 고정 구간의 진행률. 지금 장면 번호를 돌려준다 (장면이 바뀔 때만 다시 그린다).
 * CSS 스크롤 타임라인을 쓸 수 있으면 --progress는 CSS가 채우고 이 훅은 장면 번호만 센다.
 * 쓸 수 없는 브라우저에서는 같은 --progress를 이 훅이 스크롤마다 채운다. 두 경로 모두 같은 CSS가 그림을 그린다.
 */
export function useScrollProgress<T extends HTMLElement>(
  ref: RefObject<T | null>,
  scenes: number,
  enabled = true,
): number {
  const [scene, setScene] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el || !enabled) return
    const writeVar = !supportsScrollTimeline()
    let frame = 0
    const update = () => {
      frame = 0
      const rect = el.getBoundingClientRect()
      const progress = pinnedProgress(rect.top, rect.height, window.innerHeight)
      if (writeVar) el.style.setProperty('--progress', progress.toFixed(4))
      setScene(sceneAt(progress, scenes))
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    update()
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    return () => {
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      if (frame) cancelAnimationFrame(frame)
      if (writeVar) el.style.removeProperty('--progress')
    }
  }, [ref, scenes, enabled])
  return scene
}

/**
 * 포인터 좌표(화면 가운데 기준 -1~1)를 부드럽게 따라가는 값을 onFrame으로 준다.
 * React 상태를 거치지 않고 CSS 변수를 바로 바꾸는 데 쓴다. 터치 입력은 받지 않고, 목표에 닿으면 프레임 루프를 멈춘다.
 */
export function usePointerLerp(
  onFrame: (x: number, y: number) => void,
  { enabled = true, rate = 6 }: { enabled?: boolean; rate?: number } = {},
) {
  const callback = useRef(onFrame)
  useEffect(() => {
    callback.current = onFrame
  })
  useEffect(() => {
    if (!enabled) return
    const target = { x: 0, y: 0 }
    const current = { x: 0, y: 0 }
    let frame = 0
    let last = 0
    const tick = (now: number) => {
      const dt = last ? Math.min(64, now - last) : 16
      last = now
      current.x = lerpStep(current.x, target.x, rate, dt)
      current.y = lerpStep(current.y, target.y, rate, dt)
      callback.current(current.x, current.y)
      if (settled(current.x, target.x) && settled(current.y, target.y)) {
        frame = 0
        last = 0
        return
      }
      frame = requestAnimationFrame(tick)
    }
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return
      const p = normalizedPointer(e.clientX, e.clientY, window.innerWidth, window.innerHeight)
      target.x = p.x
      target.y = p.y
      if (!frame) frame = requestAnimationFrame(tick)
    }
    const onLeave = () => {
      target.x = 0
      target.y = 0
      if (!frame) frame = requestAnimationFrame(tick)
    }
    window.addEventListener('pointermove', onMove, { passive: true })
    document.documentElement.addEventListener('pointerleave', onLeave)
    return () => {
      window.removeEventListener('pointermove', onMove)
      document.documentElement.removeEventListener('pointerleave', onLeave)
      if (frame) cancelAnimationFrame(frame)
      callback.current(0, 0)
    }
  }, [enabled, rate])
}
