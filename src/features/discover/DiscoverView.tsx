import { useId, useMemo, useState } from 'react'
import type { OpenRecommendation } from '../../api'
import { CandidateCountBadge } from '../../components/Badge'
import { Button } from '../../components/Button'
import { Icon } from '../../components/Icon'
import { TopicPill } from '../../components/TopicLabel'
import {
  useCapabilities,
  useOpenRecommendations,
  useRecommendationAnswers,
  useTopics,
} from '../../data/queries'
import {
  discoveryGroupLabel,
  discoveryGroups,
  discoverySections,
  type DiscoveryGroup,
  type NotePairGroup,
} from '../../lib/openRecommendations'
import type { TopicColorKey } from '../../lib/topicColors'
import { useTopicColorKeys } from '../../lib/useTopicColorKeys'
import { josaWa } from '../../lib/korean'
import { useAuth } from '../auth/authContext'
import {
  isGroupOpen,
  pruneFold,
  readFold,
  setCompact,
  toggleGroup,
  writeFold,
  type FoldState,
} from './discoverFold'
import styles from './DiscoverView.module.css'

/** 답 대기 추천이 없을 때 */
export const DISCOVER_EMPTY_TEXT = '지금 확인할 연결이 없습니다.'
export const DISCOVER_EMPTY_HINT = '노트를 쓰거나 가져오면 노트 사이의 연결을 찾아 여기에 모읍니다.'
/** 상단의 모두 접기·펴기 단추 (설계서 8장, Figma TC-08) */
export const DISCOVER_COMPACT_TEXT = '간단히 보기'
export const DISCOVER_EXPAND_ALL_TEXT = '모두 펼치기'
/** 한 묶음에서 처음 보이는 항목 수 (같은 두 노트 묶음 기준). 나머지는 "N개 더 보기" */
export const DISCOVER_GROUP_LIMIT = 5

const NO_COLORS: ReadonlyMap<string, TopicColorKey> = new Map()

/** 사용자별로 기억하는 접고 펴기 상태. 사용자가 바뀌면 그 사용자의 것을 읽는다 */
function useFold(userId: string) {
  const [stored, setStored] = useState<{ userId: string; state: FoldState }>(() => ({
    userId,
    state: readFold(userId),
  }))
  const state = stored.userId === userId ? stored.state : readFold(userId)
  const update = (next: FoldState) => {
    setStored({ userId, state: next })
    writeFold(userId, next)
  }
  return [state, update] as const
}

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
  const topics = useTopics()
  const colors = useTopicColorKeys(topics.data?.topics) ?? NO_COLORS
  const groups = useMemo(
    () => discoveryGroups(open.data?.recommendations ?? [], answers),
    [open.data, answers],
  )
  const sections = useMemo(() => discoverySections(groups), [groups])
  const total = groups.reduce((n, g) => n + g.items.length, 0)
  const [stored, store] = useFold(user.id)
  // 답해서 사라진 묶음은 다음에 저장할 때 기억에서 지운다 (목록을 받은 뒤에만)
  const fold = useMemo(
    () =>
      open.data
        ? pruneFold(
            stored,
            groups.map((g) => g.id),
          )
        : stored,
    [open.data, stored, groups],
  )
  const setFold = store

  const sectionList = [
    { key: 'cross', title: '과목을 넘는 연결', groups: sections.cross },
    { key: 'internal', title: '과목 안의 연결', groups: sections.internal },
  ].filter((s) => s.groups.length > 0)

  return (
    <div className={styles.view}>
      <header className={styles.topBar}>
        <h1 className={styles.title}>발견</h1>
        {total > 0 && <CandidateCountBadge count={total} />}
        {groups.length > 0 && (
          <Button
            variant="text-link"
            className={styles.compactToggle}
            onClick={() => setFold(setCompact(!fold.compact))}
          >
            {fold.compact ? DISCOVER_EXPAND_ALL_TEXT : DISCOVER_COMPACT_TEXT}
          </Button>
        )}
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
          <div>
            {sectionList.map((section) => (
              <section
                key={section.key}
                className={styles.section}
                aria-labelledby={`discover-section-${section.key}`}
              >
                <h2 id={`discover-section-${section.key}`} className={styles.sectionLabel}>
                  {section.title}
                </h2>
                {section.groups.map((g) => (
                  <DiscoveryGroupView
                    key={g.id}
                    group={g}
                    colors={colors}
                    open={isGroupOpen(fold, g.id)}
                    onToggle={() => setFold(toggleGroup(fold, g.id))}
                    onOpen={onOpen}
                  />
                ))}
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

/**
 * 묶음 하나 (Figma TC-08 GroupHeader): 꺾쇠 + 주제 알약(과목 사이는 두 알약을 "확인 전" 점선으로) + 까만 수 배지.
 * 머리 줄 전체가 접고 펴는 버튼이다. 수 배지는 펼쳤을 때 둘 이상일 때만, 접혔을 때는 늘 보인다.
 * 주제 화면의 확인할 연결도 이 부품을 그대로 쓴다
 */
export function DiscoveryGroupView({
  group,
  colors,
  open,
  onToggle,
  onOpen,
}: {
  group: DiscoveryGroup
  colors: ReadonlyMap<string, TopicColorKey>
  open: boolean
  onToggle: () => void
  onOpen: (recommendation: OpenRecommendation) => void
}) {
  const listId = useId()
  // "N개 더 보기"로 연 것은 기억하지 않는다
  const [showAll, setShowAll] = useState(false)
  const shown = showAll ? group.pairs : group.pairs.slice(0, DISCOVER_GROUP_LIMIT)
  const hidden = group.pairs.length - shown.length
  const [a, b] = group.topics
  const colorOf = (id: string): TopicColorKey =>
    id === 'none' ? 'topic-none' : (colors.get(id) ?? 'topic-other')
  return (
    <div className={styles.group}>
      <h3 className={styles.groupHeading}>
        <button
          type="button"
          className={styles.groupHeader}
          aria-expanded={open}
          aria-controls={listId}
          aria-label={discoveryGroupLabel(group)}
          onClick={onToggle}
        >
          <Icon
            name="chevron-right"
            className={open ? `${styles.chevron} ${styles.chevronOpen}` : styles.chevron}
          />
          <TopicPill name={a.name} colorKey={colorOf(a.id)} />
          {b && (
            <>
              <span className={styles.connector} aria-hidden />
              <TopicPill name={b.name} colorKey={colorOf(b.id)} />
            </>
          )}
          <span className={styles.spacer} />
          {(!open || group.items.length > 1) && <CandidateCountBadge count={group.items.length} />}
        </button>
      </h3>
      {open && (
        <ul id={listId} className={styles.list}>
          {shown.map((pair) => (
            <PairItem key={pair.key} pair={pair} onOpen={onOpen} />
          ))}
          {hidden > 0 && (
            <li>
              <button type="button" className={styles.more} onClick={() => setShowAll(true)}>
                {hidden}개 더 보기
                <Icon name="chevron-down" className={styles.smallIcon} />
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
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
      <span className={styles.srOnly}>{josaWa(r.evidenceA.noteTitle)} </span>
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
    <li>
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
