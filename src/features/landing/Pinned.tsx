import { useRef, type CSSProperties, type ReactNode } from 'react'
import { useScrollProgress } from './hooks'
import styles from './Pinned.module.css'

interface PinnedProps {
  /** 장면 수 */
  scenes: number
  /** 장면 하나에 쓰는 스크롤 길이 (화면 높이의 배수) */
  perScene?: number
  /** 지금 장면 번호를 받아 고정된 화면을 그린다 */
  children: (scene: number) => ReactNode
  className?: string
  label?: string
}

/**
 * 고정 구간 틀 (작업계획 5장). 구간 높이만큼 스크롤하는 동안 안쪽 화면을 position: sticky로 붙잡아 두고,
 * 진행률(0~1)을 CSS 변수 --progress로, 장면 번호를 자식 함수의 인자로 준다. 위로 올리면 그대로 되감긴다.
 */
export function Pinned({ scenes, perScene = 0.9, children, className, label }: PinnedProps) {
  const track = useRef<HTMLDivElement>(null)
  const scene = useScrollProgress(track, scenes)
  const style = { '--pin-length': `${100 + scenes * perScene * 100}svh` } as CSSProperties
  return (
    <div
      ref={track}
      className={[styles.track, className].filter(Boolean).join(' ')}
      style={style}
      data-scene={scene}
      aria-label={label}
      role={label ? 'region' : undefined}
    >
      <div className={styles.stage}>{children(scene)}</div>
    </div>
  )
}
