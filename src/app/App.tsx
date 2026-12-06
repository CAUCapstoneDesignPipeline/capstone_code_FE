import { useQueryClient } from '@tanstack/react-query'
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import { Button, PanelToggleButton } from '../components/Button'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { ErrorBoundary } from '../components/ErrorBoundary'
import { useToast } from '../components/toastContext'
import {
  isConnectionsHomeEnabled,
  type OpenRecommendation,
  type RecommendationEvidence,
} from '../api'
import {
  useCapabilities,
  useCreateUntitledNote,
  keys,
  useFeatures,
  useOpenRecommendations,
  useRecommendationAnswers,
  useRecommendationDeck,
} from '../data/queries'
import type { LeaveGuard } from '../features/editor/NoteEditor'
import { NotePane, type EvidenceRequest } from '../features/note/NotePane'
import { InsertBridge, InsertBridgeContext } from '../features/recommend/insertBridge'
import { RecommendPanel, type PanelFocus } from '../features/recommend/RecommendPanel'
import { ConnectionsHome } from '../features/connections/ConnectionsHome'
import { DiscoverView } from '../features/discover/DiscoverView'
import { TopicView } from '../features/topic/TopicView'
import { Sidebar } from '../features/sidebar/Sidebar'
import { CONNECTIONS_OPEN_ALL_TEXT } from '../lib/connectionsHome'
import { cardsForNote, panelCardLimit } from '../lib/openRecommendations'
import { splitRecommendations } from '../lib/recommendations'
import styles from './App.module.css'
import { GRAPH_V2_OFF_MESSAGE, graphV2Lost, type GraphMode } from './graphMode'
import {
  dragMax,
  fitWidths,
  isMacPlatform,
  overlayWidth,
  shortcutLabel,
  shortcutSide,
  type Side,
} from './panelLayout'
import { ResizeHandle } from './ResizeHandle'
import { usePanelSide, useViewportWidth } from './usePanelSide'

// 그래프 화면은 Cytoscape가 커서(약 400KB) 열 때 따로 불러온다.
const GraphView = lazy(() =>
  import('../features/graph/GraphView').then((m) => ({ default: m.GraphView })),
)
// 전체 그래프 v2는 v1과 다른 묶음이다. v2만 여는 사용자가 Cytoscape를, v1만 여는 사용자가 d3를 받지 않게 한다.
const BridgeView = lazy(() =>
  import('../features/graph/BridgeView').then((m) => ({ default: m.BridgeView })),
)

/** 가운데 화면: 노트 편집기 또는 전체 그래프 (v1, v2) */
/** viaEvidence: 추천 카드의 근거를 눌러 가는 이동 (패널은 원래 추천을 그대로 보인다, W3-12) */
type Target =
  | { kind: 'note'; noteId: string; viaEvidence?: boolean }
  | { kind: 'graph'; mode: Exclude<GraphMode, null>; topicId?: string }
  | { kind: 'discover' }
  | { kind: 'topic'; topicId: string }
  /** "찾은 연결" (connections_home이 켜진 계정의 첫 화면, docs #63) */
  | { kind: 'connections' }

export function App() {
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null)
  const [graphMode, setGraphMode] = useState<GraphMode>(null)
  const graphOpen = graphMode !== null
  /** 가운데에 "발견"(답 대기 추천 모아 보기)을 보이는지 (#107) */
  const [discoverOpen, setDiscoverOpen] = useState(false)
  /** 가운데에 연 주제 화면 (주제색·라벨 설계서 9장). 노트·그래프·발견을 열면 닫힌다 */
  const [openTopicId, setOpenTopicId] = useState<string | null>(null)
  /** 주제 화면의 "그래프에서 보기"로 전체 그래프 v2를 열 때 처음 고를 주제 */
  const [graphTopicId, setGraphTopicId] = useState<string | null>(null)
  /**
   * "찾은 연결"을 보는지 (docs #63). 'auto'는 아직 어디로도 옮기지 않은 처음 상태로, connections_home이 켜진 계정이면
   * 찾은 연결을 보인다(꺼진 계정은 지금처럼 빈 편집기). 한 번 다른 화면으로 옮기면 true·false로 정해진다
   */
  const [connectionsChoice, setConnectionsChoice] = useState<'auto' | boolean>('auto')
  /** "발견"에서 고른 추천. 패널이 그 카드를 맨 앞에 두고 보인다 */
  const [panelFocus, setPanelFocus] = useState<PanelFocus | null>(null)
  // 양옆 칸 (#116): 경계선을 끌어 너비를 바꾸고, 좁은 창에서는 접어 두었다가 펴면 가운데 위에 겹쳐 띄운다
  const viewportWidth = useViewportWidth()
  // 칸 상태와 ref를 나눠 둔다 (렌더 중에 ref가 든 객체를 읽지 않게)
  const {
    containerRef: sidebarRef,
    collapseRef: collapseSidebarRef,
    expandRef: expandSidebarRef,
    ...sidebar
  } = usePanelSide('sidebar', viewportWidth)
  const {
    containerRef: panelRef,
    collapseRef: collapsePanelRef,
    expandRef: expandPanelRef,
    ...panel
  } = usePanelSide<HTMLDivElement>('panel', viewportWidth)
  const mac = isMacPlatform()
  // 그래프 화면은 오른쪽에 자기 정보 패널이 있어 추천 패널을 숨긴다 (접힘 상태는 그대로 둔다).
  const panelPlacement = graphOpen ? 'hidden' : panel.placement
  const panelCollapsed = panel.placement === 'hidden'
  const panelHidden = panelPlacement === 'hidden'
  const fitted = fitWidths(
    viewportWidth,
    sidebar.placement === 'docked' ? sidebar.width : null,
    panelPlacement === 'docked' ? panel.width : null,
  )
  const sidebarWidth =
    sidebar.placement === 'overlay'
      ? overlayWidth('sidebar', sidebar.width, viewportWidth)
      : (fitted.sidebar ?? sidebar.width)
  const panelWidth =
    panelPlacement === 'overlay'
      ? overlayWidth('panel', panel.width, viewportWidth)
      : (fitted.panel ?? panel.width)
  const overlayOpen = sidebar.placement === 'overlay' || panelPlacement === 'overlay'

  /** 칸을 편다. 겹쳐 띄우는 칸은 한 번에 하나만 둔다 */
  function openSide(side: Side, moveFocus = true) {
    const [me, other] = side === 'sidebar' ? [sidebar, panel] : [panel, sidebar]
    if (other.placement === 'overlay') other.setOpen(false, { moveFocus: false })
    me.setOpen(true, { moveFocus })
  }

  function closeOverlays() {
    if (sidebar.placement === 'overlay') sidebar.setOpen(false, { moveFocus: false })
    if (panel.placement === 'overlay') panel.setOpen(false, { moveFocus: false })
  }

  /** ⌘\ · ⌘⇧\: 초점은 그대로 두고 접거나 편다 (접는 칸 안에 초점이 있었으면 펴기 버튼으로 옮긴다) */
  function toggleSide(side: Side) {
    if (side === 'panel' && graphOpen) return
    const me = side === 'sidebar' ? sidebar : panel
    if (me.open) me.setOpen(false, { moveFocus: false })
    else openSide(side, false)
  }
  const toggleSideRef = useRef(toggleSide)
  useEffect(() => {
    toggleSideRef.current = toggleSide
  })
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.defaultPrevented || e.repeat) return
      const side = shortcutSide(e, isMacPlatform())
      if (!side) return
      e.preventDefault()
      toggleSideRef.current(side)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  /** 겹쳐 띄운 칸은 Esc로 닫는다 */
  function closeOnEscape(e: ReactKeyboardEvent, side: Side) {
    const me = side === 'sidebar' ? sidebar : panel
    if (e.key !== 'Escape' || e.defaultPrevented || me.placement !== 'overlay') return
    e.preventDefault()
    me.setOpen(false)
  }
  /** 사이드바 트리에 새 주제 입력칸을 띄웠는지 (사이드바 아래 버튼·빈 화면 버튼 공통) */
  const [addingTopic, setAddingTopic] = useState(false)
  const createNote = useCreateUntitledNote()
  // AI 기능 여부를 처음에 받아 둔다. 노트를 열 때 패널이 이것을 기다리지 않게 한다.
  useCapabilities()
  const toast = useToast()
  const features = useFeatures()
  /** 전체 그래프 v2를 보는 중에 기능 플래그가 꺼졌다: v1 그래프로 돌려보내고 알린다 (설계서 4.1) */
  // 플래그 변화와 BridgeView의 404가 함께 와도 한 번만 알린다
  const graphModeRef = useRef(graphMode)
  useEffect(() => {
    graphModeRef.current = graphMode
  }, [graphMode])
  const queryClient = useQueryClient()
  const leaveGraphV2 = useCallback(() => {
    if (graphModeRef.current !== 'v2') return
    graphModeRef.current = 'v1'
    setGraphMode('v1')
    toast('info', GRAPH_V2_OFF_MESSAGE)
    // 연결 조회가 먼저 404를 받으면 플래그는 아직 켜진 값일 수 있다. 다시 받아 사이드바 항목도 숨긴다
    void queryClient.invalidateQueries({ queryKey: keys.features })
  }, [toast, queryClient])
  const featuresLost = graphV2Lost(graphMode, features.data)
  const connectionsHome = isConnectionsHomeEnabled(features.data)
  // 플래그가 꺼지면(꺼진 계정·받는 중·실패) 찾은 연결을 보이지 않는다. 처음 상태면 지금의 빈 편집기다
  const connectionsOpen =
    connectionsHome &&
    (connectionsChoice === true ||
      (connectionsChoice === 'auto' &&
        selectedNoteId === null &&
        !graphOpen &&
        !discoverOpen &&
        openTopicId === null))
  useEffect(() => {
    if (featuresLost) leaveGraphV2()
  }, [featuresLost, leaveGraphV2])
  // 추천 카드를 노트에 끌어다 놓기: 패널과 열린 편집기를 잇는다 (Issue #43)
  const [insertBridge] = useState(() => new InsertBridge())
  const leaveGuard = useRef<LeaveGuard | null>(null)
  const registerLeaveGuard = useCallback((guard: LeaveGuard | null) => {
    leaveGuard.current = guard
  }, [])
  const clearSelection = useCallback(() => setSelectedNoteId(null), [])
  /** 저장 안 된 내용이 있어 확인을 기다리는 이동 */
  const [leaving, setLeaving] = useState<{ to: Target; reason: string } | null>(null)
  /** 추천 카드에서 누른 근거 (W3-12). 그 노트가 열리면 편집기가 문장을 강조한다. seq는 같은 근거를 다시 눌렀을 때 구분한다 */
  const [evidenceRequest, setEvidenceRequest] = useState<EvidenceRequest | null>(null)
  /** 오른쪽 패널이 추천을 보이는 노트. 보통은 연 노트지만, 근거로 이동하면 바꾸지 않는다 (카드가 패널에 그대로 남는다) */
  const [panelNoteId, setPanelNoteId] = useState<string | null>(null)

  // W3-14b: 패널이 접힌 동안 새 추천이 오면 펴기 버튼에 새 카드 수 배지. 펴면 본 것으로 하고 배지를 지운다.
  // 패널이 저절로 열리지는 않는다. 패널이 펴져 있는 동안 보인 카드를 기억해 두고, 그 뒤에 새로 보이는 카드만 센다.
  const { answers } = useRecommendationAnswers()
  const { deck: panelDeck } = useRecommendationDeck(graphOpen ? null : panelNoteId)
  // 패널과 같은 노트별 장수 (서버가 noteCardLimit을 주지 않으면 5, "더 보기"로 펼쳤으면 모두). 목록은 패널·사이드바가 받는다
  const cardLimit = panelCardLimit(useOpenRecommendations(false).data, panelDeck.moreShown === true)
  const visibleIds = splitRecommendations(panelDeck.cards, answers, cardLimit).visible.map(
    (r) => r.id,
  )
  const visibleKey = `${panelNoteId}:${visibleIds.join(',')}`
  const [seenKey, setSeenKey] = useState('')
  if (!panelCollapsed && !graphOpen && seenKey !== visibleKey) setSeenKey(visibleKey)
  const seen = new Set(seenKey.slice(seenKey.indexOf(':') + 1).split(','))
  const sameNote = seenKey.startsWith(`${panelNoteId}:`)
  const newRecommendations =
    panelCollapsed && !graphOpen ? visibleIds.filter((id) => !sameNote || !seen.has(id)).length : 0

  function show(target: Target) {
    // 좁은 창에서 겹쳐 띄운 사이드바로 다른 화면을 골랐으면 닫아 가운데를 보인다
    if (sidebar.placement === 'overlay') sidebar.setOpen(false, { moveFocus: false })
    setOpenTopicId(target.kind === 'topic' ? target.topicId : null)
    setConnectionsChoice(target.kind === 'connections')
    if (target.kind === 'graph') {
      setGraphTopicId(target.topicId ?? null)
      setGraphMode(target.mode)
      setDiscoverOpen(false)
    } else if (target.kind === 'discover') {
      setDiscoverOpen(true)
      setGraphMode(null)
    } else if (target.kind === 'topic' || target.kind === 'connections') {
      setGraphMode(null)
      setDiscoverOpen(false)
    } else {
      setSelectedNoteId(target.noteId)
      if (!target.viaEvidence) setPanelNoteId(target.noteId)
      setGraphMode(null)
      setDiscoverOpen(false)
    }
  }

  const targetKey = (target: Target) =>
    target.kind === 'graph'
      ? `graph:${target.mode}`
      : target.kind === 'discover'
        ? 'discover'
        : target.kind === 'topic'
          ? `topic:${target.topicId}`
          : target.kind === 'connections'
            ? 'connections'
            : target.noteId

  /** 다른 노트나 그래프로 간다. 열린 노트에 저장 안 된 내용이 있으면 먼저 묻는다. */
  function go(target: Target) {
    const here = graphMode
      ? `graph:${graphMode}`
      : connectionsOpen
        ? 'connections'
        : discoverOpen
          ? 'discover'
          : openTopicId
            ? `topic:${openTopicId}`
            : selectedNoteId
    if (targetKey(target) === here) return
    const reason = leaveGuard.current?.() ?? null
    if (reason) setLeaving({ to: target, reason })
    else show(target)
  }

  const selectNote = (noteId: string) => go({ kind: 'note', noteId })
  /** 답 대기 추천 모아 보기: 찾은 연결이 켜진 계정은 찾은 연결, 아니면 지금처럼 "발견" */
  const openDiscover = () => go(connectionsHome ? { kind: 'connections' } : { kind: 'discover' })

  /** 근거로 이동 (W3-12): 노트를 열고(저장 안 된 내용이 있으면 먼저 묻는다) 근거 문장을 강조한다 */
  function openEvidence(evidence: RecommendationEvidence) {
    setEvidenceRequest((prev) => ({ evidence, seq: (prev?.seq ?? 0) + 1 }))
    go({ kind: 'note', noteId: evidence.noteId, viaEvidence: true })
  }

  /**
   * 그래프의 근거로 이동 (Galaxy 손님 키워드 팝업 → W3-12와 같다). 추천 카드에서 가는 것과 달리
   * 패널도 그 노트를 따라간다 (그래프에서는 지켜 둘 추천이 없다). 본문의 전에 배운 내용 창의 "노트 열기"도
   * 같은 이유로 이 길로 예전 노트를 열고 그 문장을 강조한다 (Reminder.source는 근거와 같은 모양이다)
   */
  function openGraphEvidence(evidence: RecommendationEvidence) {
    setEvidenceRequest((prev) => ({ evidence, seq: (prev?.seq ?? 0) + 1 }))
    go({ kind: 'note', noteId: evidence.noteId })
  }

  /**
   * "발견"의 항목 (#107): 근거 A 노트를 열어 문장을 강조하고, 패널도 그 노트를 따라가 고른 카드를 맨 앞에 보인다.
   * 패널이 접혀 있으면 편다 (카드를 보러 온 것이므로)
   */
  function openDiscovery(r: OpenRecommendation) {
    const noteId = r.evidenceA.noteId
    const [card] = cardsForNote([r], noteId)
    setEvidenceRequest((prev) => ({ evidence: r.evidenceA, seq: (prev?.seq ?? 0) + 1 }))
    setPanelFocus((prev) => ({ noteId, card, seq: (prev?.seq ?? 0) + 1 }))
    openSide('panel')
    go({ kind: 'note', noteId })
  }

  /** 새 노트는 겹치지 않는 기본 제목("제목 없음", "제목 없음 1", …)으로 만들고 바로 연다. topicId가 null이면 미분류 */
  function createNoteIn(topicId: string | null) {
    createNote.mutate(topicId, {
      onSuccess: (note) => selectNote(note.id),
      onError: (e) => toast('error', `노트를 만들지 못했습니다. ${e.message}`),
    })
  }

  return (
    <InsertBridgeContext.Provider value={insertBridge}>
      <div
        className={[
          styles.app,
          sidebar.placement !== 'docked' && styles.sidebarCollapsed,
          sidebar.placement === 'overlay' && styles.sidebarOverlay,
          panelPlacement !== 'docked' && styles.panelHidden,
          panelPlacement === 'overlay' && styles.panelOverlay,
          panelCollapsed && !graphOpen && styles.panelExpandable,
        ]
          .filter(Boolean)
          .join(' ')}
        style={
          {
            '--layout-sidebar-width': `${sidebarWidth}px`,
            '--layout-panel-width': `${panelWidth}px`,
          } as CSSProperties
        }
      >
        {/* 접어도 내리지 않고 숨긴다. 검색어·펼친 주제가 그대로 남는다. */}
        <aside
          ref={sidebarRef}
          className={styles.sidebar}
          hidden={sidebar.placement === 'hidden'}
          onKeyDown={(e) => closeOnEscape(e, 'sidebar')}
        >
          <Sidebar
            selectedNoteId={selectedNoteId}
            graphMode={graphMode}
            onOpenGraph={() => go({ kind: 'graph', mode: 'v1' })}
            onOpenGraphV2={() => go({ kind: 'graph', mode: 'v2' })}
            discoverOpen={discoverOpen}
            onOpenDiscover={() => go({ kind: 'discover' })}
            connectionsOpen={connectionsOpen}
            onOpenConnections={() => go({ kind: 'connections' })}
            openTopicId={openTopicId}
            onOpenTopic={(topicId) => go({ kind: 'topic', topicId })}
            onSelectNote={selectNote}
            addingTopic={addingTopic}
            onAddingTopicChange={setAddingTopic}
            onCreateNote={createNoteIn}
            creatingNote={createNote.isPending}
            onCollapse={() => sidebar.setOpen(false)}
            collapseRef={collapseSidebarRef}
          />
        </aside>
        <main className={styles.main}>
          {sidebar.placement === 'hidden' && (
            <PanelToggleButton
              ref={expandSidebarRef}
              icon="panel-left-open"
              label="사이드바 펼치기"
              className={`${styles.expandButton} ${styles.expandSidebar}`}
              onClick={() => openSide('sidebar')}
            />
          )}
          {panelCollapsed && !graphOpen && (
            <PanelToggleButton
              ref={expandPanelRef}
              icon="panel-right-open"
              label={
                newRecommendations > 0
                  ? `패널 펼치기 · 새 추천 ${newRecommendations}개`
                  : '패널 펼치기'
              }
              className={`${styles.expandButton} ${styles.expandPanel}`}
              onClick={() => openSide('panel')}
            />
          )}
          {panelCollapsed && !graphOpen && newRecommendations > 0 && (
            // 수가 바뀌면 다시 그려 배지가 다시 튀어나온다 (transitions.dev notification badge)
            <span key={newRecommendations} className={styles.expandBadge} aria-hidden>
              {newRecommendations}
            </span>
          )}
          {graphOpen ? (
            // 그래프 화면 파일을 못 받으면(오프라인, 새 배포로 옛 파일이 사라짐) 앱 전체 대신 이 자리만 알린다.
            <ErrorBoundary
              fallback={
                <div className={styles.notice} role="alert">
                  <p>그래프 화면을 불러오지 못했습니다. 인터넷 연결을 확인하고 새로 고침하세요.</p>
                  <Button variant="secondary" onClick={() => window.location.reload()}>
                    새로 고침
                  </Button>
                </div>
              }
            >
              <Suspense fallback={<p className={styles.notice}>불러오는 중…</p>}>
                {graphMode === 'v2' ? (
                  <BridgeView
                    initialTopicId={graphTopicId ?? undefined}
                    onOpenEvidence={openEvidence}
                    onOpenNote={selectNote}
                    onUnavailable={leaveGraphV2}
                  />
                ) : (
                  <GraphView onOpenNote={selectNote} onOpenEvidence={openGraphEvidence} />
                )}
              </Suspense>
            </ErrorBoundary>
          ) : connectionsOpen ? (
            <ConnectionsHome onOpen={openDiscovery} />
          ) : discoverOpen ? (
            <DiscoverView onOpen={openDiscovery} />
          ) : openTopicId ? (
            <TopicView
              topicId={openTopicId}
              onOpenNote={selectNote}
              onOpenTopic={(topicId) => go({ kind: 'topic', topicId })}
              onOpenDiscover={openDiscover}
              openDiscoverLabel={connectionsHome ? CONNECTIONS_OPEN_ALL_TEXT : undefined}
              onOpenGraph={(topicId) => go({ kind: 'graph', mode: 'v2', topicId })}
              onOpenDiscovery={openDiscovery}
              onOpenEvidence={openEvidence}
              onCreateNote={createNoteIn}
              creatingNote={createNote.isPending}
            />
          ) : (
            <NotePane
              noteId={selectedNoteId}
              evidenceRequest={
                evidenceRequest?.evidence.noteId === selectedNoteId ? evidenceRequest : null
              }
              registerLeaveGuard={registerLeaveGuard}
              onCreateNote={() => createNoteIn(null)}
              onCreateTopic={() => setAddingTopic(true)}
              onNoteGone={clearSelection}
              onOpenNote={selectNote}
              onOpenReminderSource={openGraphEvidence}
            />
          )}
        </main>
        {/* 노트를 열지 않아도 보인다. 그래프 화면에서는 숨긴다 (W3-13). 숨겨도 내리지 않아 챗봇 대화가 남는다. */}
        <div
          ref={panelRef}
          className={styles.panel}
          hidden={panelHidden}
          onKeyDown={(e) => closeOnEscape(e, 'panel')}
        >
          <RecommendPanel
            noteId={graphOpen ? null : panelNoteId}
            hidden={panelHidden}
            onOpenEvidence={openEvidence}
            onCollapse={() => panel.setOpen(false)}
            collapseRef={collapsePanelRef}
            focus={panelFocus}
          />
        </div>

        {overlayOpen && (
          <div className={styles.backdrop} onPointerDown={closeOverlays} aria-hidden />
        )}
        {sidebar.placement !== 'hidden' && (
          <ResizeHandle
            side="sidebar"
            width={sidebarWidth}
            maxWidth={dragMax('sidebar', viewportWidth, sidebar.placement, fitted.panel)}
            overlay={sidebar.placement === 'overlay'}
            shortcut={shortcutLabel('sidebar', mac)}
            onResize={sidebar.setWidth}
            onReset={sidebar.resetWidth}
            onClose={() => sidebar.setOpen(false)}
          />
        )}
        {panelPlacement !== 'hidden' && (
          <ResizeHandle
            side="panel"
            width={panelWidth}
            maxWidth={dragMax('panel', viewportWidth, panelPlacement, fitted.sidebar)}
            overlay={panelPlacement === 'overlay'}
            shortcut={shortcutLabel('panel', mac)}
            onResize={panel.setWidth}
            onReset={panel.resetWidth}
            onClose={() => panel.setOpen(false)}
          />
        )}

        {leaving && (
          <ConfirmDialog
            title="저장되지 않은 내용이 있습니다"
            description={`${leaving.reason} ${leaving.to.kind === 'graph' ? '그래프로' : leaving.to.kind === 'discover' ? '발견으로' : leaving.to.kind === 'connections' ? '찾은 연결로' : '다른 노트로'} 옮기면 이 노트에서 고친 내용이 사라집니다. 필요한 내용은 복사해 두세요.`}
            confirmLabel="버리고 이동"
            cancelLabel="계속 편집"
            onCancel={() => {
              // 근거로 이동하려다 취소했으면 그 근거도 잊는다 (나중에 그 노트를 열 때 강조하지 않게)
              setEvidenceRequest(null)
              setLeaving(null)
            }}
            onConfirm={() => {
              show(leaving.to)
              setLeaving(null)
            }}
          />
        )}
      </div>
    </InsertBridgeContext.Provider>
  )
}
