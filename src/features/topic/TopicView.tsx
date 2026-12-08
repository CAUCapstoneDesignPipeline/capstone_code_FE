import { useMemo, useState, type ReactNode } from 'react'
import type { OpenRecommendation, RecommendationEvidence, Topic } from '../../api'
import type { Bridge } from '../../api/bridges'
import { CandidateCountBadge, CountBadge } from '../../components/Badge'
import { Button } from '../../components/Button'
import { Icon } from '../../components/Icon'
import { TopicLabel, TopicPill } from '../../components/TopicLabel'
import { TopicMark } from '../../components/TopicMark'
import {
  useAllNotes,
  useBridgeGraph,
  useCapabilities,
  useFeatures,
  useOpenRecommendations,
  useRecommendationAnswers,
  useTopics,
} from '../../data/queries'
import {
  discoveryGroups,
  discoverySections,
  groupTintTopics,
  waitingCountsByNote,
} from '../../lib/openRecommendations'
import { josaWa } from '../../lib/korean'
import { relativeDay } from '../../lib/relativeDate'
import type { TopicColorKey } from '../../lib/topicColors'
import { childrenOf, topicChildren } from '../../lib/topicTree'
import { useTopicColorKeys } from '../../lib/useTopicColorKeys'
import { DiscoveryGroupView } from '../discover/DiscoverView'
import {
  connectedSubjects,
  notesInSubtree,
  recentNotes,
  revisitBridges,
  rootTopicId,
  subtreeIds,
  subtreeNoteCount,
  waitingForTopic,
} from './topicScreen'
import styles from './TopicView.module.css'

/** 새 문구 (Figma TC-11). 예전 Figma에 없다 */
export const TOPIC_NO_WAITING_TEXT = '지금 확인할 연결이 없습니다.'
export const TOPIC_NO_CONNECTED_TEXT = '아직 다른 과목과 이어지지 않았습니다.'
export const TOPIC_NO_NOTES_TEXT = '노트 없음'

const NO_COLORS: ReadonlyMap<string, TopicColorKey> = new Map()
const NO_RECOMMENDATIONS: OpenRecommendation[] = []
const NO_BRIDGES: Bridge[] = []

export interface TopicViewProps {
  topicId: string
  onOpenNote: (noteId: string) => void
  onOpenTopic: (topicId: string) => void
  /** "발견에서 모두 보기" */
  onOpenDiscover: () => void
  /** 확인할 연결 머리의 "모두 보기" 글. 없으면 "발견에서 모두 보기" (찾은 연결이 켜진 계정은 다른 글을 준다) */
  openDiscoverLabel?: string
  /** "그래프에서 보기": 전체 그래프 v2를 이 주제(의 최상위 주제)를 고른 채로 연다 */
  onOpenGraph: (topicId: string) => void
  /** 확인할 연결 항목: 발견 탭과 같이 근거 노트와 카드를 연다 */
  onOpenDiscovery: (recommendation: OpenRecommendation) => void
  /** 다시 볼 연결 항목: 그 근거 노트를 열어 문장을 강조한다 */
  onOpenEvidence: (evidence: RecommendationEvidence) => void
  onCreateNote: (topicId: string) => void
  creatingNote: boolean
}

/**
 * 주제 화면 (주제색·라벨 설계서 9장, Figma TC-11 확정안). 사이드바에서 주제 이름을 누르면 가운데에 열린다.
 * 할 일(확인할 연결, 다시 볼 연결)은 옅은 면 하나에, 자료(이어진 과목, 노트)는 옆 제목으로 둔다.
 * 할 일이 하나도 없으면 면을 만들지 않고 확인할 연결도 옆 제목으로 둔다. 지금 API가 주는 값만 쓴다.
 */
export function TopicView(props: TopicViewProps) {
  const { topicId } = props
  const topics = useTopics()
  const list = topics.data?.topics
  const topic = list?.find((t) => t.id === topicId)
  const colors = useTopicColorKeys(list) ?? NO_COLORS

  if (topics.isPending) return <Shell>{<p className={styles.hint}>불러오는 중…</p>}</Shell>
  if (!topic || !list)
    return (
      <Shell>
        <p className={styles.hint}>삭제된 주제입니다.</p>
      </Shell>
    )
  return <TopicContent {...props} topic={topic} topics={list} colors={colors} />
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className={styles.view}>
      <header className={styles.topBar} />
      <div className={styles.body}>{children}</div>
    </div>
  )
}

function TopicContent({
  topic,
  topics,
  colors,
  onOpenNote,
  onOpenTopic,
  onOpenDiscover,
  openDiscoverLabel = '발견에서 모두 보기',
  onOpenGraph,
  onOpenDiscovery,
  onOpenEvidence,
  onCreateNote,
  creatingNote,
}: TopicViewProps & {
  topic: Topic
  topics: readonly Topic[]
  colors: ReadonlyMap<string, TopicColorKey>
}) {
  const capabilities = useCapabilities()
  const discoveries = capabilities?.discoveriesEnabled === true
  // 그래프 기능이 꺼졌거나(AI-off) 전체 그래프 v2가 꺼진 계정은 다시 볼 연결·이어진 과목을 숨긴다
  const features = useFeatures().data
  const graphOn = capabilities?.graphEnabled === true && features?.graphV2Enabled === true
  const open = useOpenRecommendations(discoveries)
  const { answers } = useRecommendationAnswers()
  const allNotes = useAllNotes(true)
  const bridges = useBridgeGraph(graphOn)

  const ids = useMemo(() => subtreeIds(topics, topic.id), [topics, topic.id])
  const noteIds = useMemo(() => notesInSubtree(allNotes.data ?? [], ids), [allNotes.data, ids])
  const openList = open.data?.recommendations ?? NO_RECOMMENDATIONS
  const waiting = useMemo(
    () => waitingForTopic(openList, answers, noteIds),
    [openList, answers, noteIds],
  )
  const sections = useMemo(
    () => discoverySections(discoveryGroups(waiting, answers)),
    [waiting, answers],
  )
  const waitingByNote = useMemo(() => waitingCountsByNote(openList, answers), [openList, answers])
  const bridgeList = bridges.data?.bridges ?? NO_BRIDGES
  const rootId = rootTopicId(topics, topic.id)
  const revisit = useMemo(
    () => (graphOn ? revisitBridges(bridgeList, noteIds) : []),
    [graphOn, bridgeList, noteIds],
  )
  const connected = useMemo(
    () => connectedSubjects(bridgeList, noteIds, rootId),
    [bridgeList, noteIds, rootId],
  )
  const children = childrenOf(topicChildren(topics), topic.id)
  const notes = recentNotes((allNotes.data ?? []).filter((n) => n.topicId === topic.id))
  const colorOf = (id: string): TopicColorKey =>
    id === 'none' ? 'topic-none' : (colors.get(id) ?? 'topic-other')
  const hasTodo = waiting.length > 0 || revisit.length > 0
  const groups = [...sections.cross, ...sections.internal]
  // 이 주제의 화면이라 묶음 머리에는 이어지는 과목만 적고, 면도 그 과목의 색이다 (묶음은 최상위 주제 쌍이다)
  const tints = groupTintTopics(groups, rootId)

  return (
    <div className={styles.view}>
      <header className={styles.topBar}>
        <TopicMark colorKey={colorOf(topic.id)} />
        <h1 className={styles.title}>{topic.name}</h1>
        <Button
          variant="secondary"
          icon="plus"
          className={styles.newNote}
          disabled={creatingNote}
          onClick={() => onCreateNote(topic.id)}
        >
          새 노트
        </Button>
      </header>
      <div className={styles.body}>
        <div className={styles.page}>
          {hasTodo ? (
            // 할 일은 옅은 면 하나에. 면 안에서는 구역 제목이 내용 위에 온다
            <div className={styles.todo}>
              <section aria-labelledby="topic-waiting">
                <div className={styles.zoneHead}>
                  <h2 id="topic-waiting" className={styles.sectionTitle}>
                    확인할 연결
                  </h2>
                  {waiting.length > 0 && <CandidateCountBadge count={waiting.length} />}
                  <Button variant="text-link" className={styles.headLink} onClick={onOpenDiscover}>
                    {openDiscoverLabel}
                  </Button>
                </div>
                {groups.length > 0 ? (
                  groups.map((g) => (
                    <WaitingGroup
                      key={g.id}
                      group={g}
                      colors={colors}
                      tintTopicId={tints.get(g.id)}
                      hideTopicId={rootId}
                      onOpen={onOpenDiscovery}
                    />
                  ))
                ) : (
                  <p className={styles.zoneHint}>{TOPIC_NO_WAITING_TEXT}</p>
                )}
              </section>
              {revisit.length > 0 && (
                <section aria-labelledby="topic-revisit" className={styles.zoneSection}>
                  <div className={styles.zoneHead}>
                    <h2 id="topic-revisit" className={styles.sectionTitle}>
                      다시 볼 연결
                    </h2>
                    <CountBadge count={revisit.length} label={`다시 볼 연결 ${revisit.length}개`} />
                  </div>
                  <ul className={styles.list}>
                    {revisit.map((b) => (
                      <RevisitItem
                        key={b.id}
                        bridge={b}
                        colorOf={colorOf}
                        onOpen={() =>
                          onOpenEvidence(
                            noteIds.has(b.a.evidence.noteId) ? b.a.evidence : b.b.evidence,
                          )
                        }
                      />
                    ))}
                  </ul>
                </section>
              )}
            </div>
          ) : (
            <SideSection id="topic-waiting" title="확인할 연결">
              <p className={styles.sideHint}>{TOPIC_NO_WAITING_TEXT}</p>
            </SideSection>
          )}

          {graphOn && (
            <SideSection
              id="topic-connected"
              title="이어진 과목"
              link={
                <button
                  type="button"
                  className={styles.sideLink}
                  onClick={() => onOpenGraph(rootId)}
                >
                  그래프에서 보기
                </button>
              }
            >
              {connected.length > 0 ? (
                <ul className={styles.connected}>
                  {connected.map((c) => (
                    <li key={c.topic.id} className={styles.connectedItem}>
                      <span className={styles.solidLine} aria-hidden />
                      <TopicPill name={c.topic.name} colorKey={colorOf(c.topic.id)} />
                      <CountBadge count={c.count} label={`연결 ${c.count}개`} />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={styles.sideHint}>{TOPIC_NO_CONNECTED_TEXT}</p>
              )}
            </SideSection>
          )}

          <SideSection
            id="topic-notes"
            title="노트"
            count={
              <CountBadge
                count={subtreeNoteCount(topics, ids)}
                label={`노트 ${subtreeNoteCount(topics, ids)}개`}
              />
            }
          >
            {children.length === 0 && notes.length === 0 ? (
              <p className={styles.sideHint}>
                {allNotes.isPending ? '불러오는 중…' : TOPIC_NO_NOTES_TEXT}
              </p>
            ) : (
              <ul className={styles.list}>
                {children.map((c) => (
                  <li key={c.id}>
                    <button type="button" className={styles.row} onClick={() => onOpenTopic(c.id)}>
                      <TopicMark colorKey={colorOf(c.id)} className={styles.rowMark} />
                      <span className={styles.link}>{c.name}</span>
                      <CountBadge count={c.noteCount} label={`노트 ${c.noteCount}개`} />
                    </button>
                  </li>
                ))}
                {notes.map((n) => {
                  const count = waitingByNote.get(n.id) ?? 0
                  return (
                    <li key={n.id}>
                      <button type="button" className={styles.row} onClick={() => onOpenNote(n.id)}>
                        <Icon name="note" />
                        <span className={styles.link}>{n.title}</span>
                        <span className={styles.spacer} />
                        {count > 0 && <CandidateCountBadge count={count} />}
                        <span className={styles.date}>{relativeDay(n.updatedAt)}</span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </SideSection>
        </div>
      </div>
    </div>
  )
}

/** 옆 제목 구역: 제목은 왼쪽 열(104px), 내용은 오른쪽 열. 좁으면 제목을 내용 위로 쌓는다 */
function SideSection({
  id,
  title,
  count,
  link,
  children,
}: {
  id: string
  title: string
  count?: ReactNode
  link?: ReactNode
  children: ReactNode
}) {
  return (
    <section className={styles.side} aria-labelledby={id}>
      <div className={styles.sideHead}>
        <div className={styles.sideTitleRow}>
          <h2 id={id} className={styles.sectionTitle}>
            {title}
          </h2>
          {count}
        </div>
        {link}
      </div>
      <div className={styles.sideBody}>{children}</div>
    </section>
  )
}

/** 확인할 연결의 묶음: 발견 탭의 묶음 부품. 처음에는 펼치고, 접은 상태는 이 화면에서만 기억한다 */
function WaitingGroup({
  group,
  colors,
  tintTopicId,
  hideTopicId,
  onOpen,
}: {
  group: Parameters<typeof DiscoveryGroupView>[0]['group']
  colors: ReadonlyMap<string, TopicColorKey>
  tintTopicId?: string
  hideTopicId: string
  onOpen: (recommendation: OpenRecommendation) => void
}) {
  const [open, setOpen] = useState(true)
  return (
    <DiscoveryGroupView
      group={group}
      colors={colors}
      tintTopicId={tintTopicId}
      hideTopicId={hideTopicId}
      open={open}
      onToggle={() => setOpen((v) => !v)}
      onOpen={onOpen}
    />
  )
}

/**
 * 다시 볼 연결 한 줄: 빨간 점선 고리, "이해 안 됨", 결론, 주제 라벨 줄(과목 사이는 라벨 ↔ 라벨, 과목 안은 라벨 하나).
 * 그래프 v2 패널의 BridgeItem과 같은 모양이다. BridgeItem은 따로 불러오는 그래프 화면 파일에 있어 여기서는 다시 그린다
 */
function RevisitItem({
  bridge: b,
  colorOf,
  onOpen,
}: {
  bridge: Bridge
  colorOf: (id: string) => TopicColorKey
  onOpen: () => void
}) {
  return (
    <li>
      <button type="button" className={styles.revisit} onClick={onOpen}>
        <span className={styles.revisitMarker} aria-hidden />
        <span className={styles.revisitBody}>
          <span className={styles.confused}>이해 안 됨</span>
          <span className={styles.conclusion}>{b.conclusion}</span>
          <span className={styles.revisitTopics}>
            <TopicLabel size="sm" name={b.a.topic.name} colorKey={colorOf(b.a.topic.id)} />
            {b.crossTopic && (
              <>
                <Icon name="arrow-both" className={styles.smallIcon} />
                <span className={styles.srOnly}>{josaWa(b.a.topic.name)} </span>
                <TopicLabel size="sm" name={b.b.topic.name} colorKey={colorOf(b.b.topic.id)} />
              </>
            )}
          </span>
        </span>
      </button>
    </li>
  )
}
