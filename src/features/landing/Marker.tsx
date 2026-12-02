import type { CSSProperties, ReactNode } from 'react'
import { useReducedMotion } from './hooks'
import styles from './Marker.module.css'

/** 형광펜 색 규칙: 노랑 = 노트 A, 민트 = 노트 B, 연두 = 결론 */
export type MarkerColor = 'a' | 'b' | 'c'

interface MarkerProps {
  color: MarkerColor
  /** true가 되면 긋는다. 처음부터 true면 들어오자마자 긋는다 */
  play: boolean
  /** 긋기 시작까지 (ms) */
  delay?: number
  /** 긋는 시간 (ms) */
  duration?: number
  /** 'rtl'이면 오른쪽에서 왼쪽으로 긋는다 */
  direction?: 'ltr' | 'rtl'
  /** 'pass'면 한 번 지나가고 사라진다 (비교표) */
  mode?: 'stay' | 'pass'
  className?: string
  children: ReactNode
}

/**
 * 형광펜 긋기 (작업계획 4장). 글자 뒤의 색 띠를 transform: scaleX()로 편다. 페이지 전체에서 이것 하나만 쓴다.
 * 움직임 줄이기 설정이면 처음부터 그어진 상태다. 글자는 연출과 관계없이 처음부터 보인다.
 */
export function Marker({
  color,
  play,
  delay = 0,
  duration = 620,
  direction = 'ltr',
  mode = 'stay',
  className,
  children,
}: MarkerProps) {
  const reduced = useReducedMotion()
  const state = reduced ? (mode === 'pass' ? 'idle' : 'done') : play ? 'play' : 'idle'
  const style = {
    '--marker-delay': `${delay}ms`,
    '--marker-duration': `${duration}ms`,
  } as CSSProperties
  return (
    <mark
      className={[styles.marker, className].filter(Boolean).join(' ')}
      data-color={color}
      data-state={state}
      data-direction={direction}
      data-mode={mode}
      style={style}
    >
      {children}
    </mark>
  )
}
