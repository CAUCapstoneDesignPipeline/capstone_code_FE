import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import {
  isApiError,
  isRecommendationAnswered,
  isRecommendationStale,
  type OpenRecommendation,
  type RecommendationEvidence,
} from '../../api'
import type { Bridge, BridgeGraph } from '../../api/bridges'
import { CandidateCountBadge, CountBadge } from '../../components/Badge'
import { Button } from '../../components/Button'
import { EvidenceQuote } from '../../components/EvidenceQuote'
import { Icon } from '../../components/Icon'
import { TopicLabel, TopicPill } from '../../components/TopicLabel'
import { useToast } from '../../components/toastContext'
import {
  useBridgeGraph,
  useCapabilities,
  useFeatures,
  useOpenRecommendations,
  useRecommendationAnswers,
  useTopics,
} from '../../data/queries'
import { josaWa } from '../../lib/korean'
import { waitingForSelection } from '../../lib/openRecommendations'
import {
  ALREADY_ANSWERED_TOAST,
  ANSWER_FAILED_TOAST,
  ANSWER_TOAST,
  CONFUSED_RECORDED_TOAST,
  linkOf,
  recommendationKind,
  STALE_ANSWER_TOAST,
  type RecommendationAnswer,
} from '../../lib/recommendations'
import type { TopicColorKey } from '../../lib/topicColors'
import { useAuth } from '../auth/authContext'
import { BridgeCanvas, type BridgeCanvasHandle } from './BridgeCanvas'
import { BRIDGE_COMPACT_WIDTH } from './bridgeGeometry'
import { BridgeZoomBar } from './BridgeZoomBar'
import {
  bridgeOverview,
  BRIDGE_ANALOGY_IDEA_TEXT,
  BRIDGE_ANALOGY_TEXT,
  buildBridgeModel,
  conclusionOf,
  confusedOnlyModel,
  crossBridgeCount,
  graphErrorMessage,
  linkMatches,
  linkSummaryText,
  pendingView,
  readBridgeSeenAt,
  selectedBridges,
  writeBridgeSeenAt,
  type BridgeLink,
  type BridgeModel,
  type BridgeSelection,
} from './bridges'
import { nextExpansion, type Expansion, type ExpansionAction } from './bridgeExpansion'
import styles from './BridgeView.module.css'
import { PendingCards } from './PendingCards'
import { LinkWarnings, LinkWebNotice } from '../recommend/LinkCardNotice'
import { LINK_SOURCE_LABEL } from '../recommend/linkCardText'
import { useTopicColorKeys } from '../../lib/useTopicColorKeys'
import { createScaleStore } from './zoomScale'

export interface BridgeViewProps {
  /** 패널의 근거 문장을 눌렀다. App의 openEvidence에 잇는다 (노트를 열고 문장을 강조) */
  onOpenEvidence: (evidence: RecommendationEvidence) => void
  /** 보는 중에 기능 플래그가 꺼졌다 (`GET /graph/bridges`가 404 NOT_FOUND). App이 v1 그래프로 돌려보내고 토스트로 알린다 */
  onUnavailable: () => void
  /** 펼친 주제의 노트 노드를 눌렀다. App의 selectNote에 잇는다 */
  onOpenNote?: (noteId: string) => void
  /** 처음 고를 주제 (주제 화면의 "그래프에서 보기"). 최상위 주제 id */
  initialTopicId?: string
}

/** 펼친 주제가 있을 때 도구 막대에 놓는 단추 */
export const BRIDGE_COLLAPSE_ALL_TEXT = '모두 접기'
/** 확인 전 점선을 모두 보이는 단추 (주제색·라벨 설계서 11장). 기본은 꺼짐 */
export const BRIDGE_SHOW_PENDING_TEXT = '확인할 연결 보기'

/** 답한 추천도 확인할 연결도 없을 때 (설계서 4.4). 노트에 넣기만이 아니라 답하면 선이 생긴다 (#108) */
export const BRIDGE_EMPTY_TEXT = '아직 이어진 연결이 없습니다. 추천에 답하면 여기에 선이 생깁니다.'
/** 답한 연결은 없지만 확인할 연결(점선)이 있을 때 */
export const BRIDGE_PENDING_HINT = '점선을 눌러 연결을 확인해 보세요.'
/** AI 기능이 꺼졌을 때 */
export const BRIDGE_OFF_TEXT =
  '그래프는 아직 사용할 수 없습니다. AI 분석이 켜지면 같은 키워드를 공유하는 페이지가 선으로 이어집니다.'
/** "이해 안 됨" 표시. 색과 점선만으로 구분하지 않는다 (설계서 4.5) */
export const BRIDGE_CONFUSED_TEXT = '이해 안 됨'
/** "알고 있던 내용" 연결의 표시 (가는 실선) */
export const BRIDGE_KNOWN_TEXT = '알고 있던 내용'
/** 근거 문장을 잃은 연결의 표시 (design.md evidence-lost 배지) */
export const BRIDGE_LOST_TEXT = '근거 소실'

/** 답한 종류의 글. 목록 항목과 펼친 연결의 끝 줄에 쓴다 */
const STATUS_TEXT: Record<Bridge['status'], string> = {
  understood: '이해함',
  confused: BRIDGE_CONFUSED_TEXT,
  known: BRIDGE_KNOWN_TEXT,
}

const TITLE = '전체 그래프'

/** 전체 그래프 v2 화면 (설계서 4장): 상단 요약, 캔버스, 오른쪽 패널, 빈 상태. App이 lazy로 불러온다 */
export function BridgeView({
  onOpenEvidence,
  onUnavailable,
  onOpenNote,
  initialTopicId,
}: BridgeViewProps) {
  const { user } = useAuth()
  const capabilities = useCapabilities()
  const graphOn = capabilities?.graphEnabled === true
  // 받지 못했으면 2D 배경 (꺼진 것으로 본다)
  const features = useFeatures().data
  const starfield = features?.graphV2StarfieldEnabled === true
  const sand = features?.graphV2SandEnabled === true
  const bridges = useBridgeGraph(graphOn)
  const topics = useTopics()
  const loadedKeys = useTopicColorKeys(topics.data?.topics)
  // 주제를 못 불러오면 모두 기타 색으로 그린다 (v1과 같다)
  const colorKeys = useMemo(
    () => loadedKeys ?? (topics.isError ? new Map<string, TopicColorKey>() : null),
    [loadedKeys, topics.isError],
  )
  const unavailable = isApiError(bridges.error, 'NOT_FOUND')
  useEffect(() => {
    if (unavailable) onUnavailable()
  }, [unavailable, onUnavailable])

  // 들어온 순간의 "지난번 본 시각"을 캔버스에 주고, 화면을 본 뒤에 새 시각을 기억한다
  const [seenAt] = useState(() => readBridgeSeenAt(user.id))
  const ready = graphOn && bridges.data !== undefined && colorKeys !== null
  useEffect(() => {
    if (ready) writeBridgeSeenAt(user.id, new Date().toISOString())
  }, [ready, user.id])

  // 확인 전 연결의 카드 (패널에서 그 자리에서 답한다, #108)
  const open = useOpenRecommendations(graphOn && capabilities?.discoveriesEnabled !== false)
  const { answers, answer } = useRecommendationAnswers()
  const toast = useToast()
  const onAnswer = (id: string, action: RecommendationAnswer) => {
    answer(id, action).then(
      () => toast('info', action === 'confused' ? CONFUSED_RECORDED_TOAST : ANSWER_TOAST[action]!),
      (e: unknown) => {
        // 답은 이미 되돌려졌다. 근거가 사라졌거나 이미 답한 추천은 목록을 다시 받으면 빠진다
        if (isRecommendationStale(e)) toast('info', STALE_ANSWER_TOAST)
        else if (isRecommendationAnswered(e)) toast('info', ALREADY_ANSWERED_TOAST)
        else toast('error', ANSWER_FAILED_TOAST)
      },
    )
  }

  const state: BridgeScreenState =
    capabilities?.graphEnabled === false
      ? { kind: 'off' }
      : bridges.isError && !unavailable
        ? { kind: 'error', error: bridges.error, onRetry: () => void bridges.refetch() }
        : ready
          ? { kind: 'ready', graph: bridges.data, colorKeys }
          : { kind: 'loading' }
  return (
    <BridgeScreen
      state={state}
      seenAt={seenAt}
      onOpenEvidence={onOpenEvidence}
      onOpenNote={onOpenNote}
      initialSelection={initialTopicId ? { kind: 'topic', id: initialTopicId } : null}
      open={open.data?.recommendations}
      answers={answers}
      onAnswer={onAnswer}
      starfield={starfield}
      sand={sand}
      seed={user.id}
    />
  )
}

export type BridgeScreenState =
  | { kind: 'loading' }
  | { kind: 'off' }
  | { kind: 'error'; error: Error; onRetry: () => void }
  | { kind: 'ready'; graph: BridgeGraph; colorKeys: ReadonlyMap<string, TopicColorKey> }

interface BridgeScreenProps {
  state: BridgeScreenState
  seenAt: string | null
  onOpenEvidence: (evidence: RecommendationEvidence) => void
  /** 노트 노드를 눌렀다 (노트를 연다) */
  onOpenNote?: (noteId: string) => void
  /** 처음에 펼쳐 둘 주제 (테스트·데모용) */
  initialExpanded?: readonly string[]
  /** 답할 수 있는 추천 (GET /recommendations). 패널 위쪽의 확인할 연결 카드를 여기서 고른다. 없으면 카드를 보이지 않는다 */
  open?: readonly OpenRecommendation[]
  /** 이 화면과 다른 화면에서 남긴 답 (useRecommendationAnswers). 답한 카드는 바로 뺀다 */
  answers?: Readonly<Record<string, RecommendationAnswer>>
  /** 패널의 카드에 답한다 */
  onAnswer?: (id: string, action: RecommendationAnswer) => void
  /** 처음 선택 (테스트·되돌아오기용). 없으면 아무것도 고르지 않는다 */
  initialSelection?: BridgeSelection
  /** "이해 안 됨만 보기"의 처음 값 */
  initialConfusedOnly?: boolean
  /** "확인할 연결 보기"의 처음 값 */
  initialShowPending?: boolean
  /** 다크 모드의 배경을 3D 별 무리로 그린다 (기능 플래그 graph_v2_starfield) */
  starfield?: boolean
  /** 라이트 모드의 배경을 모래알로 그린다 (기능 플래그 graph_v2_sand) */
  sand?: boolean
  /** 별·알갱이 배치의 씨앗 (사용자 id) */
  seed?: string
}

/** 상태별 화면. 데이터를 받는 일은 BridgeView가 한다 */
export function BridgeScreen(props: BridgeScreenProps) {
  const { state } = props
  if (state.kind === 'ready') return <BridgeContent {...props} {...state} />
  return (
    <div className={styles.view}>
      <header className={styles.topBar}>
        <h1 className={styles.title}>{TITLE}</h1>
      </header>
      <div className={styles.message}>
        {state.kind === 'off' ? (
          <p className={styles.hint}>{BRIDGE_OFF_TEXT}</p>
        ) : state.kind === 'error' ? (
          <div className={styles.messageBlock} role="alert">
            <p className={styles.hint}>{graphErrorMessage(state.error)}</p>
            <Button variant="secondary" onClick={state.onRetry}>
              다시 시도
            </Button>
          </div>
        ) : (
          <p className={styles.hint} role="status">
            불러오는 중…
          </p>
        )}
      </div>
    </div>
  )
}

/** 부모 요소의 폭이 BRIDGE_COMPACT_WIDTH보다 좁은지. 좁으면 패널을 아래 시트로 내린다 */
function useCompact() {
  const ref = useRef<HTMLDivElement>(null)
  const [compact, setCompact] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setCompact(entry.contentRect.width < BRIDGE_COMPACT_WIDTH)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return { ref, compact }
}

/**
 * 고른 것이 지금 모델에 없으면(이해 안 됨만 보기로 선이 빠짐, 접어서 노트 사이 선이 없어짐 등) 고르지 않은 것으로 본다.
 * 주제 쌍을 고른 채 펼치면 그 쌍이 노트 사이 선으로 갈라져도 고른 채로 남는다
 */
function validSelection(model: BridgeModel, selection: BridgeSelection): BridgeSelection {
  if (!selection) return null
  if (selection.kind === 'link')
    return model.links.some((l) => l.id === selection.id || l.topicPairId === selection.id)
      ? selection
      : null
  return model.nodes.some((n) => n.id === selection.id) ? selection : null
}

function BridgeContent({
  graph,
  colorKeys,
  seenAt,
  onOpenEvidence,
  onOpenNote,
  initialExpanded,
  initialSelection = null,
  initialConfusedOnly = false,
  initialShowPending = false,
  starfield = false,
  sand = false,
  seed,
  open,
  answers,
  onAnswer,
}: BridgeScreenProps & { graph: BridgeGraph; colorKeys: ReadonlyMap<string, TopicColorKey> }) {
  const [selection, setSelection] = useState<BridgeSelection>(initialSelection)
  const [confusedOnly, setConfusedOnly] = useState(initialConfusedOnly)
  const [showPending, setShowPending] = useState(initialShowPending)
  const canvasRef = useRef<BridgeCanvasHandle>(null)
  const [scale] = useState(createScaleStore)
  const { ref: rootRef, compact } = useCompact()

  // 펼친 주제와 그 까닭 (노트 단계). 주제를 누르면 펼치고 다시 누르면 접는다. 주제 사이 선을 누르면 양쪽을 펼친다.
  // 빈 곳을 누르거나 Esc를 누르면 모두 접는다
  const [expansion, setExpansion] = useState<Expansion>(
    () => new Map((initialExpanded ?? []).map((id) => [id, 'click'])),
  )
  const expanded = useMemo(() => new Set(expansion.keys()), [expansion])
  // 주제 단계 모델: 펼침과 관계없는 요약(전체 요약 목록, 배경의 흐름, 연결 여부)에 쓴다
  const topicModel = useMemo(
    () => (confusedOnly ? confusedOnlyModel(graph, colorKeys) : buildBridgeModel(graph, colorKeys)),
    [confusedOnly, graph, colorKeys],
  )
  const model = useMemo(
    () =>
      confusedOnly
        ? confusedOnlyModel(graph, colorKeys, expanded, showPending)
        : buildBridgeModel(graph, colorKeys, expanded),
    [confusedOnly, showPending, graph, colorKeys, expanded],
  )
  const fullModel = topicModel
  // 주제 라벨의 색 (미분류는 topic-none이라 라벨이 미분류 아이콘을 쓴다)
  const colors = useMemo(
    () => new Map(topicModel.nodes.map((n) => [n.id, n.colorKey])),
    [topicModel],
  )
  // 주제 이름과 지금 펼친 노트의 제목
  const names = useMemo(
    () => new Map([...topicModel.nodes, ...model.nodes].map((n) => [n.id, n.name])),
    [topicModel, model],
  )
  const anyExpanded = model.nodes.some((n) => n.expanded)
  const nodeOf = (id: string) => model.nodes.find((n) => n.id === id)
  const change = (action: ExpansionAction) =>
    setExpansion((prev) => nextExpansion(prev, action, (id) => nodeOf(id)?.expandable === true))
  const select = (next: BridgeSelection) => {
    if (next === null) {
      // 빈 곳 누르기: 선택을 풀고 펼친 주제를 모두 접어 처음 상태로 돌아간다
      change({ type: 'clear' })
    } else if (next.kind === 'topic') {
      const node = nodeOf(next.id)
      // 펼친 주제를 다시 누르면 그 주제만 접는다
      if (node?.kind === 'topic') change({ type: 'toggle', id: node.id })
    } else {
      // 주제 사이 선: 양쪽 주제를 펼치고 그 쌍을 고른다 (노트 쌍이 드러난다)
      const link = model.links.find((l) => l.id === next.id)
      if (link && link.id === link.topicPairId) {
        change({ type: 'expand', ids: [link.sourceId, link.targetId] })
        setSelection({ kind: 'link', id: link.topicPairId })
        return
      }
    }
    setSelection(next)
  }
  const onZoomExpand = (action: 'open' | 'close', topicId: string | null) =>
    change({ type: 'zoom', open: action === 'open' ? topicId : null })
  const noBridges = graph.bridges.length === 0
  const hasPending = graph.pending.length > 0
  // 답한 연결도 확인할 연결도 없으면 빈 상태다
  const empty = noBridges && !hasPending
  // 주제가 하나뿐이면 노드 하나와 그 주제 안 연결 목록만 보인다 (설계서 4.4)
  const single = fullModel.nodes.length === 1 ? fullModel.nodes[0] : undefined
  const shown: BridgeSelection = single
    ? { kind: 'topic', id: single.id }
    : validSelection(model, selection)
  // 캔버스에는 답한 연결과, 고른 주제(쌍)의 확인 전 점선만 그린다. "확인할 연결 보기"를 켜면 점선을 모두 그린다.
  // 답한 연결이 하나도 없으면 확인할 연결을 모두 보인다 (주제색·라벨 설계서 11장). 목록·범례·패널은 model 전체를 쓴다
  const focusKind = shown?.kind ?? null
  const focusId = shown?.id ?? null
  const canvasModel = useMemo(
    () =>
      pendingView(model, {
        showAll: showPending,
        focus: focusKind && focusId ? { kind: focusKind, id: focusId } : null,
        everything: noBridges,
      }),
    [model, showPending, focusKind, focusId, noBridges],
  )
  const pendingTotal = graph.summary.pending

  // Esc는 빈 곳을 누른 것과 같다: 선택을 풀고 모두 접는다
  const idle = !selection && !anyExpanded
  useEffect(() => {
    if (idle) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setSelection(null)
      setExpansion((prev) => nextExpansion(prev, { type: 'clear' }, () => false))
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [idle])

  return (
    <div ref={rootRef} className={`${styles.view} ${compact ? styles.compact : ''}`}>
      <header className={styles.topBar}>
        <h1 className={styles.title}>{TITLE}</h1>
        {/* 상단에는 이 화면의 핵심 수 하나만 둔다. 상태별 수는 범례에 (주제색·라벨 설계서 7장 A안) */}
        <span className={`${styles.caption} ${styles.headline}`}>
          과목을 넘는 연결{' '}
          <strong className={styles.headlineCount}>{crossBridgeCount(graph)}</strong>
        </span>
      </header>
      <div className={styles.body}>
        <div className={styles.stage}>
          <div className={styles.canvasBox}>
            <BridgeCanvas
              ref={canvasRef}
              model={canvasModel}
              fieldModel={topicModel}
              onOpenNote={onOpenNote}
              onZoomExpand={onZoomExpand}
              selection={shown}
              onSelect={select}
              seenAt={seenAt}
              starfield={starfield}
              sand={sand}
              seed={seed}
              onScale={scale.set}
              className={styles.canvas}
            />
          </div>
          {(empty || fullModel.nodes.length === 0) && (
            <div className={styles.overlay}>
              <p className={styles.hint}>{BRIDGE_EMPTY_TEXT}</p>
            </div>
          )}
          {noBridges && hasPending && fullModel.nodes.length > 0 && (
            <p className={styles.pendingHint} role="status">
              {BRIDGE_PENDING_HINT}
            </p>
          )}
          {(!noBridges || anyExpanded) && (
            <div className={styles.toolbar}>
              {!noBridges && (
                <button
                  type="button"
                  className={styles.toggle}
                  aria-pressed={confusedOnly}
                  onClick={() => setConfusedOnly((v) => !v)}
                >
                  {BRIDGE_CONFUSED_TEXT}만 보기
                </button>
              )}
              {!noBridges && pendingTotal > 0 && (
                <button
                  type="button"
                  className={`${styles.toggle} ${styles.togglePending}`}
                  aria-pressed={showPending}
                  onClick={() => setShowPending((v) => !v)}
                >
                  {BRIDGE_SHOW_PENDING_TEXT}
                  <span className={styles.toggleCount}>{pendingTotal}</span>
                </button>
              )}
              {anyExpanded && (
                <button
                  type="button"
                  className={styles.toggle}
                  // 선택은 그대로 두고 접는다
                  onClick={() => change({ type: 'clear' })}
                >
                  {BRIDGE_COLLAPSE_ALL_TEXT}
                </button>
              )}
            </div>
          )}
          <section className={styles.legend} aria-label="범례">
            {/* 선 그림 + 뜻 + 수. 수는 "이해 안 됨만 보기"와 관계없이 전체 수이고, 0이면 흐리게 둔다 */}
            <ul className={styles.legendList}>
              {[
                { line: styles.solid, label: '이해함', count: graph.summary.understood },
                { line: styles.dashed, label: BRIDGE_CONFUSED_TEXT, count: graph.summary.confused },
                { line: styles.thin, label: BRIDGE_KNOWN_TEXT, count: graph.summary.known },
                {
                  line: `${styles.thin} ${styles.dotted}`,
                  label: '확인 전',
                  count: graph.summary.pending,
                },
              ].map((row) => (
                <li key={row.label} className={styles.legendItem}>
                  <span className={`${styles.line} ${row.line}`} aria-hidden />
                  <LegendCount label={row.label} count={row.count} />
                </li>
              ))}
            </ul>
            <p className={styles.legendNote}>굵기 = 연결 수</p>
            {graph.summary.evidenceLost > 0 && (
              <p className={styles.legendItem}>
                <LegendCount label={BRIDGE_LOST_TEXT} count={graph.summary.evidenceLost} />
              </p>
            )}
          </section>
          <BridgeZoomBar canvas={canvasRef} scale={scale} />
          <BridgeScreenReaderList model={model} names={names} />
        </div>
        {!empty && (
          <BridgePanel
            graph={graph}
            model={model}
            topicModel={topicModel}
            expanded={expanded}
            names={names}
            colors={colors}
            selection={shown}
            confusedOnly={confusedOnly}
            canClear={!single}
            onSelect={select}
            onOpenEvidence={onOpenEvidence}
            open={open}
            answers={answers}
            onAnswer={onAnswer}
          />
        )}
      </div>
    </div>
  )
}

/** 범례 한 줄의 뜻과 수. 화면 낭독기에는 "이해함 2개"로 읽힌다 */
function LegendCount({ label, count }: { label: string; count: number }) {
  return (
    <>
      <span className={styles.legendLabel} aria-hidden>
        {label}
      </span>
      <span
        className={`${styles.legendCount} ${count === 0 ? styles.legendCountZero : ''}`}
        aria-hidden
      >
        {count}
      </span>
      <span className="sr-only">
        {label} {count}개
      </span>
    </>
  )
}

function pairName(link: BridgeLink, names: ReadonlyMap<string, string>) {
  return `${names.get(link.sourceId) ?? link.sourceId} – ${names.get(link.targetId) ?? link.targetId}`
}

/** 화면 낭독기용: 그래프와 같은 내용(주제 쌍, 연결 수, 이해 안 됨 수)을 목록으로 둔다 (설계서 4.5) */
function BridgeScreenReaderList({
  model,
  names,
}: {
  model: BridgeModel
  names: ReadonlyMap<string, string>
}) {
  const internal = model.nodes.filter((n) => n.internalCount > 0)
  const isolated = model.nodes.filter((n) => !n.connected)
  return (
    <section className="sr-only" aria-label="주제 사이 연결 목록">
      <ul>
        {model.links.map((l) => (
          <li key={l.id}>
            {pairName(l, names)}: {linkSummaryText(l)}
          </li>
        ))}
        {internal.map((n) => (
          <li key={`internal-${n.id}`}>
            {n.name} 안의 연결 {n.internalCount}
          </li>
        ))}
        {model.nodes
          .filter((n) => n.pendingTotal > 0)
          .map((n) => (
            <li key={`pending-${n.id}`}>
              {n.name}의 확인할 연결 {n.pendingTotal}
            </li>
          ))}
      </ul>
      {isolated.length > 0 && <p>아직 연결 없음: {isolated.map((n) => n.name).join(', ')}</p>}
    </section>
  )
}

interface BridgePanelProps {
  graph: BridgeGraph
  /** 지금 그리는 모델 ("이해 안 됨만 보기"면 거른 것) */
  model: BridgeModel
  /** 펼침과 관계없는 주제 단계 모델 (전체 요약의 주제 쌍 목록). 없으면 model */
  topicModel?: BridgeModel
  /** 지금 펼친 주제 (선 id를 노트 쌍으로 풀 때 쓴다) */
  expanded?: ReadonlySet<string>
  names: ReadonlyMap<string, string>
  /** 주제 id → 라벨 색. 없는 주제는 기타 */
  colors?: ReadonlyMap<string, TopicColorKey>
  selection: BridgeSelection
  confusedOnly: boolean
  /** 선택을 풀 수 있는지 (주제가 하나뿐이면 풀지 않는다) */
  canClear: boolean
  onSelect: (selection: BridgeSelection) => void
  onOpenEvidence: (evidence: RecommendationEvidence) => void
  open?: readonly OpenRecommendation[]
  answers?: Readonly<Record<string, RecommendationAnswer>>
  onAnswer?: (id: string, action: RecommendationAnswer) => void
}

const NO_ANSWERS: Readonly<Record<string, RecommendationAnswer>> = {}
const NO_EXPANDED: ReadonlySet<string> = new Set()
const NO_COLORS: ReadonlyMap<string, TopicColorKey> = new Map()
const colorOf = (colors: ReadonlyMap<string, TopicColorKey>, id: string): TopicColorKey =>
  colors.get(id) ?? 'topic-other'

/**
 * Figma PairRow: 주제 알약 두 개를 쌓고 세로선으로 잇는다. 선은 그래프 범례와 같은 뜻이다(점선 확인 전, 실선 답한 연결).
 * 수는 오른쪽 배지 (확인할 연결은 사이드바와 같은 까만 배지, 연결 수는 회색 배지). 이해 안 됨은 있을 때만 배지 왼쪽에 빨간 글자로
 */
function PairRow({
  link,
  names,
  colors,
  kind,
  onSelect,
}: {
  link: BridgeLink
  names: ReadonlyMap<string, string>
  colors: ReadonlyMap<string, TopicColorKey>
  kind: 'pending' | 'linked'
  onSelect: () => void
}) {
  const name = (id: string) => names.get(id) ?? id
  return (
    <button type="button" className={styles.pair} onClick={onSelect}>
      <span className={styles.pairStack}>
        <TopicPill name={name(link.sourceId)} colorKey={colorOf(colors, link.sourceId)} />
        <span
          aria-hidden
          className={`${styles.connector} ${kind === 'pending' ? styles.connectorPending : ''}`}
        />
        <span className="sr-only"> – </span>
        <TopicPill name={name(link.targetId)} colorKey={colorOf(colors, link.targetId)} />
      </span>
      {kind === 'linked' && link.confusedCount > 0 && (
        <span className={styles.confusedText}>
          {BRIDGE_CONFUSED_TEXT} {link.confusedCount}
        </span>
      )}
      {kind === 'pending' ? (
        <CandidateCountBadge count={link.pendingCount} />
      ) : (
        <CountBadge count={link.count} label={`연결 ${link.count}개`} />
      )}
    </button>
  )
}

/** 패널 제목: 주제 쌍이면 두 라벨 사이에 양쪽 화살표, 주제 하나면 라벨 하나. 노트 쌍으로 갈라진 선은 이름만 */
function PanelTitle({
  ids,
  names,
  colors,
}: {
  ids: readonly string[]
  names: ReadonlyMap<string, string>
  colors: ReadonlyMap<string, TopicColorKey>
}) {
  const name = (id: string) => names.get(id) ?? id
  if (!ids.every((id) => colors.has(id))) return <>{ids.map(name).join(' – ')}</>
  return (
    <span className={styles.titleLabels}>
      {ids.map((id, i) => (
        <span key={id} className={styles.titleLabels}>
          {i > 0 && (
            <>
              <Icon name="arrow-both" className={styles.arrowBoth} />
              <span className="sr-only"> – </span>
            </>
          )}
          <TopicLabel
            name={name(id)}
            colorKey={colorOf(colors, id)}
            className={styles.titleLabel}
          />
        </span>
      ))}
    </span>
  )
}

/**
 * 오른쪽 패널 (설계서 4.3): 고르지 않았으면 전체 요약, 선이면 그 쌍의 연결, 주제면 그 주제의 연결 전부.
 * 선이나 주제를 고르면 위쪽에 그 쌍(주제)의 확인할 연결 카드가 오고 그 자리에서 답한다 (#108).
 */
export function BridgePanel(props: BridgePanelProps) {
  const { graph, model, names, selection, confusedOnly, canClear, onSelect, onOpenEvidence } = props
  const { open, answers = NO_ANSWERS, onAnswer, expanded = NO_EXPANDED } = props
  const colors = props.colors ?? NO_COLORS
  if (!selection) {
    const overview = bridgeOverview(
      confusedOnly
        ? { ...graph, bridges: graph.bridges.filter((b) => b.status === 'confused') }
        : graph,
      props.topicModel ?? model,
    )
    return (
      <aside className={styles.panel} aria-labelledby="bridge-panel-title">
        <h2 id="bridge-panel-title" className={styles.panelTitle}>
          전체 요약
        </h2>
        {!confusedOnly && overview.pendingLinks.length > 0 && (
          <>
            <h3 className={styles.panelLabel}>확인할 연결이 많은 주제</h3>
            <ul className={styles.pairList}>
              {overview.pendingLinks.map((l) => (
                <li key={l.id}>
                  <PairRow
                    link={l}
                    names={names}
                    colors={colors}
                    kind="pending"
                    onSelect={() => onSelect({ kind: 'link', id: l.id })}
                  />
                </li>
              ))}
            </ul>
          </>
        )}
        <h3 className={styles.panelLabel}>가장 많이 이어진 주제</h3>
        {overview.topLinks.length > 0 ? (
          <ul className={styles.pairList}>
            {overview.topLinks.map((l) => (
              <li key={l.id}>
                <PairRow
                  link={l}
                  names={names}
                  colors={colors}
                  kind="linked"
                  onSelect={() => onSelect({ kind: 'link', id: l.id })}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.hint}>아직 과목을 넘는 연결이 없습니다.</p>
        )}
        <h3 className={styles.panelLabel}>최근 연결</h3>
        <BridgeList
          bridges={overview.recent}
          names={names}
          colors={colors}
          showTopics
          onOpenEvidence={onOpenEvidence}
        />
      </aside>
    )
  }

  const list = selectedBridges(graph, selection, confusedOnly, expanded)
  const confused = list.filter((b) => b.status === 'confused').length
  const link = selection.kind === 'link' ? model.links.find((l) => l.id === selection.id) : null
  // 주제 쌍을 고른 채 펼쳐 그 쌍이 노트 사이 선으로 갈라졌으면 두 주제 이름을 쓴다
  const titleIds = link
    ? [link.sourceId, link.targetId]
    : selection.kind === 'link'
      ? selection.id.split('~')
      : [selection.id]
  const cards =
    open && !confusedOnly
      ? waitingForSelection(open, answers, selection, (r) =>
          linkMatches(
            selection.id,
            { topicId: r.topicA.id, noteId: r.evidenceA.noteId },
            { topicId: r.topicB.id, noteId: r.evidenceB.noteId },
            expanded,
          ),
        )
      : []
  return (
    <aside className={styles.panel} aria-labelledby="bridge-panel-title">
      <header className={styles.panelHeader}>
        <h2 id="bridge-panel-title" className={styles.panelTitle}>
          <PanelTitle ids={titleIds} names={names} colors={colors} />
        </h2>
        {canClear && (
          <Button variant="text-link" onClick={() => onSelect(null)}>
            전체 요약
          </Button>
        )}
      </header>
      {onAnswer && (
        <PendingCards
          // 다른 것을 고르면 첫 카드부터 본다 (아래 연결 목록과 key가 겹치지 않게 앞에 붙인다)
          key={`pending:${selection.kind}:${selection.id}`}
          cards={cards}
          onAnswer={onAnswer}
          onOpenEvidence={onOpenEvidence}
        />
      )}
      <h3 className={styles.panelLabel}>답한 연결</h3>
      <p className={styles.caption}>
        연결 {list.length}
        {confused > 0 && (
          <span className={styles.confusedText}>
            {' '}
            · {BRIDGE_CONFUSED_TEXT} {confused}
          </span>
        )}
      </p>
      <BridgeList
        // 다른 것을 고르면 펼친 연결을 접는다
        key={`${selection.kind}:${selection.id}`}
        bridges={list}
        names={names}
        colors={colors}
        showTopics={selection.kind === 'topic'}
        onOpenEvidence={onOpenEvidence}
      />
    </aside>
  )
}

/** 패널의 연결 목록. 위·아래 화살표로 옮기고 Enter로 펼친다 (설계서 4.5) */
function BridgeList({
  bridges,
  names,
  colors,
  showTopics,
  onOpenEvidence,
}: {
  bridges: readonly Bridge[]
  names: ReadonlyMap<string, string>
  colors: ReadonlyMap<string, TopicColorKey>
  /** 연결마다 두 주제 이름을 보인다 (주제 선택·전체 요약) */
  showTopics: boolean
  onOpenEvidence: (evidence: RecommendationEvidence) => void
}) {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set())
  const listRef = useRef<HTMLUListElement>(null)
  if (bridges.length === 0) return <p className={styles.hint}>보일 연결이 없습니다.</p>

  function onKeyDown(e: ReactKeyboardEvent<HTMLUListElement>) {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return
    const items = [
      ...(listRef.current?.querySelectorAll<HTMLButtonElement>('[data-bridge-item]') ?? []),
    ]
    const at = items.indexOf(document.activeElement as HTMLButtonElement)
    if (at < 0) return
    e.preventDefault()
    const next =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? items.length - 1
          : Math.min(items.length - 1, Math.max(0, at + (e.key === 'ArrowDown' ? 1 : -1)))
    items[next]?.focus()
  }

  function toggle(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <ul ref={listRef} className={styles.bridgeList} aria-label="연결 목록" onKeyDown={onKeyDown}>
      {bridges.map((b) => (
        <BridgeItem
          key={b.id}
          bridge={b}
          names={names}
          colors={colors}
          showTopics={showTopics}
          open={expanded.has(b.id)}
          onToggle={() => toggle(b.id)}
          onOpenEvidence={onOpenEvidence}
        />
      ))}
    </ul>
  )
}

const dateText = (value: string) =>
  new Date(value).toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' })

export function BridgeItem({
  bridge,
  names,
  colors = NO_COLORS,
  showTopics,
  open,
  onToggle,
  onOpenEvidence,
}: {
  bridge: Bridge
  names: ReadonlyMap<string, string>
  /** 주제 id → 라벨 색 */
  colors?: ReadonlyMap<string, TopicColorKey>
  showTopics: boolean
  open: boolean
  onToggle: () => void
  onOpenEvidence: (evidence: RecommendationEvidence) => void
}) {
  const confused = bridge.status === 'confused'
  const known = bridge.status === 'known'
  const { analogy, conclusion } = conclusionOf(bridge)
  // 연결형 카드의 연결: 웹 출처 표시·경고·안내를 노트 패널의 카드와 같게 보인다 (docs #92)
  const link = linkOf(bridge)
  const isLink = recommendationKind(bridge) === 'link'
  const bodyId = `bridge-${bridge.id}`
  const topicName = (side: Bridge['a']) => names.get(side.topic.id) ?? side.topic.name
  return (
    <li className={styles.bridge}>
      <button
        type="button"
        data-bridge-item
        className={styles.bridgeHead}
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={onToggle}
      >
        <span
          className={`${styles.marker} ${confused ? styles.markerConfused : ''} ${known ? styles.markerKnown : ''}`}
          aria-hidden
        />
        <span className={styles.bridgeSummary}>
          {(analogy || confused || known || bridge.evidenceLost) && (
            <span className={styles.tags}>
              {analogy && <span className={styles.kindTag}>{BRIDGE_ANALOGY_TEXT}</span>}
              {confused && <span className={styles.confusedTag}>{BRIDGE_CONFUSED_TEXT}</span>}
              {known && <span className={styles.knownTag}>{BRIDGE_KNOWN_TEXT}</span>}
              {bridge.evidenceLost && (
                <span className={styles.lostBadge}>
                  <Icon name="alert" />
                  {BRIDGE_LOST_TEXT}
                </span>
              )}
            </span>
          )}
          <span className={styles.bridgeConclusion}>{conclusion}</span>
          {showTopics && (
            // 과목 사이는 두 라벨 사이에 양쪽 화살표, 과목 안은 라벨 하나 (설계서 4장 연결 기호). 화면 낭독기는 문장으로 읽는다
            <span className={styles.bridgeTopics}>
              <span aria-hidden className={styles.bridgeTopicsVisual}>
                <TopicLabel
                  size="sm"
                  name={topicName(bridge.a)}
                  colorKey={colorOf(colors, bridge.a.topic.id)}
                />
                {bridge.crossTopic && (
                  <>
                    <Icon name="arrow-both" className={styles.arrowBoth} />
                    <TopicLabel
                      size="sm"
                      name={topicName(bridge.b)}
                      colorKey={colorOf(colors, bridge.b.topic.id)}
                    />
                  </>
                )}
              </span>
              <span className="sr-only">
                {bridge.crossTopic
                  ? `${topicName(bridge.a)}${josaWa(topicName(bridge.a))} ${topicName(bridge.b)}의 연결`
                  : `${topicName(bridge.a)} 안의 연결`}
              </span>
            </span>
          )}
        </span>
      </button>
      {open && (
        <div id={bodyId} className={styles.bridgeBody}>
          <section aria-label={analogy ? BRIDGE_ANALOGY_IDEA_TEXT : '결론'}>
            <h4 className={styles.panelLabel}>{analogy ? BRIDGE_ANALOGY_IDEA_TEXT : '결론'}</h4>
            <p className={styles.conclusionText}>{conclusion}</p>
            {isLink && <LinkWarnings link={link} />}
          </section>
          <section className={styles.evidenceList} aria-label="근거">
            <EvidenceQuote
              kind="evidence"
              label="A"
              quote={bridge.a.evidence.quote}
              noteTitle={bridge.a.evidence.noteTitle}
              topic={bridge.a.topic.name}
              onOpen={() => onOpenEvidence(bridge.a.evidence)}
            />
            <EvidenceQuote
              kind="evidence"
              label="B"
              quote={bridge.b.evidence.quote}
              noteTitle={bridge.b.evidence.noteTitle}
              topic={bridge.b.topic.name}
              onOpen={() => onOpenEvidence(bridge.b.evidence)}
            />
            {bridge.externalKnowledge && (
              <EvidenceQuote
                kind="external"
                label="↗"
                quote={bridge.externalKnowledge.summary}
                url={bridge.externalKnowledge.sourceUrl}
                sourceLabel={isLink ? LINK_SOURCE_LABEL : undefined}
              />
            )}
          </section>
          {isLink && <LinkWebNotice external={bridge.externalKnowledge} />}
          {bridge.relatedKeywords.length > 0 && (
            <ul className={styles.chips} aria-label="관련 키워드">
              {bridge.relatedKeywords.map((k) => (
                <li key={k} className={styles.chip}>
                  {k}
                </li>
              ))}
            </ul>
          )}
          {bridge.evidenceLost && (
            <p className={styles.caption}>
              근거 문장이 지금 노트에 없습니다. 문장을 되돌리면 근거 소실 표시가 사라집니다.
            </p>
          )}
          <p className={styles.caption}>
            {dateText(bridge.answeredAt)} 답함 · {STATUS_TEXT[bridge.status]}
          </p>
        </div>
      )}
    </li>
  )
}
