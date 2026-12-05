import styles from './Badge.module.css'
import { Tooltip } from './Tooltip'

/**
 * Figma Badge Type=count: 주제·미분류 노트 수. label을 주면 뜻을 툴팁과 화면 낭독기로 알린다
 * (전체 요약의 "연결 N개"처럼 숫자만으로는 무엇을 세는지 모를 때)
 */
export function CountBadge({ count, label }: { count: number; label?: string }) {
  if (!label) return <span className={styles.badge}>{count}</span>
  return (
    <Tooltip text={label}>
      <span className={styles.badge}>
        <span aria-hidden>{count}</span>
        <span className={styles.srOnly}>{label}</span>
      </span>
    </Tooltip>
  )
}

/** Figma Badge 점선 테두리 (가설·개발 환경처럼 "임시"를 알리는 표시) */
export function DashedBadge({ children }: { children: string }) {
  return <span className={`${styles.badge} ${styles.dashed}`}>{children}</span>
}

/** 까만 배지의 뜻. 사이드바·"발견"·그래프가 같은 것을 "확인할 연결"이라고 부른다 */
const candidateCountText = (count: number) => `확인할 연결 ${count}개`

/**
 * design.md Badge candidate-count: 답 대기 추천 수 (ink 바탕 + canvas 글자).
 * 숫자만으로는 노트 수와 헷갈리므로 올리거나 포커스하면 툴팁으로, 화면 낭독기에는 "확인할 연결 N개"로 알린다
 */
export function CandidateCountBadge({ count }: { count: number }) {
  return (
    <Tooltip text={candidateCountText(count)}>
      <span className={`${styles.badge} ${styles.candidate}`}>
        <span aria-hidden>{count > 99 ? '99+' : count}</span>
        <span className={styles.srOnly}>{candidateCountText(count)}</span>
      </span>
    </Tooltip>
  )
}
