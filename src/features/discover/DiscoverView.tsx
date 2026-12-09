import { useId, useMemo, useState } from 'react'
import type { OpenRecommendation } from '../../api'
import { CandidateCountBadge } from '../../components/Badge'
import { Button } from '../../components/Button'
import { Icon } from '../../components/Icon'
import {
  useCapabilities,
  useOpenRecommendations,
  useRecommendationAnswers,
} from '../../data/queries'
import { asFreshGroups, discoverFreshNote, splitBySeen } from '../../lib/discoverySeen'
import {
  discoveryGroups,
  groupTintTopics,
  waitingRecommendations,
  type DiscoveryGroup,
  type NotePairGroup,
} from '../../lib/openRecommendations'
import type { TopicColorKey } from '../../lib/topicColors'
import { josaWa } from '../../lib/korean'
import { useAuth } from '../auth/authContext'
import { CompactToggle, TopicGroupSections, TopicGroupView } from './TopicGroup'
import { useTopicGroupColors, useTopicGroupFold } from './topicGroupFold'
import { useDiscoverySeen } from './useDiscoverySeen'
import styles from './DiscoverView.module.css'

export { DISCOVER_COMPACT_TEXT, DISCOVER_EXPAND_ALL_TEXT, DISCOVER_GROUP_LIMIT } from './TopicGroup'

/** 답 대기 추천이 없을 때 */
export const DISCOVER_EMPTY_TEXT = '지금 확인할 연결이 없습니다.'
export const DISCOVER_EMPTY_HINT = '노트를 쓰거나 가져오면 노트 사이의 연결을 찾아 여기에 모읍니다.'

/**
 * "발견" (design.md 발견, #107 · 주제색·라벨 설계서 8장): 답 대기 추천 전체를 근거 노트의 주제 쌍으로 묶어 보인다.
 * 과목을 넘는 연결을 위에, 과목 안의 연결을 아래에 두고, 묶음 머리(주제 알약)를 눌러 접고 편다.
 * 항목을 누르면 근거 노트를 열어 문장을 강조하고, 오른쪽 패널에 그 카드를 보인다.
 */
export function DiscoverView({ onOpen }: { onOpen: (recommendation: OpenRecommendation) => void }) {
  const { user } = useAuth()
  const capabilities = useCapabilities()
  const off = capabilities?.discoveriesEnabled === false
  const open = useOpenRecommendations(!off)
  const { answers } = useRecommendationAnswers()
  const colors = useTopicGroupColors()
  const waiting = useMemo(
    () => (open.data ? waitingRecommendations(open.data.recommendations, answers) : undefined),
    [open.data, answers],
  )
  // 지난번에 본 뒤 새로 생긴 연결은 맨 위 "새로 찾음"에 따로 묶는다 (Figma 35 시안 NA-03)
  const seenAt = useDiscoverySeen(user.id, waiting)
  const { fresh, groups } = useMemo(() => {
    const split = splitBySeen(waiting ?? [], seenAt)
    return {
      fresh: asFreshGroups(discoveryGroups(split.fresh, answers)),
      groups: discoveryGroups(split.rest, answers),
    }
  }, [waiting, seenAt, answers])
  const groupIds = useMemo(
    () => (open.data ? [...fresh, ...groups].map((g) => g.id) : undefined),
    [open.data, fresh, groups],
  )
  const tints = useMemo(
    () => new Map([...groupTintTopics(fresh), ...groupTintTopics(groups)]),
    [fresh, groups],
  )
  const freshTotal = fresh.reduce((n, g) => n + g.items.length, 0)
  const total = groups.reduce((n, g) => n + g.items.length, freshTotal)
  const fold = useTopicGroupFold(user.id, 'discover', groupIds)

  return (
    <div className={styles.view}>
      <header className={styles.topBar}>
        <h1 className={styles.title}>발견</h1>
        {total > 0 && <CandidateCountBadge count={total} />}
        {freshTotal > 0 && (
          <span className={styles.freshNote}>{discoverFreshNote(freshTotal)}</span>
        )}
        {total > 0 && <CompactToggle compact={fold.compact} onToggle={fold.toggleCompact} />}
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
        ) : total === 0 ? (
          <div className={styles.message}>
            <Icon name="compass" />
            <p className={styles.emptyTitle}>{DISCOVER_EMPTY_TEXT}</p>
            <p className={styles.hint}>{DISCOVER_EMPTY_HINT}</p>
          </div>
        ) : (
          <TopicGroupSections
            groups={groups}
            fresh={fresh}
            idPrefix="discover"
            renderGroup={(g) => (
              <DiscoveryGroupView
                key={g.id}
                group={g}
                colors={colors}
                tintTopicId={tints.get(g.id)}
                open={fold.isOpen(g.id)}
                onToggle={() => fold.toggle(g.id)}
                onOpen={onOpen}
              />
            )}
          />
        )}
      </div>
    </div>
  )
}

/**
 * "발견"의 묶음 하나: 주제 쌍 묶음 머리 아래에 같은 두 노트의 묶음(대표 + "비슷한 연결 n")을 둔다.
 * 처음 보이는 수는 같은 두 노트 묶음 기준이다. 주제 화면의 확인할 연결도 이 부품을 그대로 쓴다
 */
export function DiscoveryGroupView({
  group,
  colors,
  tintTopicId,
  hideTopicId,
  open,
  onToggle,
  onOpen,
}: {
  group: DiscoveryGroup
  colors: ReadonlyMap<string, TopicColorKey>
  tintTopicId?: string
  hideTopicId?: string
  open: boolean
  onToggle: () => void
  onOpen: (recommendation: OpenRecommendation) => void
}) {
  return (
    <TopicGroupView
      group={group}
      colors={colors}
      tintTopicId={tintTopicId}
      hideTopicId={hideTopicId}
      open={open}
      onToggle={onToggle}
      entries={group.pairs}
      entryKey={(pair) => pair.key}
      renderEntry={(pair) => <PairItem pair={pair} onOpen={onOpen} />}
    />
  )
}

/** 노트 아이콘 + 제목 ↔ 노트 아이콘 + 제목. 긴 제목은 각각 줄인다 */
function Notes({
  recommendation: r,
  answered,
}: {
  recommendation: OpenRecommendation
  answered: number
}) {
  return (
    <span className={styles.notes}>
      <span className={styles.note}>
        <Icon name="note" className={styles.smallIcon} />
        <span className={styles.noteTitle}>{r.evidenceA.noteTitle}</span>
      </span>
      <Icon name="arrow-both" className={styles.smallIcon} />
      <span className="sr-only">{josaWa(r.evidenceA.noteTitle)} </span>
      <span className={styles.note}>
        <Icon name="note" className={styles.smallIcon} />
        <span className={styles.noteTitle}>{r.evidenceB.noteTitle}</span>
      </span>
      {answered > 0 && (
        <span className={styles.answered}>
          <Icon name="check" className={styles.smallIcon} />
          이미 답한 연결 {answered}
        </span>
      )}
    </span>
  )
}

/** 항목 하나: 결론 두 줄까지와 노트 줄. 올리면 음영과 오른쪽 화살표, 누르면 근거 노트와 카드를 연다 */
function ItemButton({
  recommendation: r,
  answered = 0,
  onOpen,
}: {
  recommendation: OpenRecommendation
  answered?: number
  onOpen: (recommendation: OpenRecommendation) => void
}) {
  return (
    <button type="button" className={styles.item} onClick={() => onOpen(r)}>
      <span className={styles.itemBody}>
        <span className={styles.conclusion}>{r.conclusion}</span>
        <Notes recommendation={r} answered={answered} />
      </span>
      <Icon name="arrow-up" className={styles.openArrow} />
    </button>
  )
}

/**
 * 같은 두 노트의 묶음 (#110): 대표(가장 새 것) 하나와 오른쪽 끝의 "비슷한 연결 n". 펼치면 그 아래에 하나씩 보인다.
 * 같은 두 노트에서 이미 답한 추천 수는 대표의 노트 줄 끝에 둔다
 */
function PairItem({
  pair,
  onOpen,
}: {
  pair: NotePairGroup
  onOpen: (recommendation: OpenRecommendation) => void
}) {
  const [open, setOpen] = useState(false)
  const listId = useId()
  const [first, ...rest] = pair.items
  return (
    <li className={styles.entry}>
      <div className={styles.row}>
        <ItemButton recommendation={first} answered={pair.answered} onOpen={onOpen} />
        {rest.length > 0 && (
          <button
            type="button"
            className={styles.similarToggle}
            aria-expanded={open}
            aria-controls={listId}
            onClick={() => setOpen((v) => !v)}
          >
            비슷한 연결 {rest.length}
            <Icon
              name="chevron-right"
              className={`${styles.smallIcon} ${styles.chevron} ${open ? styles.chevronOpen : ''}`}
            />
          </button>
        )}
      </div>
      {open && (
        <ul id={listId} className={`${styles.list} ${styles.similarList}`}>
          {rest.map((r) => (
            <li key={r.id} className={styles.row}>
              <ItemButton recommendation={r} onOpen={onOpen} />
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}
