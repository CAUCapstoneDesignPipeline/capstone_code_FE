import styles from './Badge.module.css'

/** Figma Badge Type=count: 주제·미분류 노트 수 */
export function CountBadge({ count }: { count: number }) {
  return <span className={styles.badge}>{count}</span>
}

/** Figma Badge 점선 테두리 (가설·개발 환경처럼 "임시"를 알리는 표시) */
export function DashedBadge({ children }: { children: string }) {
  return <span className={`${styles.badge} ${styles.dashed}`}>{children}</span>
}

/**
 * design.md Badge candidate-count: 답 대기 추천 수 (ink 바탕 + canvas 글자).
 * 숫자만으로는 노트 수와 헷갈리므로 화면 낭독기에는 "답 대기 추천 N개"로 읽힌다
 */
export function CandidateCountBadge({ count }: { count: number }) {
  return (
    <span className={`${styles.badge} ${styles.candidate}`} title={`답 대기 추천 ${count}개`}>
      <span aria-hidden>{count > 99 ? '99+' : count}</span>
      <span className={styles.srOnly}>답 대기 추천 {count}개</span>
    </span>
  )
}
