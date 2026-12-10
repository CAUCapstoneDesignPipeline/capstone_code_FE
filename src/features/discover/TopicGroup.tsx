import { Fragment, useId, useState, type CSSProperties, type ReactNode } from 'react'
import { CandidateCountBadge } from '../../components/Badge'
import { Button } from '../../components/Button'
import { Icon } from '../../components/Icon'
import { TopicPill } from '../../components/TopicLabel'
import {
  discoveryGroupLabel,
  discoverySections,
  type DiscoveryGroup,
} from '../../lib/openRecommendations'
import type { TopicColorKey } from '../../lib/topicColors'
import styles from './TopicGroup.module.css'

/** 상단의 모두 접기·펴기 단추 (설계서 8장, Figma TC-08) */
export const DISCOVER_COMPACT_TEXT = '간단히 보기'
export const DISCOVER_EXPAND_ALL_TEXT = '모두 펼치기'
/** 한 묶음에서 처음 보이는 항목 수. 나머지는 "N개 더 보기" */
export const DISCOVER_GROUP_LIMIT = 5

/** 상단 막대 오른쪽 끝의 "간단히 보기"·"모두 펼치기" */
export function CompactToggle({ compact, onToggle }: { compact: boolean; onToggle: () => void }) {
  return (
    <Button variant="text-link" className={styles.compactToggle} onClick={onToggle}>
      {compact ? DISCOVER_EXPAND_ALL_TEXT : DISCOVER_COMPACT_TEXT}
    </Button>
  )
}

/** 맨 위 구역 제목: 지난번에 본 뒤 새로 생긴 연결 (Figma 35 시안 NA-03) */
export const DISCOVER_FRESH_TITLE = '새로 찾음'

/**
 * 두 구역 (주제색·라벨 설계서 8장): "과목을 넘는 연결"을 위에, "과목 안의 연결"을 아래에 둔다.
 * fresh가 있으면 그 위에 "새로 찾음" 구역을 둔다(그 안도 과목을 넘는 연결 먼저, groupTintTopics와 같은 순서).
 * 각 구역 안은 받은 묶음 순서 그대로다. 빈 구역은 그리지 않는다
 */
export function TopicGroupSections({
  groups,
  fresh = [],
  idPrefix,
  renderGroup,
}: {
  groups: readonly DiscoveryGroup[]
  /** 지난번에 본 뒤 새로 생긴 연결의 묶음 */
  fresh?: readonly DiscoveryGroup[]
  /** 구역 제목 id 앞부분 (화면마다 다르게) */
  idPrefix: string
  renderGroup: (group: DiscoveryGroup) => ReactNode
}) {
  const sections = discoverySections(groups)
  const freshSections = discoverySections(fresh)
  const freshCount = fresh.reduce((n, g) => n + g.items.length, 0)
  const list = [
    {
      key: 'fresh',
      title: `${DISCOVER_FRESH_TITLE} · ${freshCount}`,
      groups: [...freshSections.cross, ...freshSections.internal],
    },
    { key: 'cross', title: '과목을 넘는 연결', groups: sections.cross },
    { key: 'internal', title: '과목 안의 연결', groups: sections.internal },
  ].filter((s) => s.groups.length > 0)
  return (
    <div>
      {list.map((section) => (
        <section
          key={section.key}
          className={styles.section}
          aria-labelledby={`${idPrefix}-section-${section.key}`}
        >
          <h2 id={`${idPrefix}-section-${section.key}`} className={styles.sectionLabel}>
            {section.title}
          </h2>
          {section.groups.map(renderGroup)}
        </section>
      ))}
    </div>
  )
}

/**
 * 묶음 하나 (Figma TC-08 GroupHeader): 꺾쇠 + 주제 알약(과목 사이는 두 알약을 "확인 전" 점선으로) + 까만 수 배지.
 * 머리 줄 전체가 접고 펴는 버튼이다. 수 배지는 펼쳤을 때 둘 이상일 때만, 접혔을 때는 늘 보인다.
 * 펼치면 entries를 처음 DISCOVER_GROUP_LIMIT개까지 보이고 나머지는 "N개 더 보기"로 편다(이것은 기억하지 않는다).
 * renderEntry는 항목 하나의 <li>를 돌려준다.
 * 묶음 전체를 주제색 옅은 면으로 감싼다 (tintTopicId의 색, groupTintTopics). hideTopicId를 주면(주제 화면) 그 주제의
 * 알약과 점선을 빼고 이어지는 과목만 적는다
 */
export function TopicGroupView<T>({
  group,
  colors,
  tintTopicId,
  hideTopicId,
  open,
  onToggle,
  entries,
  entryKey,
  renderEntry,
}: {
  group: DiscoveryGroup
  colors: ReadonlyMap<string, TopicColorKey>
  /** 묶음 면에 색을 줄 주제. 없으면 앞 주제 */
  tintTopicId?: string
  /** 묶음 머리에 적지 않을 주제 (과목 사이의 묶음에서만) */
  hideTopicId?: string
  open: boolean
  onToggle: () => void
  entries: readonly T[]
  entryKey: (entry: T) => string
  renderEntry: (entry: T) => ReactNode
}) {
  const listId = useId()
  const [showAll, setShowAll] = useState(false)
  const shown = showAll ? entries : entries.slice(0, DISCOVER_GROUP_LIMIT)
  const hidden = entries.length - shown.length
  const shownTopics =
    group.topics.length > 1 && hideTopicId !== undefined
      ? group.topics.filter((t) => t.id !== hideTopicId)
      : group.topics
  const [a, b] = shownTopics.length > 0 ? shownTopics : group.topics
  const colorOf = (id: string): TopicColorKey =>
    id === 'none' ? 'topic-none' : (colors.get(id) ?? 'topic-other')
  return (
    <div
      className={styles.group}
      style={
        {
          '--group-tint': `var(--color-${colorOf(tintTopicId ?? group.topics[0].id)})`,
        } as CSSProperties
      }
    >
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
          {shown.map((entry) => (
            <Fragment key={entryKey(entry)}>{renderEntry(entry)}</Fragment>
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
