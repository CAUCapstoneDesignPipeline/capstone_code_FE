import type { CSSProperties } from 'react'
import glyph from '../assets/icons/topic-mark.svg'
import type { TopicColorKey } from '../lib/topicColors'
import styles from './TopicMark.module.css'

/**
 * Figma TopicMark: 주제 색을 채운 칩 안에 canvas 색 폴더 (주제색·라벨 설계서 4장).
 * 칩과 폴더의 색이 달라 글자색 하나로 칠하는 Icon과 따로 그린다. 크기는 md 18px(사이드바·알약 밖), sm 14px(알약·설명 줄).
 * 이름 없이 혼자 쓰지 않는다. 가까운 색끼리는 작은 칩에서 가르기 어렵다.
 */
export function TopicMark({
  colorKey,
  size = 'md',
  className,
}: {
  colorKey: TopicColorKey
  size?: 'md' | 'sm'
  className?: string
}) {
  return (
    <span
      aria-hidden
      className={`${styles.mark} ${size === 'sm' ? styles.sm : ''} ${className ?? ''}`}
      style={
        {
          '--mark-color': `var(--color-${colorKey})`,
          '--mark-glyph': `url("${glyph}")`,
        } as CSSProperties
      }
    />
  )
}
