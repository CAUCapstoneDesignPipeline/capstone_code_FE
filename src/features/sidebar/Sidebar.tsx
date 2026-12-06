import { useMemo, useRef, useState, type CSSProperties, type Ref } from 'react'
import { useIconOnly } from './useIconOnly'
import { isConnectionsHomeEnabled, isFolderLinkEnabled, type Topic } from '../../api'
import { Button, PanelToggleButton } from '../../components/Button'
import { Icon } from '../../components/Icon'
import { Tooltip } from '../../components/Tooltip'
import { useToast } from '../../components/toastContext'
import { CandidateCountBadge } from '../../components/Badge'
import {
  useAllNotes,
  useCapabilities,
  useCreateTopic,
  useFeatures,
  useMoveNote,
  useNoteTopicId,
  useOpenRecommendations,
  useRecommendationAnswers,
  useSetTopicColor,
  useSwapTopicOrder,
  useTopics,
} from '../../data/queries'
import {
  waitingCountsByNote,
  waitingCountsByTopic,
  waitingRecommendations,
} from '../../lib/openRecommendations'
import { FolderLinkDialog } from '../folderLink/FolderLinkDialog'
import { ImportDialog } from '../import/ImportDialog'
import { PdfImportDialog } from '../import/PdfImportDialog'
import { summarize, useImportRunner } from '../import/useImportRunner'
import { moveNoteErrorMessage } from '../../lib/errorMessages'
import { withRo } from '../../lib/korean'
import { normalizeName } from '../../lib/names'
import { childrenOf, topicChildren, topicPath, topicPathName } from '../../lib/topicTree'
import { useDebouncedValue } from '../../lib/useDebouncedValue'
import { slotOf } from '../../lib/topicColors'
import { canEditTopicTerm } from '../../lib/topicTerm'
import { useTopicColorKeys } from '../../lib/useTopicColorKeys'
import { AccountMenu } from './AccountMenu'
import { DeleteTopicDialog } from './DeleteTopicDialog'
import { MoveTopicDialog } from './MoveTopicDialog'
import type { NoteDrag } from './noteDrag'
import { SearchResults } from './SearchResults'
import styles from './Sidebar.module.css'
import { ThemeToggle } from './ThemeToggle'
import { TopicNameForm } from './TopicNameForm'
import { TopicNode } from './TopicNode'

interface Props {
  /** 마지막으로 연 노트. 그래프를 보는 동안에도 새 노트를 그 주제에 만든다. */
  selectedNoteId: string | null
  onSelectNote: (noteId: string) => void
  /**
   * 검색 결과를 눌렀을 때 (노트 안에서 찾기가 켜진 계정, FE #171): 노트를 열고 그 검색어로 첫 일치로 간다.
   * 없으면 검색 결과도 onSelectNote로 노트만 연다
   */
  onOpenFound?: (noteId: string, query: string) => void
  /** 보고 있는 전체 그래프 (v1, v2). 그래프가 아니면 null */
  graphMode: null | 'v1' | 'v2'
  onOpenGraph: () => void
  /** 전체 그래프 v2를 연다 (기능 플래그 graph_v2가 켜진 때만 항목이 보인다) */
  onOpenGraphV2: () => void
  /** "발견"(답 대기 추천 모아 보기)을 보고 있는지 */
  discoverOpen: boolean
  /** "발견"을 연다 */
  onOpenDiscover: () => void
  /** "찾은 연결"(connections_home이 켜진 계정의 첫 화면, docs #63)을 보고 있는지 */
  connectionsOpen?: boolean
  /** "찾은 연결"을 연다. 켜진 계정에서는 "발견" 항목 자리에 이 항목을 둔다 */
  onOpenConnections?: () => void
  /** 가운데에 열린 주제 화면의 주제 (주제색·라벨 설계서 9장). 없으면 null */
  openTopicId?: string | null
  /** 주제 이름을 눌렀다: 그 주제의 화면을 연다 */
  onOpenTopic?: (topicId: string) => void
  /** 트리에 새 주제 입력칸을 띄웠는지 (빈 화면의 "새 주제" 버튼과 공유) */
  addingTopic: boolean
  onAddingTopicChange: (adding: boolean) => void
  /** 새 노트를 만든다. null이면 미분류 */
  onCreateNote: (topicId: string | null) => void
  creatingNote: boolean
  /** 사이드바를 접는다 */
  onCollapse: () => void
  /** 접기 버튼. 사이드바를 다시 펼치면 여기로 초점을 돌려준다. */
  collapseRef?: Ref<HTMLButtonElement>
}

/** 펼침 상태를 기억할 때 쓰는 키. 미분류는 'none' */
const nodeKey = (topicId: string | null) => topicId ?? 'none'

const SEARCH_MAX = 100
const SEARCH_DELAY_MS = 300
const NO_RECOMMENDATIONS: never[] = []

/** Figma W1-05 Sidebar: 머리 · 검색 · "주제" · 트리 · 미분류 · (아래) 가져오기 · 새 주제 · 새 노트 */
const NEW_TOPIC_TEXT = '새 주제'
const NEW_NOTE_TEXT = '새 노트'
/**
 * 맨 아래 줄의 글자가 모두 들어가는 최소 너비 (px, 줄의 안쪽 너비). 테마 단추 28 + 간격 8×2 + 글자 버튼 82×2.
 * 이보다 좁으면 새 주제·새 노트 두 버튼 모두 아이콘만 남긴다
 */
const ACTIONS_TEXT_MIN = 210

export function Sidebar(props: Props) {
  const {
    selectedNoteId,
    onSelectNote,
    addingTopic,
    onAddingTopicChange,
    graphMode,
    onOpenGraph,
    onOpenGraphV2,
    collapseRef,
  } = props
  const graphOpen = graphMode !== null
  // 받는 중이거나 받지 못했으면 꺼진 것으로 본다 (전체 그래프 v2 설계서 5.1)
  const features = useFeatures().data
  const graphV2Enabled = features?.graphV2Enabled === true
  const connectionsHome =
    isConnectionsHomeEnabled(features) && props.onOpenConnections !== undefined
  // 폴더 연결 (docs #63): 켜진 계정에만 가져오기 옆에 입구가 있다. 꺼져 있으면 가져오기 줄은 그대로다
  const folderLink = isFolderLinkEnabled(features)
  const [folderLinkOpen, setFolderLinkOpen] = useState(false)
  const topics = useTopics()
  // 그래프와 같은 주제 색 (최상위 주제마다 한 칸, 하위 주제는 최상위 색)
  const colorKeys = useTopicColorKeys(topics.data?.topics)
  const setColor = useSetTopicColor()
  // 칸 → 그 칸을 쓰는 최상위 주제 이름 (색 고르기의 "쓰는 중" 표시)
  const slotUsers = useMemo(() => {
    const users = new Map<number, string[]>()
    for (const t of topics.data?.topics ?? []) {
      const slot = t.parentId === null ? slotOf(colorKeys?.get(t.id)) : null
      if (slot !== null) users.set(slot, [...(users.get(slot) ?? []), t.name])
    }
    return users
  }, [topics.data, colorKeys])
  const createTopic = useCreateTopic()
  const swapOrder = useSwapTopicOrder()
  const moveNote = useMoveNote()
  const toast = useToast()
  const selectedTopicId = useNoteTopicId(selectedNoteId)
  // 그래프를 보는 동안에는 트리에서 노트를 강조하지 않는다
  const currentNoteId =
    graphOpen || props.discoverOpen || props.connectionsOpen || props.openTopicId
      ? null
      : selectedNoteId

  // 답 대기 추천 수 (design.md 발견): 노트 줄, 접힌 주제 줄, "발견". 분석이 끝나도 알림 없이 수만 바뀐다
  const discoveries = useCapabilities()?.discoveriesEnabled === true
  const open = useOpenRecommendations(discoveries)
  const { answers } = useRecommendationAnswers()
  const openList = open.data?.recommendations ?? NO_RECOMMENDATIONS
  const waitingTotal = useMemo(
    () => waitingRecommendations(openList, answers).length,
    [openList, answers],
  )
  const waitingByNote = useMemo(() => waitingCountsByNote(openList, answers), [openList, answers])
  // 접힌 주제 줄의 합계는 노트의 주제를 알아야 센다. 답 대기 추천이 있을 때만 모든 노트를 받는다
  const allNotes = useAllNotes(discoveries && waitingTotal > 0)
  const waitingByTopic = useMemo(() => {
    if (!allNotes.data || !topics.data) return new Map<string, number>()
    const noteTopic = new Map(allNotes.data.map((n) => [n.id, n.topicId]))
    const parentOf = new Map(topics.data.topics.map((t) => [t.id, t.parentId]))
    return waitingCountsByTopic(openList, answers, noteTopic, parentOf)
  }, [allNotes.data, topics.data, openList, answers])
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set())
  const [deletingTopic, setDeletingTopic] = useState<Topic | null>(null)
  const [movingTopic, setMovingTopic] = useState<Topic | null>(null)
  /** 하위 주제 입력칸을 띄운 주제 */
  const [addingUnder, setAddingUnder] = useState<string | null>(null)
  const [importOpen, setImportOpenState] = useState(false)
  // 가져오기가 끝났을 때 대화 상자가 열려 있는지 (닫혀 있으면 토스트로 알리고 결과를 지운다, W3-05)
  const importOpenRef = useRef(false)
  const setImportOpen = (open: boolean) => {
    importOpenRef.current = open
    setImportOpenState(open)
  }
  const importer = useImportRunner()
  // PDF 가져오기 (docs #63): 가져오기 창의 입구에서 연다
  const [pdfOpen, setPdfOpen] = useState(false)
  const [query, setQuery] = useState('')
  const actionsRef = useRef<HTMLDivElement>(null)
  const iconOnly = useIconOnly(actionsRef, ACTIONS_TEXT_MIN)
  const q = normalizeName(useDebouncedValue(query, SEARCH_DELAY_MS))
  const searching = query.trim() !== ''

  const topicNames = useMemo(
    () => new Map(topics.data?.topics.map((t) => [t.id, t.name])),
    [topics.data],
  )
  /** 부모별 하위 주제 (BE #141: 목록은 모든 깊이를 한 배열로 준다) */
  const tree = useMemo(() => topicChildren(topics.data?.topics ?? []), [topics.data])

  // 열린 노트가 들어 있는 주제(와 그 위 주제들)는 펼쳐서 보여준다 (새 노트, 이동, 검색 결과에서 열었을 때).
  // 주제가 바뀐 순간에만 펼친다. 사용자가 다시 접으면 그대로 둔다.
  const [revealedTopicId, setRevealedTopicId] = useState<string | null | undefined>(undefined)
  if (selectedTopicId !== undefined && selectedTopicId !== revealedTopicId && topics.data) {
    setRevealedTopicId(selectedTopicId)
    const keys =
      selectedTopicId === null
        ? [nodeKey(null)]
        : topicPath(topics.data.topics, selectedTopicId).map((t) => nodeKey(t.id))
    if (keys.some((k) => !expanded.has(k))) setExpanded(new Set([...expanded, ...keys]))
  }

  function toggle(topicId: string | null) {
    setExpanded((prev) => {
      const next = new Set(prev)
      const key = nodeKey(topicId)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  function handleDropNote(topicId: string | null, drag: NoteDrag) {
    if (drag.fromTopicId === topicId) return
    const name = topicId === null ? '미분류' : (topicNames.get(topicId) ?? '')
    moveNote.mutate(
      { noteId: drag.noteId, topicId },
      {
        onSuccess: () => {
          setExpanded((prev) => new Set(prev).add(nodeKey(topicId)))
          toast('info', `노트를 ${withRo(name)} 옮겼습니다.`)
        },
        onError: (e) => toast('error', moveNoteErrorMessage(e)),
      },
    )
  }

  /** 이 주제를 뺀 칸별 사용 주제 (자기 칸에는 폴더를 그리지 않고 테두리만) */
  function othersUsing(name: string, own: number | null) {
    if (own === null || !slotUsers.has(own)) return slotUsers
    const users = new Map(slotUsers)
    // 최상위 주제 이름은 서로 겹치지 않는다
    const rest = slotUsers.get(own)!.filter((n) => n !== name)
    if (rest.length > 0) users.set(own, rest)
    else users.delete(own)
    return users
  }

  /** 주제 이름: 그 주제의 화면을 열고 노트 목록을 펼친다. 이미 펼쳐져 있으면 접지 않는다 */
  function openTopic(topic: Topic) {
    setExpanded((prev) =>
      prev.has(nodeKey(topic.id)) ? prev : new Set(prev).add(nodeKey(topic.id)),
    )
    props.onOpenTopic?.(topic.id)
  }

  /** 하위 주제 입력칸을 띄운다. 그 주제를 펼쳐 입력칸이 보이게 한다 */
  function addChild(topic: Topic) {
    setQuery('')
    setExpanded((prev) => new Set(prev).add(nodeKey(topic.id)))
    setAddingUnder(topic.id)
  }

  /**
   * 주제 줄 하나와 (펼쳤으면) 그 아래 하위 주제들. index·list는 같은 부모 안의 자리 (위·아래 이동).
   * depth는 트리 깊이 (최상위 0)
   */
  function renderNode(topic: Topic | null, index: number, list: readonly Topic[], depth: number) {
    const topicId = topic?.id ?? null
    // 앞선 순서 바꾸기가 끝나기 전에는 막는다 (요청 두 번이 겹치지 않게).
    const canMove = topic !== null && !swapOrder.isPending
    const move = (direction: 'up' | 'down') => {
      if (!topic) return
      swapOrder.mutate(
        { topic, direction },
        { onError: (e) => toast('error', `순서를 바꾸지 못했습니다. ${e.message}`) },
      )
    }
    const children = topic ? childrenOf(tree, topic.id) : []
    const childTopics =
      topic && (children.length > 0 || addingUnder === topic.id) ? (
        <ul className={styles.list}>
          {children.map((c, i, siblings) => renderNode(c, i, siblings, depth + 1))}
          {addingUnder === topic.id && (
            <li className={styles.childForm}>
              <TopicNameForm
                icon="topic"
                placeholder="하위 주제 이름"
                hint="Enter로 만들기 · Esc로 취소"
                onSubmit={(name) => createTopic.mutateAsync({ name, parentId: topic.id })}
                onDone={() => setAddingUnder(null)}
              />
            </li>
          )}
        </ul>
      ) : null
    return (
      <TopicNode
        key={nodeKey(topicId)}
        topic={topic}
        label={topic?.name ?? '미분류'}
        colorKey={topic ? colorKeys?.get(topic.id) : undefined}
        colorChoice={
          topic && topic.parentId === null
            ? {
                current: slotOf(colorKeys?.get(topic.id)),
                usedBy: othersUsing(topic.name, slotOf(colorKeys?.get(topic.id))),
                onPick: (slot) =>
                  setColor.mutate(
                    { topicId: topic.id, colorSlot: slot },
                    { onError: (e) => toast('error', `색을 바꾸지 못했습니다. ${e.message}`) },
                  ),
              }
            : undefined
        }
        termEditable={topic !== null && canEditTopicTerm(topic, features)}
        count={topic?.noteCount ?? topics.data?.unassignedNoteCount ?? 0}
        depth={depth}
        fullName={topic && topics.data ? topicPathName(topics.data.topics, topic.id) : undefined}
        childTopics={childTopics}
        expanded={expanded.has(nodeKey(topicId))}
        onToggle={() => toggle(topicId)}
        onOpen={topic && props.onOpenTopic ? () => openTopic(topic) : undefined}
        open={topic !== null && topic.id === props.openTopicId}
        onMoveUp={canMove && index > 0 ? () => move('up') : undefined}
        onMoveDown={canMove && index < list.length - 1 ? () => move('down') : undefined}
        onAddChild={topic ? () => addChild(topic) : undefined}
        onMoveTo={topic ? () => setMovingTopic(topic) : undefined}
        onDelete={topic ? () => setDeletingTopic(topic) : undefined}
        onDropNote={(drag) => handleDropNote(topicId, drag)}
        selectedNoteId={currentNoteId}
        onSelectNote={onSelectNote}
        waiting={waitingByTopic.get(nodeKey(topicId)) ?? 0}
        waitingByNote={waitingByNote}
      />
    )
  }

  return (
    <nav className={styles.sidebar} aria-label="주제와 노트">
      <div className={styles.header}>
        CAPSTONE
        <div className={styles.headerRight}>
          <AccountMenu />
          <PanelToggleButton
            ref={collapseRef}
            icon="panel-left-close"
            label="사이드바 접기"
            onClick={props.onCollapse}
          />
        </div>
      </div>

      <label className={styles.field}>
        <Icon name="search" className={styles.muted} />
        <input
          type="search"
          className={styles.input}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setQuery('')
          }}
          placeholder="검색"
          aria-label="노트 검색 (제목·본문)"
          maxLength={SEARCH_MAX}
        />
      </label>

      <div className={styles.scroll}>
        {searching ? (
          <SearchResults
            q={q}
            topicNames={topicNames}
            selectedNoteId={currentNoteId}
            onSelectNote={onSelectNote}
            onOpenFound={props.onOpenFound}
          />
        ) : (
          <>
            {/* 찾은 연결이 켜진 계정: "발견" 대신 "찾은 연결" 하나를 둔다 (design.md 찾은 연결, docs #63) */}
            {connectionsHome && (
              <ul className={styles.list} aria-label="찾은 연결">
                <li>
                  <button
                    type="button"
                    className={styles.item}
                    aria-current={props.connectionsOpen === true}
                    onClick={props.onOpenConnections}
                  >
                    <Icon name="compass" />
                    <span className={styles.label}>찾은 연결</span>
                    {discoveries && waitingTotal > 0 && (
                      <CandidateCountBadge count={waitingTotal} />
                    )}
                  </button>
                </li>
              </ul>
            )}
            {/* 검색 바로 아래 "발견": 답 대기 추천을 모아 본다 (design.md 발견, #107) */}
            {discoveries && !connectionsHome && (
              <ul className={styles.list} aria-label="발견">
                <li>
                  <button
                    type="button"
                    className={styles.item}
                    aria-current={props.discoverOpen}
                    onClick={props.onOpenDiscover}
                  >
                    <Icon name="compass" />
                    <span className={styles.label}>발견</span>
                    {waitingTotal > 0 && <CandidateCountBadge count={waitingTotal} />}
                  </button>
                </li>
              </ul>
            )}
            {/* W3-13: "전체 그래프" */}
            <ul className={styles.list} aria-label="그래프">
              <li>
                <button
                  type="button"
                  className={styles.item}
                  aria-current={graphMode === 'v1'}
                  onClick={onOpenGraph}
                >
                  <Icon name="graph" />
                  <span className={styles.label}>전체 그래프</span>
                </button>
              </li>
              {graphV2Enabled && (
                <li>
                  {/* 전체 그래프 v2 설계서 4.1: "전체 그래프" 아래에 한 단계 들여 쓴다 */}
                  <button
                    type="button"
                    className={styles.item}
                    style={{ '--depth': 1 } as CSSProperties}
                    aria-current={graphMode === 'v2'}
                    onClick={onOpenGraphV2}
                  >
                    <Icon name="graph" />
                    <span className={styles.label}>전체 그래프 v2</span>
                  </button>
                </li>
              )}
            </ul>
            <h2 className={styles.sectionLabel}>주제</h2>
            {topics.isPending && <p className={styles.hint}>불러오는 중…</p>}
            {topics.isError && (
              <div className={styles.loadError} role="alert">
                <p className={styles.hint}>주제를 불러오지 못했습니다. {topics.error.message}</p>
                <Button variant="secondary" onClick={() => topics.refetch()}>
                  다시 시도
                </Button>
              </div>
            )}
            {topics.isSuccess && (
              <>
                <ul className={styles.list}>
                  {topics.data.topics.length === 0 && !addingTopic && (
                    <li className={styles.hint}>아직 주제가 없습니다</li>
                  )}
                  {childrenOf(tree, null).map((t, i, list) => renderNode(t, i, list, 0))}
                  {addingTopic && (
                    <li>
                      <TopicNameForm
                        icon="topic"
                        placeholder="새 주제 이름"
                        hint="Enter로 만들기 · Esc로 취소"
                        onSubmit={(name) => createTopic.mutateAsync({ name })}
                        onDone={() => onAddingTopicChange(false)}
                      />
                    </li>
                  )}
                </ul>
                <ul className={styles.list}>{renderNode(null, -1, [], 0)}</ul>
              </>
            )}
          </>
        )}
      </div>

      {/* Figma W3-01 Sidebar/Import. Markdown 여러 파일 가져오기 (P01·U03) */}
      <div className={styles.import}>
        {folderLink ? (
          <div className={styles.importRow}>
            <Button
              variant="secondary"
              icon="import"
              className={styles.importButton}
              onClick={() => setImportOpen(true)}
            >
              가져오기
            </Button>
            <Button
              variant="secondary"
              icon="topic"
              className={styles.importButton}
              onClick={() => setFolderLinkOpen(true)}
            >
              폴더 연결
            </Button>
          </div>
        ) : (
          <Button
            variant="secondary"
            icon="import"
            className={styles.importButton}
            onClick={() => setImportOpen(true)}
          >
            가져오기
          </Button>
        )}
      </div>

      {/* 테마 단추는 제 크기, 새 주제·새 노트는 남는 너비를 똑같이 나눈다. 사이드바가 좁아 글자가 들어가지 않으면
          두 버튼 모두 아이콘만 남기고 이름은 aria-label과 툴팁으로 알린다 (#143) */}
      <div ref={actionsRef} className={styles.actions} data-icon-only={iconOnly}>
        <ThemeToggle />
        <Tooltip text={NEW_TOPIC_TEXT} disabled={!iconOnly} className={styles.actionSlot}>
          <Button
            variant="secondary"
            icon="plus"
            aria-label={NEW_TOPIC_TEXT}
            className={styles.actionButton}
            onClick={() => {
              setQuery('')
              onAddingTopicChange(true)
            }}
          >
            {!iconOnly && NEW_TOPIC_TEXT}
          </Button>
        </Tooltip>
        <Tooltip text={NEW_NOTE_TEXT} disabled={!iconOnly} className={styles.actionSlot}>
          <Button
            variant="secondary"
            icon="plus"
            aria-label={NEW_NOTE_TEXT}
            className={styles.actionButton}
            disabled={props.creatingNote}
            // 열린 노트의 주제에 만든다. 열린 노트가 없으면 미분류 (W1-01 안내 문구)
            onClick={() => {
              setQuery('')
              props.onCreateNote(selectedTopicId ?? null)
            }}
          >
            {!iconOnly && NEW_NOTE_TEXT}
          </Button>
        </Tooltip>
      </div>

      {deletingTopic && (
        <DeleteTopicDialog
          topic={deletingTopic}
          parentName={
            deletingTopic.parentId === null
              ? null
              : (topicNames.get(deletingTopic.parentId) ?? null)
          }
          childCount={childrenOf(tree, deletingTopic.id).length}
          onClose={() => setDeletingTopic(null)}
        />
      )}
      {movingTopic && topics.data && (
        <MoveTopicDialog
          topic={movingTopic}
          topics={topics.data.topics}
          onMoved={(parentId) => {
            // 옮긴 곳이 보이게 새 부모와 그 위를 펼친다
            if (parentId !== null && topics.data) {
              const keys = topicPath(topics.data.topics, parentId).map((t) => nodeKey(t.id))
              setExpanded((prev) => new Set([...prev, ...keys]))
            }
          }}
          onClose={() => setMovingTopic(null)}
        />
      )}
      {folderLinkOpen && (
        <FolderLinkDialog
          onClose={() => setFolderLinkOpen(false)}
          onOpenImport={() => {
            setFolderLinkOpen(false)
            setImportOpen(true)
          }}
        />
      )}
      {importOpen && (
        <ImportDialog
          run={importer.run}
          // 열린 노트의 주제에 넣는다. 열린 노트가 없으면 미분류 ("새 노트"와 같다, W3-04)
          defaultTopicId={selectedTopicId ?? null}
          onStart={(files, topicId, topicName) =>
            void importer.start(files, topicId, topicName).then((run) => {
              if (importOpenRef.current) return
              const { kind, message } = summarize(run)
              toast(kind, message)
              importer.clear()
            })
          }
          onOpenPdf={() => {
            setImportOpen(false)
            importer.clear()
            setPdfOpen(true)
          }}
          onClose={() => setImportOpen(false)}
          onDone={() => {
            importer.clear()
            setImportOpen(false)
          }}
        />
      )}
      {pdfOpen && (
        <PdfImportDialog
          defaultTopicId={selectedTopicId ?? null}
          onClose={() => setPdfOpen(false)}
          onOpenNote={onSelectNote}
        />
      )}
    </nav>
  )
}
