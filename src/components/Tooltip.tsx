import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import styles from './Tooltip.module.css'

/** 툴팁과 가리키는 요소 사이 */
const GAP = 6
/** 화면 가장자리에서 띄울 거리 */
const EDGE = 8

/**
 * Figma Tooltip: 숫자 배지의 뜻 (주제색·라벨 설계서 4장). ink 바탕 + canvas 글자, 그림자 없음.
 * 브라우저 title과 달리 올리면 바로 뜨고, 배지를 감싼 버튼에 키보드 포커스가 오면 함께 뜬다.
 * 화면 낭독기는 배지 안의 글을 읽으므로 툴팁은 읽히지 않게 둔다.
 * 사이드바·패널의 스크롤 상자에 잘리지 않게 body에 그린다. 열린 dialog(showModal) 안이면 그 위층에 보이게 그 dialog에 그린다.
 */
export function Tooltip({
  text,
  children,
  disabled = false,
  className,
}: {
  text: string
  children: ReactNode
  /** 띄우지 않는다 (가리키는 요소에 글자가 이미 보일 때) */
  disabled?: boolean
  /** 감싸는 칸의 클래스 (배치에 맞춰 늘릴 때) */
  className?: string
}) {
  const anchorRef = useRef<HTMLSpanElement>(null)
  const tipRef = useRef<HTMLSpanElement>(null)
  /** 툴팁을 그릴 곳. 숨겼으면 null */
  const [host, setHost] = useState<Element | null>(null)
  const shown = host !== null

  useEffect(() => {
    const anchor = anchorRef.current
    if (!anchor) return
    // 배지는 버튼 안에 있다. 포커스는 그 버튼이 받는다
    const focusTarget = anchor.closest<HTMLElement>('button, a, [tabindex]')
    const show = () => setHost(anchor.closest('dialog[open]') ?? document.body)
    const hide = () => setHost(null)
    const onFocus = () => {
      if (focusTarget?.matches(':focus-visible')) show()
    }
    anchor.addEventListener('pointerenter', show)
    anchor.addEventListener('pointerleave', hide)
    focusTarget?.addEventListener('focus', onFocus)
    focusTarget?.addEventListener('blur', hide)
    return () => {
      anchor.removeEventListener('pointerenter', show)
      anchor.removeEventListener('pointerleave', hide)
      focusTarget?.removeEventListener('focus', onFocus)
      focusTarget?.removeEventListener('blur', hide)
    }
  }, [])

  // 그리기 전에 자리를 잡는다 (가리키는 요소 위 가운데, 화면 밖으로 나가지 않게)
  useLayoutEffect(() => {
    const tip = tipRef.current
    const a = anchorRef.current?.getBoundingClientRect()
    if (!shown || !tip || !a) return
    const t = tip.getBoundingClientRect()
    const left = Math.min(
      Math.max(EDGE, a.left + a.width / 2 - t.width / 2),
      window.innerWidth - t.width - EDGE,
    )
    // 위에 자리가 없으면 아래에 띄운다
    const above = a.top - GAP - t.height
    tip.style.left = `${left}px`
    tip.style.top = `${above >= EDGE ? above : a.bottom + GAP}px`
    tip.style.visibility = 'visible'
  }, [shown])

  return (
    <span ref={anchorRef} className={className ? `${styles.anchor} ${className}` : styles.anchor}>
      {children}
      {host &&
        !disabled &&
        createPortal(
          <span ref={tipRef} aria-hidden className={styles.tip} style={{ visibility: 'hidden' }}>
            {text}
          </span>,
          host,
        )}
    </span>
  )
}
