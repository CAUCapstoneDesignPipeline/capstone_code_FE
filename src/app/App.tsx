import { useQueryClient } from '@tanstack/react-query'
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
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
  isInNoteFindEnabled,
  isLoginTutorialEnabled,
  type OpenRecommendation,
  type RecommendationEvidence,
} from '../api'
import {
  useAllNotes,
  useCapabilities,
  useCreateUntitledNote,
  keys,
  useFeatures,
  useOpenRecommendations,
  useRecommendationAnswers,
  useRecommendationDeck,
} from '../data/queries'
import { AuthContext, useAuth, type AuthContextValue } from '../features/auth/authContext'
import type { LeaveGuard } from '../features/editor/NoteEditor'
import {
  makeFindRequest,
  requestAfterShow,
  requestAfterUsed,
  requestForNote,
  type FindRequest,
} from '../features/note/findRequest'
import { NotePane, type EvidenceRequest } from '../features/note/NotePane'
import { InsertBridge, InsertBridgeContext } from '../features/recommend/insertBridge'
import { RecommendPanel, type PanelFocus } from '../features/recommend/RecommendPanel'
import { ConnectionsHome } from '../features/connections/ConnectionsHome'
import { DiscoverView } from '../features/discover/DiscoverView'
import { useNewDiscoveryToast } from '../features/discover/useNewDiscoveryToast'
import { TopicView } from '../features/topic/TopicView'
import { Sidebar } from '../features/sidebar/Sidebar'
import { StartPaths, StartPathsImport } from '../features/tutorial/StartPaths'
import {
  decideLoginTutorial,
  readNeverAgain,
  TutorialReplayContext,
  writeNeverAgain,
} from '../features/tutorial/tutorialGate'
import type { TutorialCloseReason } from '../features/tutorial/types'
import { CONNECTIONS_OPEN_ALL_TEXT } from '../lib/connectionsHome'
import { cardsForNote, panelCardLimit } from '../lib/openRecommendations'
import { splitRecommendations } from '../lib/recommendations'
import styles from './App.module.css'
import { checkLeave, logoutAfterLeave } from './leaveFlow'
import { GRAPH_OFF_MESSAGE, graphLost } from './graphMode'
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
import { historyIndex, parseRoute, routePath, type Route } from './route'
import { usePanelSide, useViewportWidth } from './usePanelSide'

// 전체 그래프 화면(d3·three)은 열 때 따로 불러온다.
const BridgeView = lazy(() =>
  import('../features/graph/BridgeView').then((m) => ({ default: m.BridgeView })),
)

// 로그인 튜토리얼(login_tutorial, FE #168)은 플래그가 켜진 계정이 열 때만 받는다.
// 받지 못하면 lazy가 실패를 기억하므로, 다음에 열 때 다시 받게 새로 만든다 (retryLoginTutorial)
const lazyLoginTutorial = () =>
  lazy(() =>
    import('../features/tutorial/LoginTutorial').then((m) => ({ default: m.LoginTutorial })),
  )
let LoginTutorial = lazyLoginTutorial()
function retryLoginTutorial() {
  LoginTutorial = lazyLoginTutorial()
}

/** 가운데 화면: 노트 편집기, 전체 그래프, 발견, 주제, 찾은 연결 */
/** viaEvidence: 추천 카드의 근거를 눌러 가는 이동 (패널은 원래 추천을 그대로 보인다, W3-12) */
type Target =
  | { kind: 'note'; noteId: string; viaEvidence?: boolean }
  | { kind: 'graph'; topicId?: string }
  | { kind: 'discover' }
  | { kind: 'topic'; topicId: string }
  /** "찾은 연결" (connections_home이 켜진 계정의 첫 화면, docs #63) */
  | { kind: 'connections' }
  /** 첫 화면 ('/'). 뒤로 가기나 주소로만 온다 */
  | { kind: 'home' }

/** 앱을 연 주소의 화면. 서버 렌더링(시험)에는 주소가 없어 첫 화면이다 */
function readRoute(): Route {
  return typeof window === 'undefined'
    ? { kind: 'home' }
    : parseRoute(window.location.pathname, window.location.search)
}

/** 떠나기 확인을 거치는 곳: 다른 화면이나 로그아웃 (QA Q-03) */
type LeaveTo = Target | { kind: 'logout' }

const LEAVE_TO: Record<LeaveTo['kind'], string> = {
  note: '다른 노트로',
  graph: '그래프로',
  discover: '발견으로',
  topic: '주제 화면으로',
  connections: '찾은 연결로',
  home: '첫 화면으로',
  logout: '로그아웃하면',
}

export function App() {
  // 처음 연 주소의 화면에서 시작한다 (FE #187). 그 뒤로는 화면이 바뀔 때 주소를 맞춘다
  const [initial] = useState(readRoute)
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(
    initial.kind === 'note' ? initial.noteId : null,
  )
  /**
   * 사이드바 검색 결과에서 누른 노트와 검색어 (노트 안에서 찾기, FE #171). 그 노트의 본문이 로드되면 노트 화면이
   * 찾기 창을 그 검색어로 열고 한 번 쓴 뒤 버린다. 플래그가 꺼져 있으면 만들지 않는다
   */
  const [findRequest, setFindRequest] = useState<FindRequest | null>(null)
  const [graphOpen, setGraphOpen] = useState(initial.kind === 'graph')
  /** 가운데에 "발견"(답 대기 추천 모아 보기)을 보이는지 (#107) */
  const [discoverOpen, setDiscoverOpen] = useState(initial.kind === 'discover')
  /** 가운데에 연 주제 화면 (주제색·라벨 설계서 9장). 노트·그래프·발견을 열면 닫힌다 */
  const [openTopicId, setOpenTopicId] = useState<string | null>(
    initial.kind === 'topic' ? initial.topicId : null,
  )
  /** 주제 화면의 "그래프에서 보기"로 전체 그래프를 열 때 처음 고를 주제 */
  const [graphTopicId, setGraphTopicId] = useState<string | null>(
    initial.kind === 'graph' ? (initial.topicId ?? null) : null,
  )
  /**
   * "찾은 연결"을 보는지 (docs #63). 'auto'는 아직 어디로도 옮기지 않은 처음 상태로, connections_home이 켜진 계정이면
   * 찾은 연결을 보인다(꺼진 계정은 지금처럼 빈 편집기). 한 번 다른 화면으로 옮기면 true·false로 정해진다
   */
  const [connectionsChoice, setConnectionsChoice] = useState<'auto' | boolean>(
    initial.kind === 'home' ? 'auto' : initial.kind === 'connections',
  )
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
  /** 로그인 튜토리얼이 덮고 있다. 전역 단축키가 아래 앱에 닿지 않게 한다 */
  const tutorialOpenRef = useRef(false)
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.defaultPrevented || e.repeat || tutorialOpenRef.current) return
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
  const capabilities = useCapabilities()
  /** 다음에 주소가 바뀔 때 history에 새 항목을 넣을지(push), 지금 항목을 바꿀지(replace). 처음 연 주소는 바꾼다 */
  const historyMode = useRef<'push' | 'replace'>('replace')
  /** 지금 history 항목의 순번 */
  const historyIdx = useRef(0)
  /** 앱이 스스로 history를 움직였을 때 다음 popstate를 어떻게 받을지. ignore는 주소 되돌리기, apply는 확인을 마친 이동 */
  const historyPass = useRef<'ignore' | 'apply' | null>(null)
  const toast = useToast()
  const features = useFeatures()
  /** 전체 그래프를 보는 중에 기능 플래그가 꺼졌다: 노트 편집기로 돌려보내고 알린다 (설계서 4.1) */
  // 플래그 변화와 BridgeView의 404가 함께 와도 한 번만 알린다
  const graphOpenRef = useRef(graphOpen)
  useEffect(() => {
    graphOpenRef.current = graphOpen
  }, [graphOpen])
  const queryClient = useQueryClient()
  const leaveGraph = useCallback(() => {
    if (!graphOpenRef.current) return
    graphOpenRef.current = false
    historyMode.current = 'replace'
    setGraphOpen(false)
    toast('info', GRAPH_OFF_MESSAGE)
    // 연결 조회가 먼저 404를 받으면 플래그는 아직 켜진 값일 수 있다. 다시 받아 사이드바 항목도 숨긴다
    void queryClient.invalidateQueries({ queryKey: keys.features })
  }, [toast, queryClient])
  // 주소로 바로 연 그래프는 기능 플래그를 받기 전에 그려진다. 받은 뒤에 판정한다
  const featuresLost = !features.isPending && graphLost(graphOpen, features.data)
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
    if (featuresLost) leaveGraph()
  }, [featuresLost, leaveGraph])

  // 로그인 튜토리얼 (제안서 4.4): 첫 화면은 위에서 고른 그대로 두고 그 위를 덮는다. 닫으면 그때의 첫 화면이 보인다
  const auth = useAuth()
  const { user, loginAction, consumeLoginAction } = auth
  const tutorialEnabled = isLoginTutorialEnabled(features.data)
  /** 연 튜토리얼. login은 로그인 직후 자동으로, replay는 계정 메뉴에서 연 것 */
  const [tutorial, setTutorial] = useState<'login' | 'replay' | null>(null)
  /** 이번 로그인 동안 튜토리얼을 끝냈거나 건너뛰었다 (노트가 없으면 빈 화면 대신 "내 노트로 시작하기") */
  const [tutorialDone, setTutorialDone] = useState(false)
  const [startImportOpen, setStartImportOpen] = useState(false)
  // 로그인 직후 신호를 한 번 쓴다. 기능 플래그를 받기 전이면 신호를 남겨 두고 기다린다.
  // 판정은 렌더 중에 하고(이번 신호를 맡았다고 적어 둔다), 신호를 지우는 것만 effect에서 AuthGate에 알린다
  const [loginHandled, setLoginHandled] = useState(false)
  if (!loginAction && loginHandled) setLoginHandled(false)
  if (loginAction && !loginHandled) {
    const decision = decideLoginTutorial({
      loginAction,
      features: features.data,
      featuresFailed: features.isError,
      neverAgain: readNeverAgain(user.id),
    })
    if (!decision.keepSignal) {
      setLoginHandled(true)
      if (decision.open) setTutorial('login')
    }
  }
  useEffect(() => {
    if (loginAction && loginHandled) consumeLoginAction?.()
  }, [loginAction, loginHandled, consumeLoginAction])
  useEffect(() => {
    tutorialOpenRef.current = tutorial !== null
  }, [tutorial])
  /** 다시 보기를 열 때 초점이 있던 요소. 닫은 뒤 그리로 돌린다 */
  const tutorialOpener = useRef<HTMLElement | null>(null)
  const replayTutorial = useCallback(() => {
    tutorialOpener.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    setTutorial('replay')
  }, [])
  // 닫히면(층이 걷히고 아래 앱의 inert가 풀린 뒤) 연 자리로 초점을 돌린다. 그 요소가 사라졌으면(메뉴 항목) 계정 버튼으로
  useEffect(() => {
    const opener = tutorialOpener.current
    if (tutorial !== null || !opener) return
    tutorialOpener.current = null
    const account = document.querySelector<HTMLElement>('button[aria-label^="계정"]')
    ;(opener.isConnected && opener !== document.body ? opener : account)?.focus()
  }, [tutorial])
  // 튜토리얼 파일을 못 받았다: 층을 걷고, 다음에 열 때 다시 받는다 (알맞은 기존 문구가 없어 알리지 않는다)
  const dropTutorial = useCallback(() => {
    retryLoginTutorial()
    setTutorial(null)
  }, [])
  function closeTutorial(reason: TutorialCloseReason) {
    if (reason === 'never') writeNeverAgain(user.id)
    setTutorial(null)
    setTutorialDone(true)
  }
  // 노트가 하나도 없는지는 튜토리얼을 닫은 뒤에만 묻는다 (꺼진 계정은 요청이 지금과 같다)
  const allNotes = useAllNotes(tutorialEnabled && tutorialDone)
  const showStartPaths = tutorialEnabled && tutorialDone && allNotes.data?.length === 0
  // 추천 카드를 노트에 끌어다 놓기: 패널과 열린 편집기를 잇는다 (Issue #43)
  const [insertBridge] = useState(() => new InsertBridge())
  const leaveGuard = useRef<LeaveGuard | null>(null)
  const registerLeaveGuard = useCallback((guard: LeaveGuard | null) => {
    leaveGuard.current = guard
  }, [])
  /** 떠나기 확인의 순번. 남은 입력의 저장을 기다리는 사이 다른 곳을 고르면 앞의 확인은 버린다 */
  const leaveSeq = useRef(0)
  function startLeaveCheck() {
    const seq = ++leaveSeq.current
    return () => seq === leaveSeq.current
  }
  const findSeq = useRef(0)
  const markFindRequestUsed = useCallback(
    (seq: number) => setFindRequest((prev) => requestAfterUsed(prev, seq)),
    [],
  )
  const clearSelection = useCallback(() => {
    // 없어진 노트의 주소는 history에 남기지 않는다
    historyMode.current = 'replace'
    setSelectedNoteId(null)
    setFindRequest(null)
  }, [])
  /** 저장 안 된 내용이 있어 확인을 기다리는 이동 */
  const [leaving, setLeaving] = useState<{
    to: LeaveTo
    reason: string
    /** 뒤로·앞으로 가기로 온 이동이면 그 칸 수. 확인하면 history를 그만큼 다시 움직인다 */
    delta?: number
  } | null>(null)
  /** 추천 카드에서 누른 근거 (W3-12). 그 노트가 열리면 편집기가 문장을 강조한다. seq는 같은 근거를 다시 눌렀을 때 구분한다 */
  const [evidenceRequest, setEvidenceRequest] = useState<EvidenceRequest | null>(null)
  /** 오른쪽 패널이 추천을 보이는 노트. 보통은 연 노트지만, 근거로 이동하면 바꾸지 않는다 (카드가 패널에 그대로 남는다) */
  const [panelNoteId, setPanelNoteId] = useState<string | null>(
    initial.kind === 'note' ? initial.noteId : null,
  )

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
    historyMode.current = 'push'
    // 검색 결과로 연 노트가 아닌 곳으로 가면 아직 쓰지 못한 찾기 요청은 잊는다
    setFindRequest((prev) => requestAfterShow(prev, target))
    // 좁은 창에서 겹쳐 띄운 사이드바로 다른 화면을 골랐으면 닫아 가운데를 보인다
    if (sidebar.placement === 'overlay') sidebar.setOpen(false, { moveFocus: false })
    setOpenTopicId(target.kind === 'topic' ? target.topicId : null)
    setConnectionsChoice(target.kind === 'connections')
    if (target.kind === 'graph') {
      setGraphTopicId(target.topicId ?? null)
      setGraphOpen(true)
      setDiscoverOpen(false)
    } else if (target.kind === 'discover') {
      setDiscoverOpen(true)
      setGraphOpen(false)
    } else if (target.kind === 'topic' || target.kind === 'connections') {
      setGraphOpen(false)
      setDiscoverOpen(false)
    } else if (target.kind === 'home') {
      setSelectedNoteId(null)
      setPanelNoteId(null)
      setConnectionsChoice('auto')
      setGraphOpen(false)
      setDiscoverOpen(false)
    } else {
      setSelectedNoteId(target.noteId)
      if (!target.viaEvidence) setPanelNoteId(target.noteId)
      setGraphOpen(false)
      setDiscoverOpen(false)
    }
  }

  const targetKey = (target: Target) =>
    target.kind === 'graph'
      ? 'graph'
      : target.kind === 'discover'
        ? 'discover'
        : target.kind === 'topic'
          ? `topic:${target.topicId}`
          : target.kind === 'connections'
            ? 'connections'
            : target.kind === 'home'
              ? null
              : target.noteId

  /** 다른 노트나 그래프로 간다. 열린 노트에 저장 안 된 내용이 있으면 먼저 묻는다. */
  function go(target: Target) {
    const here = graphOpen
      ? 'graph'
      : connectionsOpen
        ? 'connections'
        : discoverOpen
          ? 'discover'
          : openTopicId
            ? `topic:${openTopicId}`
            : selectedNoteId
    if (targetKey(target) === here) return
    // 남은 입력이 있으면 저장을 기다린 뒤 옮기고, 저장하지 못하면 묻는다 (QA Q-01)
    checkLeave(leaveGuard.current, startLeaveCheck(), (reason) => {
      if (reason) setLeaving({ to: target, reason })
      else show(target)
    })
  }

  /** 확인을 마친 이동. 뒤로·앞으로 가기로 온 이동이면 history를 그만큼 다시 움직여 순서를 그대로 둔다 */
  function leaveTo(to: Target, delta?: number) {
    if (delta && historyPass.current === null) {
      historyPass.current = 'apply'
      window.history.go(delta)
    } else show(to)
  }

  /** 계정 메뉴의 로그아웃: 떠나기 확인을 거친다 (QA Q-03) */
  const logoutRef = useRef<() => Promise<void>>(async () => {})
  useEffect(() => {
    logoutRef.current = () =>
      logoutAfterLeave(leaveGuard.current, startLeaveCheck(), auth.logout, (reason) =>
        setLeaving({ to: { kind: 'logout' }, reason }),
      )
  })
  const guardedAuth = useMemo<AuthContextValue>(
    () => ({ ...auth, logout: () => logoutRef.current() }),
    [auth],
  )

  // 주소 (FE #187): 지금 화면의 주소를 history에 넣고, 뒤로·앞으로 가기에는 주소의 화면을 보인다
  const route: Route = graphOpen
    ? { kind: 'graph', topicId: graphTopicId ?? undefined }
    : connectionsChoice === true
      ? { kind: 'connections' }
      : discoverOpen
        ? { kind: 'discover' }
        : openTopicId
          ? { kind: 'topic', topicId: openTopicId }
          : selectedNoteId
            ? { kind: 'note', noteId: selectedNoteId }
            : { kind: 'home' }
  const path = routePath(route)
  useEffect(() => {
    const mode = historyMode.current
    historyMode.current = 'push'
    const stored = historyIndex(window.history.state)
    if (window.location.pathname + window.location.search === path) {
      // 뒤로·앞으로 가기로 왔거나 처음 연 주소다. 순번만 맞춘다
      if (stored === null) window.history.replaceState({ idx: historyIdx.current }, '', path)
      else historyIdx.current = stored
    } else if (mode === 'replace') {
      historyIdx.current = stored ?? historyIdx.current
      window.history.replaceState({ idx: historyIdx.current }, '', path)
    } else {
      historyIdx.current = (stored ?? historyIdx.current) + 1
      window.history.pushState({ idx: historyIdx.current }, '', path)
    }
  }, [path])
  function onPopState(e: PopStateEvent) {
    const pass = historyPass.current
    historyPass.current = null
    if (pass === 'ignore') return
    const target = parseRoute(window.location.pathname, window.location.search)
    if (routePath(target) === path) return
    if (pass === 'apply') {
      leaveSeq.current++
      setLeaving(null)
      show(target)
      return
    }
    let delta: number | undefined
    let sync = true
    /** 주소를 지금 화면으로 되돌린다 (묻거나, 남은 입력의 저장을 기다리는 동안) */
    const restore = () => {
      const idx = historyIndex(e.state)
      if (idx !== null && idx !== historyIdx.current) {
        delta = idx - historyIdx.current
        historyPass.current = 'ignore'
        window.history.go(-delta)
      } else {
        window.history.pushState({ idx: historyIdx.current }, '', path)
      }
    }
    const waiting = checkLeave(leaveGuard.current, startLeaveCheck(), (reason) => {
      if (sync && !reason) {
        setLeaving(null)
        show(target)
        return
      }
      // 저장 안 된 내용이 있다: 주소를 지금 화면으로 되돌리고 묻는다
      if (sync) restore()
      if (reason) setLeaving({ to: target, reason, delta })
      else leaveTo(target, delta)
    })
    sync = false
    if (waiting) restore()
  }
  const onPopStateRef = useRef(onPopState)
  useEffect(() => {
    onPopStateRef.current = onPopState
  })
  useEffect(() => {
    const listener = (e: PopStateEvent) => onPopStateRef.current(e)
    window.addEventListener('popstate', listener)
    return () => window.removeEventListener('popstate', listener)
  }, [])

  const selectNote = (noteId: string) => go({ kind: 'note', noteId })
  /**
   * 사이드바 검색 결과를 눌렀을 때 (노트 안에서 찾기가 켜진 계정만): 노트를 열고 찾기 요청을 남긴다.
   * 이미 열려 있는 노트여도 요청은 남아 그 노트의 찾기가 다시 열린다
   */
  function openFound(noteId: string, query: string) {
    const request = makeFindRequest(noteId, query, ++findSeq.current)
    if (request) setFindRequest(request)
    go({ kind: 'note', noteId })
  }
  /** 답 대기 추천 모아 보기: 찾은 연결이 켜진 계정은 찾은 연결, 아니면 지금처럼 "발견" */
  const openDiscover = () => go(connectionsHome ? { kind: 'connections' } : { kind: 'discover' })
  // 다른 노트와 이어지는 새 연결이 생기면 아래 가운데 알림의 "보기"로 위 화면을 연다 (Figma 35 시안 NA-02).
  // 그 화면이나 튜토리얼을 보는 중이면 알리지 않고, 열린 노트의 연결은 오른쪽 패널에 바로 보이므로 세지 않는다
  useNewDiscoveryToast({
    userId: user.id,
    enabled: capabilities?.discoveriesEnabled === true,
    quiet: connectionsOpen || discoverOpen || tutorial !== null,
    noteId: graphOpen || connectionsOpen || discoverOpen || openTopicId ? null : selectedNoteId,
    onOpen: openDiscover,
  })

  /** 근거로 이동 (W3-12): 노트를 열고(저장 안 된 내용이 있으면 먼저 묻는다) 근거 문장을 강조한다 */
  function openEvidence(evidence: RecommendationEvidence) {
    setEvidenceRequest((prev) => ({ evidence, seq: (prev?.seq ?? 0) + 1 }))
    go({ kind: 'note', noteId: evidence.noteId, viaEvidence: true })
  }

  /**
   * 본문의 전에 배운 내용 창의 "노트 열기": 예전 노트를 열고 그 문장을 강조한다 (Reminder.source는 근거와 같은 모양이다).
   * 추천 카드에서 근거로 가는 것과 달리 패널도 그 노트를 따라간다 (지켜 둘 추천이 없다)
   */
  function openReminderSource(evidence: RecommendationEvidence) {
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
        // 튜토리얼이 덮은 동안 아래 앱에 초점이 가지 않게 한다
        inert={tutorial !== null || undefined}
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
          {/* 계정 메뉴의 "튜토리얼 다시 보기"는 플래그가 켜진 계정에만 있다 */}
          <TutorialReplayContext.Provider value={tutorialEnabled ? replayTutorial : null}>
            {/* 계정 메뉴의 로그아웃이 떠나기 확인을 거치게 한다 (QA Q-03) */}
            <AuthContext.Provider value={guardedAuth}>
              <Sidebar
                selectedNoteId={selectedNoteId}
                graphOpen={graphOpen}
                onOpenGraph={() => go({ kind: 'graph' })}
                discoverOpen={discoverOpen}
                onOpenDiscover={() => go({ kind: 'discover' })}
                connectionsOpen={connectionsOpen}
                onOpenConnections={() => go({ kind: 'connections' })}
                openTopicId={openTopicId}
                onOpenTopic={(topicId) => go({ kind: 'topic', topicId })}
                onSelectNote={selectNote}
                onOpenFound={isInNoteFindEnabled(features.data) ? openFound : undefined}
                addingTopic={addingTopic}
                onAddingTopicChange={setAddingTopic}
                onCreateNote={createNoteIn}
                creatingNote={createNote.isPending}
                onCollapse={() => sidebar.setOpen(false)}
                collapseRef={collapseSidebarRef}
              />
            </AuthContext.Provider>
          </TutorialReplayContext.Provider>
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
                <BridgeView
                  initialTopicId={graphTopicId ?? undefined}
                  onOpenEvidence={openEvidence}
                  onOpenNote={selectNote}
                  onUnavailable={leaveGraph}
                />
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
              onOpenGraph={(topicId) => go({ kind: 'graph', topicId })}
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
              findRequest={requestForNote(findRequest, selectedNoteId)}
              onFindRequestUsed={markFindRequestUsed}
              registerLeaveGuard={registerLeaveGuard}
              onCreateNote={() => createNoteIn(null)}
              onCreateTopic={() => setAddingTopic(true)}
              onNoteGone={clearSelection}
              onOpenNote={selectNote}
              onOpenReminderSource={openReminderSource}
              emptyContent={
                showStartPaths ? (
                  <StartPaths
                    onImport={() => setStartImportOpen(true)}
                    onCreateNote={() => createNoteIn(null)}
                    creatingNote={createNote.isPending}
                  />
                ) : undefined
              }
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
            description={
              leaving.to.kind === 'logout'
                ? `${leaving.reason} ${LEAVE_TO.logout} 이 노트에서 고친 내용이 사라집니다. 필요한 내용은 복사해 두세요.`
                : `${leaving.reason} ${LEAVE_TO[leaving.to.kind]} 옮기면 이 노트에서 고친 내용이 사라집니다. 필요한 내용은 복사해 두세요.`
            }
            confirmLabel={leaving.to.kind === 'logout' ? '버리고 로그아웃' : '버리고 이동'}
            cancelLabel="계속 편집"
            onCancel={() => {
              // 근거로 이동하려다 취소했으면 그 근거도 잊는다 (나중에 그 노트를 열 때 강조하지 않게)
              setEvidenceRequest(null)
              setFindRequest(null)
              setLeaving(null)
            }}
            onConfirm={() => {
              if (leaving.to.kind === 'logout') void auth.logout()
              else leaveTo(leaving.to, leaving.delta)
              setLeaving(null)
            }}
          />
        )}
      </div>
      {tutorialEnabled && (
        <StartPathsImport
          open={startImportOpen}
          onOpenChange={setStartImportOpen}
          onOpenNote={selectNote}
        />
      )}
      {tutorial && (
        <div className={styles.tutorialLayer}>
          {/* 튜토리얼 파일을 못 받으면 열지 않은 것으로 하고 아래 앱을 그대로 쓰게 한다 */}
          <ErrorBoundary fallback={<RunOnMount action={dropTutorial} />}>
            <Suspense fallback={null}>
              <LoginTutorial opened={tutorial} onClose={closeTutorial} />
            </Suspense>
          </ErrorBoundary>
        </div>
      )}
    </InsertBridgeContext.Provider>
  )
}

/** 그려지면 한 번 action을 부른다 (튜토리얼 파일을 못 받았을 때 층을 걷는다) */
function RunOnMount({ action }: { action: () => void }) {
  useEffect(() => {
    action()
  }, [action])
  return null
}
