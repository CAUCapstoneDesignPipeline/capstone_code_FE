import type { TopicGraphEdgeEvidence, TopicGraphKeyword } from '../../api'
import { Button } from '../../components/Button'
import { CONFUSED_TEXT, guestHomeName, type GuestRelation } from './galaxy'
import styles from './GraphView.module.css'

interface Props {
  guest: TopicGraphKeyword
  /** 이 단계 노드와의 관계 (guestRelations) */
  relations: GuestRelation[]
  onClose: () => void
  /** 근거 문장이 있는 노트를 열고 그 문장을 강조한다 (W3-12) */
  onOpenEvidence: (evidence: TopicGraphEdgeEvidence) => void
  /** home 주제 단계로 가서 이 키워드에 맞춘다. home을 모르면 없다 */
  onGoHome: (() => void) | null
  /** 검색·이동 중이면 이동 버튼을 끈다 */
  disabled: boolean
}

/**
 * 다른 주제 키워드(손님)를 눌렀을 때의 팝업 (Figma W3-23b): 이 주제와의 관계마다 쌍("재시도 — 트랜잭션")과
 * 근거 문장 · 노트 제목 · 노트 열기, 아래 "DB에서 보기 →"(home 주제 단계로 가서 이 키워드에 맞춘다).
 */
export function GalaxyGuestPopup(props: Props) {
  const { guest, relations, onClose, onOpenEvidence, onGoHome, disabled } = props
  const home = guestHomeName(guest)
  return (
    <section className={styles.docsPopup} aria-labelledby="galaxy-guest-title">
      <header className={styles.docsHeader}>
        <h2 id="galaxy-guest-title" className={styles.docsTitle}>
          {guest.label}
        </h2>
        <Button variant="text-link" onClick={onClose}>
          닫기
        </Button>
      </header>
      <p className={styles.caption}>
        다른 주제 키워드{home && ` · ${home}`} · 이 주제 키워드 {relations.length}개와 관계
        {guest.confused && <span className={styles.confusedText}> · {CONFUSED_TEXT}</span>}
      </p>
      <p className={styles.caption}>이 주제와의 관계 (선 {relations.length}개)</p>
      <ul className={styles.docsList}>
        {relations.map((r) => (
          <li key={r.otherId} className={styles.relationItem}>
            <p className={styles.relationPair}>
              {r.otherLabel} — {guest.label}
              {r.relationCount > 1 && (
                <span className={styles.relationCount}> 관계 {r.relationCount}개</span>
              )}
            </p>
            {r.evidence.length > 0 ? (
              r.evidence.map((e, i) => (
                <div key={`${e.noteId}:${e.startOffset}:${i}`} className={styles.relationEvidence}>
                  <div className={styles.relationSource}>
                    <span className={styles.relationNote}>근거: {e.noteTitle}</span>
                    <Button
                      variant="text-link"
                      aria-label={`${e.noteTitle} 열고 근거 문장 보기`}
                      onClick={() => onOpenEvidence(e)}
                    >
                      노트 열기
                    </Button>
                  </div>
                  <p className={styles.relationQuote}>· {e.quote}</p>
                </div>
              ))
            ) : (
              <p className={styles.hint}>근거 문장을 받지 못했습니다.</p>
            )}
          </li>
        ))}
      </ul>
      {onGoHome && home && (
        <Button variant="secondary" disabled={disabled} onClick={onGoHome}>
          {home}에서 보기 →
        </Button>
      )}
    </section>
  )
}
