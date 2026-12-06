import { QueryClientProvider } from '@tanstack/react-query'
import {
  lazy,
  Suspense,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type CSSProperties,
} from 'react'
import type { RecommendationEvidence } from '../../api'
import { ToastProvider } from '../../components/Toast'
import { useBridgeGraph, useTopics } from '../../data/queries'
import { PANEL_WIDTHS } from '../../app/panelLayout'
import { assignTopicSlots, topicColorKeys } from '../../lib/topicColors'
import { inheritFromRoot, rootTopics } from '../../lib/topicTree'
import { AuthContext, type AuthContextValue } from '../auth/authContext'
import { NotePane, type EvidenceRequest } from '../note/NotePane'
import { InsertBridge, InsertBridgeContext } from '../recommend/insertBridge'
import { RecommendPanel } from '../recommend/RecommendPanel'
import { Sidebar } from '../sidebar/Sidebar'
import styles from './ExampleWorkspace.module.css'
import {
  createTutorialState,
  TUTORIAL_ID_PREFIX,
  TUTORIAL_START_NOTE_ID,
  tutorialCardOfEvidence,
  tutorialNoteForTarget,
  type TutorialState,
} from './tutorialData'
import { createTutorialQueryClient } from './tutorialQueryClient'
import { createTutorialTransport, type TutorialTransport } from './tutorialTransport'
import type { ExampleWorkspaceProps, TutorialEvent, TutorialTarget } from './types'

// 전체 그래프 v2의 표현 조각. 메인 화면처럼 열 때 따로 불러온다
const BridgeScreen = lazy(() =>
  import('../graph/BridgeView').then((m) => ({ default: m.BridgeScreen })),
)

const noop = () => {}

/** 바깥에 로그인 정보가 없을 때(시험) 쓰는 계정 */
const FALLBACK_USER = {
  id: `${TUTORIAL_ID_PREFIX}000000000001`,
  email: null,
  displayName: '예시 작업 공간',
  providers: [],
}

/**
 * 로그인 튜토리얼의 예시 작업 공간. 실제 사이드바·노트 편집기·추천 패널·전체 그래프를 고정 데이터로 띄운다.
 * 조회는 전용 QueryClient가 메모리에서 풀고, 쓰기는 client.ts의 가로채기로 메모리에서 답해 서버로 나가지 않는다.
 * 사용자가 한 동작은 onEvent로 알린다. 닫으면 상태를 모두 버린다
 */
export function ExampleWorkspace({ onEvent, activeTarget }: ExampleWorkspaceProps) {
  const [session] = useState(() => {
    const state = createTutorialState()
    const emit = createEmitter()
    return {
      state,
      emit,
      queryClient: createTutorialQueryClient(state),
      transport: createTutorialTransport(state, emit.emit),
      bridge: new InsertBridge(),
    }
  })
  useLayoutEffect(() => session.emit.listen(onEvent), [session, onEvent])
  // 계정 메뉴는 지금 계정을 보이되, 로그아웃·탈퇴는 이 안에서 아무 일도 하지 않는다
  const outer = useContext(AuthContext)
  const auth = useMemo<AuthContextValue>(
    () => ({ user: outer?.user ?? FALLBACK_USER, logout: async () => {}, accountDeleted: noop }),
    [outer?.user],
  )
  return (
    <QueryClientProvider client={session.queryClient}>
      {/* 가로채기를 맨 먼저 등록한다 (같은 차례의 다른 조각보다 먼저 효과가 돈다) */}
      <RegisterTransport transport={session.transport} />
      <AuthContext.Provider value={auth}>
        {/* 알림은 대화 상자 안(작업 공간 안)에 그린다. 아래쪽의 단계 안내와 겹치지 않게 위쪽에 띄운다 */}
        <div className={styles.toastScope}>
          <ToastProvider>
            <InsertBridgeContext.Provider value={session.bridge}>
              <Workspace state={session.state} emit={session.emit} activeTarget={activeTarget} />
            </InsertBridgeContext.Provider>
          </ToastProvider>
        </div>
      </AuthContext.Provider>
    </QueryClientProvider>
  )
}

type Emitter = ReturnType<typeof createEmitter>

/** 가장 최근의 onEvent로 알린다 (효과가 바꿔 둔다) */
function createEmitter() {
  let listener: ((event: TutorialEvent) => void) | null = null
  return {
    emit: (event: TutorialEvent) => listener?.(event),
    listen(next: (event: TutorialEvent) => void) {
      listener = next
      return () => {
        if (listener === next) listener = null
      }
    },
  }
}

/** 그려져 있는 동안 튜토리얼 요청을 가로챈다. 사라지면 푼다 */
function RegisterTransport({ transport }: { transport: TutorialTransport }) {
  useLayoutEffect(() => transport.register(), [transport])
  return null
}

function Workspace({
  state,
  emit,
  activeTarget,
}: {
  state: TutorialState
  emit: Emitter
  activeTarget: TutorialTarget | null
}) {
  const [selectedNoteId, setSelectedNoteId] = useState(TUTORIAL_START_NOTE_ID)
  /** 패널이 추천을 보이는 노트. 근거로 이동하면 바꾸지 않는다 (메인 화면과 같다) */
  const [panelNoteId, setPanelNoteId] = useState(TUTORIAL_START_NOTE_ID)
  const [graphOpen, setGraphOpen] = useState(false)
  const [evidenceRequest, setEvidenceRequest] = useState<EvidenceRequest | null>(null)
  const [addingTopic, setAddingTopic] = useState(false)

  function showNote(noteId: string, viaEvidence = false) {
    setGraphOpen(false)
    setSelectedNoteId(noteId)
    if (!viaEvidence) setPanelNoteId(noteId)
  }

  // 단계가 바뀌면 그 단계의 동작을 할 수 있게 패널(필요하면 편집기도)이 볼 노트를 맞춘다 (렌더 중 조정)
  const [appliedTarget, setAppliedTarget] = useState(activeTarget)
  if (activeTarget !== appliedTarget) {
    setAppliedTarget(activeTarget)
    const noteId = tutorialNoteForTarget(state, activeTarget, graphOpen ? null : selectedNoteId)
    if (noteId) showNote(noteId)
  }

  /** 추천 카드의 근거: 그 노트를 열고 문장을 강조한다. 패널은 원래 노트의 추천을 그대로 보인다 */
  function openEvidence(evidence: RecommendationEvidence) {
    setEvidenceRequest((prev) => ({ evidence, seq: (prev?.seq ?? 0) + 1 }))
    showNote(evidence.noteId, true)
    const card = tutorialCardOfEvidence(evidence)
    if (card) emit.emit({ kind: 'evidence-opened', card, noteId: evidence.noteId })
  }

  /** 그래프의 근거: 패널도 그 노트를 따라간다 */
  function openGraphEvidence(evidence: RecommendationEvidence) {
    setEvidenceRequest((prev) => ({ evidence, seq: (prev?.seq ?? 0) + 1 }))
    showNote(evidence.noteId)
  }

  function openGraph() {
    setGraphOpen(true)
    emit.emit({ kind: 'graph-opened' })
  }

  return (
    <div
      className={[styles.workspace, graphOpen && styles.graphOpen].filter(Boolean).join(' ')}
      style={
        {
          '--layout-sidebar-width': `${PANEL_WIDTHS.sidebar.initial}px`,
          '--layout-panel-width': `${PANEL_WIDTHS.panel.initial}px`,
        } as CSSProperties
      }
    >
      <aside className={styles.sidebar}>
        <Sidebar
          selectedNoteId={selectedNoteId}
          onSelectNote={(noteId) => showNote(noteId)}
          graphMode={graphOpen ? 'v1' : null}
          onOpenGraph={openGraph}
          onOpenGraphV2={openGraph}
          discoverOpen={false}
          onOpenDiscover={noop}
          addingTopic={addingTopic}
          onAddingTopicChange={setAddingTopic}
          onCreateNote={noop}
          creatingNote={false}
          onCollapse={noop}
        />
        <KeepTopicSlots />
      </aside>
      <main className={styles.main}>
        {graphOpen ? (
          <Suspense fallback={<p className={styles.notice}>불러오는 중…</p>}>
            <TutorialGraph onOpenEvidence={openGraphEvidence} onOpenNote={showNote} />
          </Suspense>
        ) : (
          <NotePane
            noteId={selectedNoteId}
            evidenceRequest={
              evidenceRequest?.evidence.noteId === selectedNoteId ? evidenceRequest : null
            }
            onCreateNote={noop}
            onCreateTopic={() => setAddingTopic(true)}
            onNoteGone={noop}
            onOpenNote={showNote}
            onOpenReminderSource={openGraphEvidence}
          />
        )}
      </main>
      <div className={styles.panel} hidden={graphOpen}>
        <RecommendPanel
          noteId={graphOpen ? null : panelNoteId}
          hidden={graphOpen}
          onOpenEvidence={openEvidence}
          onCollapse={noop}
        />
      </div>
    </div>
  )
}

/** 사이드바의 주제 색(useTopicColorKeys)이 이 브라우저에 기억해 두는 칸. 그 파일의 STORAGE_KEY와 같다 */
const TOPIC_SLOTS_KEY = 'capstone.graph.topicSlots'

function readSlots(): string | null {
  try {
    return localStorage.getItem(TOPIC_SLOTS_KEY)
  } catch {
    return null
  }
}

function writeSlots(value: string | null) {
  try {
    if (value === null) localStorage.removeItem(TOPIC_SLOTS_KEY)
    else if (localStorage.getItem(TOPIC_SLOTS_KEY) !== value)
      localStorage.setItem(TOPIC_SLOTS_KEY, value)
  } catch {
    // 저장소를 쓸 수 없으면 덮어쓰인 것도 없다
  }
}

/**
 * 사이드바가 예시 주제의 색 칸을 저장소에 적어도 실제 사용자의 값으로 되돌린다.
 * 사이드바 뒤에 두어 같은 차례에서 사이드바의 효과 다음에 돌고, 주제가 바뀔 때(사이드바가 다시 적을 때)마다 다시 그려진다
 */
function KeepTopicSlots() {
  const [saved] = useState(readSlots)
  useTopics()
  useEffect(() => writeSlots(saved))
  useEffect(() => () => writeSlots(saved), [saved])
  return null
}

/** 전체 그래프: 주제 넷과 이 안에서 답한 카드의 연결. 본 시각·주제 색 칸은 저장소에 남기지 않는다 */
function TutorialGraph({
  onOpenEvidence,
  onOpenNote,
}: {
  onOpenEvidence: (evidence: RecommendationEvidence) => void
  onOpenNote: (noteId: string) => void
}) {
  const bridges = useBridgeGraph(true)
  const topics = useTopics().data?.topics
  const colorKeys = useMemo(() => {
    if (!topics) return null
    const roots = rootTopics(topics)
    return inheritFromRoot(topics, topicColorKeys(roots, assignTopicSlots(roots, {})))
  }, [topics])
  return (
    <BridgeScreen
      state={
        bridges.data && colorKeys
          ? { kind: 'ready', graph: bridges.data, colorKeys }
          : { kind: 'loading' }
      }
      seenAt={null}
      onOpenEvidence={onOpenEvidence}
      onOpenNote={onOpenNote}
      seed={TUTORIAL_ID_PREFIX}
    />
  )
}
