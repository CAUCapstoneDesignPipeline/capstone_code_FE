// 선 말풍선의 내용 (주제색·라벨 설계서 4장·7장). 두 주제는 표식과 이름을 양쪽 화살표로 잇고(주제 안이면 라벨 하나),
// 수는 가운뎃점으로 잇지 않고 배지로 둔다: 답한 연결은 회색, 확인할 연결은 까만 배지. 이해 안 됨은 빨간 글자로 덧붙인다
import { useSyncExternalStore } from 'react'
import badgeStyles from '../../components/Badge.module.css'
import { Icon } from '../../components/Icon'
import { TopicLabel } from '../../components/TopicLabel'
import styles from './BridgeCanvas.module.css'
import { linkCountText, pendingCountText, type LinkTipInfo, type TipStore } from './bridgeTip'

function Arrow() {
  return (
    <>
      <Icon name="arrow-both" className={styles.tipArrow} />
      <span className="sr-only"> – </span>
    </>
  )
}

export function LinkTipBody({ info }: { info: LinkTipInfo }) {
  const { a, b } = info
  const same = a.topicId === b.topicId
  const notes = [a.note, b.note].filter((n): n is string => n !== null)
  return (
    <>
      <span className={styles.tipRow}>
        <TopicLabel name={a.topicName} colorKey={a.colorKey} className={styles.tipLabel} />
        {!same && (
          <>
            <Arrow />
            <TopicLabel name={b.topicName} colorKey={b.colorKey} className={styles.tipLabel} />
          </>
        )}
      </span>
      {notes.length > 0 && (
        <span className={styles.tipRow}>
          {notes.map((title, i) => (
            <span key={i} className={styles.tipNotePart}>
              {i > 0 && <Arrow />}
              <span className={styles.tipNote}>
                <Icon name="note" className={styles.tipNoteIcon} />
                <span className={styles.tipNoteTitle}>{title}</span>
              </span>
            </span>
          ))}
        </span>
      )}
      {/* 순서: 전체 수 → 확인할 연결 → 이해 안 됨 → 그 밖의 회색 글자. 회색 배지는 커서를 올릴 수 없으니 "연결"을 글자로 붙인다 */}
      <span className={styles.tipRow}>
        {info.count > 0 && (
          <span className={styles.tipCount}>
            <span aria-hidden className={styles.tipMuted}>
              연결
            </span>
            <span className={badgeStyles.badge}>
              <span aria-hidden>{info.count}</span>
              <span className="sr-only">{linkCountText(info.count)}</span>
            </span>
          </span>
        )}
        {info.pending > 0 && (
          <span className={`${badgeStyles.badge} ${badgeStyles.candidate}`}>
            <span aria-hidden>{info.pending > 99 ? '99+' : info.pending}</span>
            <span className="sr-only">{pendingCountText(info.pending)}</span>
          </span>
        )}
        {info.confused > 0 && (
          <span className={styles.tipConfused}>이해 안 됨 {info.confused}</span>
        )}
        {info.known > 0 && <span className={styles.tipMuted}>알고 있던 내용 {info.known}</span>}
        {info.lost > 0 && <span className={styles.tipMuted}>근거 소실 {info.lost}</span>}
      </span>
    </>
  )
}

/** 엔진이 저장소에 넣은 선의 내용을 그린다 */
export function LinkTip({ store }: { store: TipStore }) {
  const info = useSyncExternalStore(store.subscribe, store.get, () => null)
  return info ? <LinkTipBody info={info} /> : null
}
