import { useLayoutEffect, useState, type RefObject } from 'react'

/**
 * 요소의 안쪽 너비가 min보다 좁으면 true. 창이 아니라 그 요소(사이드바 맨 아래 줄)의 너비를 따른다.
 * ResizeObserver가 없는 환경(테스트)에서는 false다
 */
export function useIconOnly(ref: RefObject<HTMLElement | null>, min: number): boolean {
  const [narrow, setNarrow] = useState(false)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const update = (width: number) => setNarrow(width > 0 && width < min)
    update(el.clientWidth - paddingX(el))
    const observer = new ResizeObserver(([entry]) => update(entry.contentRect.width))
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref, min])
  return narrow
}

function paddingX(el: HTMLElement): number {
  const style = getComputedStyle(el)
  return parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)
}
