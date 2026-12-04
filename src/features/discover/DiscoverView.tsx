import { useMemo } from 'react'
import type { OpenRecommendation } from '../../api'
import { Button } from '../../components/Button'
import { Icon } from '../../components/Icon'
import {
  useCapabilities,
  useOpenRecommendations,
  useRecommendationAnswers,
} from '../../data/queries'
import { discoveryGroups } from '../../lib/openRecommendations'
import styles from './DiscoverView.module.css'

/** 답 대기 추천이 없을 때 */
export const DISCOVER_EMPTY_TEXT = '지금 확인할 연결이 없습니다.'
export const DISCOVER_EMPTY_HINT = '노트를 쓰거나 가져오면 노트 사이의 연결을 찾아 여기에 모읍니다.'

/**
 * "발견" (design.md 발견, #107): 답 대기 추천 전체를 근거 노트의 주제 쌍으로 묶어 보인다.
 * 항목은 결론 한 줄과 두 노트 제목이다. 누르면 근거 노트를 열어 문장을 강조하고, 오른쪽 패널에 그 카드를 보인다.
 * 노트별 상한(패널 5장)은 두지 않는다.
 */
export function DiscoverView({ onOpen }: { onOpen: (recommendation: OpenRecommendation) => void }) {
  const capabilities = useCapabilities()
  const off = capabilities?.discoveriesEnabled === false
  const open = useOpenRecommendations(!off)
  const { answers } = useRecommendationAnswers()
  const groups = useMemo(
    () => discoveryGroups(open.data?.recommendations ?? [], answers),
    [open.data, answers],
  )
  const total = groups.reduce((n, g) => n + g.items.length, 0)

  return (
    <div className={styles.view}>
      <header className={styles.topBar}>
        <h1 className={styles.title}>발견</h1>
        {total > 0 && <span className={styles.caption}>확인할 연결 {total}</span>}
      </header>
      <div className={styles.body}>
        {open.isPending && !off ? (
          <p className={styles.hint} role="status">
            불러오는 중…
          </p>
        ) : open.isError ? (
          <div className={styles.message} role="alert">
            <p className={styles.hint}>확인할 연결을 불러오지 못했습니다.</p>
            <Button variant="secondary" onClick={() => void open.refetch()}>
              다시 시도
            </Button>
          </div>
        ) : groups.length === 0 ? (
          <div className={styles.message}>
            <Icon name="compass" />
            <p className={styles.emptyTitle}>{DISCOVER_EMPTY_TEXT}</p>
            <p className={styles.hint}>{DISCOVER_EMPTY_HINT}</p>
          </div>
        ) : (
          groups.map((g) => (
            <section key={g.id} className={styles.group} aria-labelledby={`discover-${g.id}`}>
              <h2 id={`discover-${g.id}`} className={styles.groupTitle}>
                <span>{g.title}</span>
                <span className={styles.caption}>{g.items.length}</span>
              </h2>
              <ul className={styles.list}>
                {g.items.map((r) => (
                  <li key={r.id}>
                    <button type="button" className={styles.item} onClick={() => onOpen(r)}>
                      <span className={styles.conclusion}>{r.conclusion}</span>
                      <span className={styles.caption}>
                        {r.evidenceA.noteTitle} · {r.evidenceB.noteTitle}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}
      </div>
    </div>
  )
}
