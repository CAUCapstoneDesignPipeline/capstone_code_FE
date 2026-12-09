import type { ExternalKnowledge, RecommendationLink } from '../../api'
import { Icon } from '../../components/Icon'
import styles from './LinkCardNotice.module.css'
import { LINK_NO_SOURCE_NOTICE, LINK_WARNING_TEXT, LINK_WEB_NOTICE } from './linkCardText'

/**
 * 연결형 카드의 경고 목록. 결론 상자 안, 결론 글 아래에 둔다. 경고가 없으면(빈 배열·link 없음) 그리지 않는다.
 * 색이 아니라 아이콘과 글로 알린다. 같은 경고가 두 번 와도 한 번만 보인다
 */
export function LinkWarnings({ link }: { link: RecommendationLink | null }) {
  const warnings = [...new Set(link?.warnings ?? [])].filter((w) => w in LINK_WARNING_TEXT)
  if (warnings.length === 0) return null
  return (
    <ul className={styles.warnings} aria-label="확인 모델의 경고">
      {warnings.map((w) => (
        <li key={w} className={styles.warning}>
          <Icon name="alert" className={styles.warningIcon} />
          {LINK_WARNING_TEXT[w]}
        </li>
      ))}
    </ul>
  )
}

/** 연결형 카드의 웹 출처 안내 한 줄. 결론 상자 바로 아래에 둔다 */
export function LinkWebNotice({ external }: { external: ExternalKnowledge | null }) {
  return (
    <p className={styles.notice}>
      <Icon name="external" className={styles.noticeIcon} />
      {external ? LINK_WEB_NOTICE : LINK_NO_SOURCE_NOTICE}
    </p>
  )
}
