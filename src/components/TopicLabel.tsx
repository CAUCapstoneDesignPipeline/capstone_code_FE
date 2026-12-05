import type { TopicColorKey } from '../lib/topicColors'
import { Icon } from './Icon'
import styles from './TopicLabel.module.css'
import { TopicMark } from './TopicMark'

/** 미분류는 색 칩 대신 지금 아이콘을 쓴다 */
function Mark({ colorKey, size }: { colorKey: TopicColorKey; size: 'md' | 'sm' }) {
  if (colorKey === 'topic-none')
    return <Icon name="unassigned" className={size === 'sm' ? styles.iconSm : undefined} />
  return <TopicMark colorKey={colorKey} size={size} />
}

/**
 * Figma TopicLabel: 주제 표식 + 이름 (주제색·라벨 설계서 4장). 줄 자체가 그릇이거나 주제가 곁다리 정보인 곳에 쓴다.
 * 색은 표식에만 쓰고 이름은 ink(sm은 설명 줄이라 ink-muted)다.
 */
export function TopicLabel({
  name,
  colorKey,
  size = 'md',
  className,
}: {
  name: string
  colorKey: TopicColorKey
  size?: 'md' | 'sm'
  className?: string
}) {
  return (
    <span className={`${styles.label} ${size === 'sm' ? styles.sm : ''} ${className ?? ''}`}>
      <Mark colorKey={colorKey} size={size} />
      <span className={styles.name}>{name}</span>
    </span>
  )
}

/**
 * Figma TopicPill neutral(A 중립 알약): 옅은 중립 바탕과 가는 테두리 안에 작은 표식과 이름.
 * 주제가 항목의 주인공인 곳(전체 요약의 주제 쌍)에 쓴다. 주제 색 테두리·옅은 색 바탕·색 글자는 쓰지 않는다.
 */
export function TopicPill({ name, colorKey }: { name: string; colorKey: TopicColorKey }) {
  return (
    <span className={styles.pill}>
      <Mark colorKey={colorKey} size="sm" />
      <span className={styles.name}>{name}</span>
    </span>
  )
}
