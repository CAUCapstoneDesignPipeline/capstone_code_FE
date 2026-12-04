import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import { isApiError, type RecommendationEvidence } from '../../api'
import type { Bridge, BridgeGraph } from '../../api/bridges'
import { Button } from '../../components/Button'
import { EvidenceQuote } from '../../components/EvidenceQuote'
import { useBridgeGraph, useCapabilities, useFeatures, useTopics } from '../../data/queries'
import type { TopicColorKey } from '../../lib/topicColors'
import { useAuth } from '../auth/authContext'
import { BridgeCanvas, type BridgeCanvasHandle } from './BridgeCanvas'
import { BRIDGE_COMPACT_WIDTH } from './bridgeGeometry'
import {
  bridgeOverview,
  buildBridgeModel,
  confusedOnlyModel,
  crossBridgeCount,
  readBridgeSeenAt,
  selectedBridges,
  writeBridgeSeenAt,
  type BridgeLink,
  type BridgeModel,
  type BridgeSelection,
} from './bridges'
import styles from './BridgeView.module.css'
import { graphErrorMessage } from './pageGraph'
import { useTopicColorKeys } from './useTopicColorKeys'

export interface BridgeViewProps {
  /** 패널의 근거 문장을 눌렀다. App의 openEvidence에 잇는다 (노트를 열고 문장을 강조) */
  onOpenEvidence: (evidence: RecommendationEvidence) => void
  /** 보는 중에 기능 플래그가 꺼졌다 (`GET /graph/bridges`가 404 NOT_FOUND). App이 v1 그래프로 돌려보내고 토스트로 알린다 */
  onUnavailable: () => void
}

/** 답한 추천이 없을 때 (설계서 4.4) */
export const BRIDGE_EMPTY_TEXT =
  '아직 이어진 연결이 없습니다. 추천 카드를 노트에 넣으면 여기에 선이 생깁니다.'
/** AI 기능이 꺼졌을 때. v1(페이지 그래프)의 꺼짐 안내와 같다 */
export const BRIDGE_OFF_TEXT =
  '그래프는 아직 사용할 수 없습니다. AI 분석이 켜지면 같은 키워드를 공유하는 페이지가 선으로 이어집니다.'
/** "이해 안 됨" 표시. 색과 점선만으로 구분하지 않는다 (설계서 4.5) */
export const BRIDGE_CONFUSED_TEXT = '이해 안 됨'

const TITLE = '전체 그래프 v2'
/** 확대·축소 버튼 한 번의 배율 */
const ZOOM_STEP = 1.25

/** 전체 그래프 v2 화면 (설계서 4장): 상단 요약, 캔버스, 오른쪽 패널, 빈 상태. App이 lazy로 불러온다 */
export function BridgeView({ onOpenEvidence, onUnavailable }: BridgeViewProps) {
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
  /** 처음 선택 (테스트·되돌아오기용). 없으면 아무것도 고르지 않는다 */
  initialSelection?: BridgeSelection
  /** "이해 안 됨만 보기"의 처음 값 */
  initialConfusedOnly?: boolean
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

/** 고른 것이 지금 모델에 없으면(이해 안 됨만 보기로 선이 빠짐 등) 고르지 않은 것으로 본다 */
function validSelection(model: BridgeModel, selection: BridgeSelection): BridgeSelection {
  if (!selection) return null
  if (selection.kind === 'link')
    return model.links.some((l) => l.id === selection.id) ? selection : null
  return model.nodes.some((n) => n.id === selection.id) ? selection : null
}

function BridgeContent({
  graph,
  colorKeys,
  seenAt,
  onOpenEvidence,
  initialSelection = null,
  initialConfusedOnly = false,
  starfield = false,
  sand = false,
  seed,
}: BridgeScreenProps & { graph: BridgeGraph; colorKeys: ReadonlyMap<string, TopicColorKey> }) {
  const [selection, setSelection] = useState<BridgeSelection>(initialSelection)
  const [confusedOnly, setConfusedOnly] = useState(initialConfusedOnly)
  const canvasRef = useRef<BridgeCanvasHandle>(null)
  const { ref: rootRef, compact } = useCompact()

  const fullModel = useMemo(() => buildBridgeModel(graph, colorKeys), [graph, colorKeys])
  const model = useMemo(
    () => (confusedOnly ? confusedOnlyModel(fullModel, graph) : fullModel),
    [confusedOnly, fullModel, graph],
  )
  const names = useMemo(() => new Map(fullModel.nodes.map((n) => [n.id, n.name])), [fullModel])
  const noBridges = graph.bridges.length === 0
  // 주제가 하나뿐이면 노드 하나와 그 주제 안 연결 목록만 보인다 (설계서 4.4)
  const single = fullModel.nodes.length === 1 ? fullModel.nodes[0] : undefined
  const shown: BridgeSelection = single
    ? { kind: 'topic', id: single.id }
    : validSelection(model, selection)

  // Esc로 선택을 푼다 (빈 곳을 누른 것과 같다)
  useEffect(() => {
    if (!selection) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelection(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selection])

  return (
    <div ref={rootRef} className={`${styles.view} ${compact ? styles.compact : ''}`}>
      <header className={styles.topBar}>
        <h1 className={styles.title}>{TITLE}</h1>
        <span className={styles.caption}>
          과목을 넘는 연결 {crossBridgeCount(graph)} · 이해함 {graph.summary.understood} ·{' '}
          {BRIDGE_CONFUSED_TEXT} {graph.summary.confused} · 이미 알던 연결 {graph.summary.known}
        </span>
      </header>
      <div className={styles.body}>
        <div className={styles.stage}>
          <div className={styles.canvasBox}>
            <BridgeCanvas
              ref={canvasRef}
              model={model}
              selection={shown}
              onSelect={setSelection}
              seenAt={seenAt}
              starfield={starfield}
              sand={sand}
              seed={seed}
              className={styles.canvas}
            />
          </div>
          {(noBridges || fullModel.nodes.length === 0) && (
            <div className={styles.overlay}>
              <p className={styles.hint}>{BRIDGE_EMPTY_TEXT}</p>
            </div>
          )}
          {!noBridges && (
            <div className={styles.toolbar}>
              <button
                type="button"
                className={styles.toggle}
                aria-pressed={confusedOnly}
                onClick={() => setConfusedOnly((v) => !v)}
              >
                {BRIDGE_CONFUSED_TEXT}만 보기
              </button>
            </div>
          )}
          <section className={styles.legend} aria-label="범례">
            <ul className={styles.legendList}>
              <li className={styles.legendItem}>
                <span className={`${styles.line} ${styles.solid}`} aria-hidden />
                실선 이해함
              </li>
              <li className={styles.legendItem}>
                <span className={`${styles.line} ${styles.dashed}`} aria-hidden />
                점선 {BRIDGE_CONFUSED_TEXT}
              </li>
            </ul>
            <p className={styles.legendNote}>굵기 = 연결 수</p>
          </section>
          <div className={styles.zoomBar} role="group" aria-label="그래프 보기">
            <button
              type="button"
              className={styles.zoomButton}
              aria-label="축소"
              onClick={() => canvasRef.current?.zoomBy(1 / ZOOM_STEP)}
            >
              −
            </button>
            <button
              type="button"
              className={styles.zoomButton}
              onClick={() => canvasRef.current?.resetView()}
            >
              처음으로
            </button>
            <button
              type="button"
              className={styles.zoomButton}
              aria-label="확대"
              onClick={() => canvasRef.current?.zoomBy(ZOOM_STEP)}
            >
              +
            </button>
          </div>
          <BridgeScreenReaderList model={model} names={names} />
        </div>
        {!noBridges && (
          <BridgePanel
            graph={graph}
            model={model}
            names={names}
            selection={shown}
            confusedOnly={confusedOnly}
            canClear={!single}
            onSelect={setSelection}
            onOpenEvidence={onOpenEvidence}
          />
        )}
      </div>
    </div>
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
    <section className={styles.srOnly} aria-label="주제 사이 연결 목록">
      <ul>
        {model.links.map((l) => (
          <li key={l.id}>
            {pairName(l, names)}: 연결 {l.count}
            {l.confusedCount > 0 && `, ${BRIDGE_CONFUSED_TEXT} ${l.confusedCount}`}
          </li>
        ))}
        {internal.map((n) => (
          <li key={`internal-${n.id}`}>
            {n.name} 안의 연결 {n.internalCount}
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
  names: ReadonlyMap<string, string>
  selection: BridgeSelection
  confusedOnly: boolean
  /** 선택을 풀 수 있는지 (주제가 하나뿐이면 풀지 않는다) */
  canClear: boolean
  onSelect: (selection: BridgeSelection) => void
  onOpenEvidence: (evidence: RecommendationEvidence) => void
}

/** 오른쪽 패널 (설계서 4.3): 고르지 않았으면 전체 요약, 선이면 그 쌍의 연결, 주제면 그 주제의 연결 전부 */
export function BridgePanel(props: BridgePanelProps) {
  const { graph, model, names, selection, confusedOnly, canClear, onSelect, onOpenEvidence } = props
  if (!selection) {
    const overview = bridgeOverview(
      confusedOnly
        ? { ...graph, bridges: graph.bridges.filter((b) => b.status === 'confused') }
        : graph,
      model,
    )
    return (
      <aside className={styles.panel} aria-labelledby="bridge-panel-title">
        <h2 id="bridge-panel-title" className={styles.panelTitle}>
          전체 요약
        </h2>
        <h3 className={styles.panelLabel}>가장 많이 이어진 주제</h3>
        {overview.topLinks.length > 0 ? (
          <ul className={styles.pairList}>
            {overview.topLinks.map((l) => (
              <li key={l.id}>
                <button
                  type="button"
                  className={styles.pair}
                  onClick={() => onSelect({ kind: 'link', id: l.id })}
                >
                  <span className={styles.pairName}>{pairName(l, names)}</span>
                  <span className={styles.caption}>
                    연결 {l.count}
                    {l.confusedCount > 0 && (
                      <span className={styles.confusedText}>
                        {' '}
                        · {BRIDGE_CONFUSED_TEXT} {l.confusedCount}
                      </span>
                    )}
                  </span>
                </button>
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
          showTopics
          onOpenEvidence={onOpenEvidence}
        />
      </aside>
    )
  }

  const list = selectedBridges(graph, selection, confusedOnly)
  const confused = list.filter((b) => b.status === 'confused').length
  const link = selection.kind === 'link' ? model.links.find((l) => l.id === selection.id) : null
  const title = link ? pairName(link, names) : (names.get(selection.id) ?? selection.id)
  return (
    <aside className={styles.panel} aria-labelledby="bridge-panel-title">
      <header className={styles.panelHeader}>
        <h2 id="bridge-panel-title" className={styles.panelTitle}>
          {title}
        </h2>
        {canClear && (
          <Button variant="text-link" onClick={() => onSelect(null)}>
            전체 요약
          </Button>
        )}
      </header>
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
  showTopics,
  onOpenEvidence,
}: {
  bridges: readonly Bridge[]
  names: ReadonlyMap<string, string>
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
  showTopics,
  open,
  onToggle,
  onOpenEvidence,
}: {
  bridge: Bridge
  names: ReadonlyMap<string, string>
  showTopics: boolean
  open: boolean
  onToggle: () => void
  onOpenEvidence: (evidence: RecommendationEvidence) => void
}) {
  const confused = bridge.status === 'confused'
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
        <span className={`${styles.marker} ${confused ? styles.markerConfused : ''}`} aria-hidden />
        <span className={styles.bridgeSummary}>
          {confused && <span className={styles.confusedTag}>{BRIDGE_CONFUSED_TEXT}</span>}
          <span className={styles.bridgeConclusion}>{bridge.conclusion}</span>
          {showTopics && (
            <span className={styles.caption}>
              {bridge.crossTopic
                ? `${topicName(bridge.a)} – ${topicName(bridge.b)}`
                : `${topicName(bridge.a)} 안의 연결`}
            </span>
          )}
        </span>
      </button>
      {open && (
        <div id={bodyId} className={styles.bridgeBody}>
          <section aria-label="결론">
            <h4 className={styles.panelLabel}>결론</h4>
            <p className={styles.conclusionText}>{bridge.conclusion}</p>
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
              />
            )}
          </section>
          {bridge.relatedKeywords.length > 0 && (
            <ul className={styles.chips} aria-label="관련 키워드">
              {bridge.relatedKeywords.map((k) => (
                <li key={k} className={styles.chip}>
                  {k}
                </li>
              ))}
            </ul>
          )}
          <p className={styles.caption}>
            {dateText(bridge.answeredAt)} 답함 · {confused ? BRIDGE_CONFUSED_TEXT : '이해함'}
          </p>
        </div>
      )}
    </li>
  )
}
