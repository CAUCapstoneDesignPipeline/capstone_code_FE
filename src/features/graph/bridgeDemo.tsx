// 개발용 데모: BridgeCanvas만 띄워 테마·데이터 변형·들어올 때의 애니메이션을 눈으로 확인한다.
// `npm run dev` 뒤 /bridge-demo.html 로 연다. 운영 빌드의 입력이 아니다.
//
// 주소 매개변수 (캡처·측정용): variant, theme(light|dark), seen(none|recent|all), motion(reduce),
// select(link|topic), confused(1), bare(1: 조작 줄을 숨긴다), stars(1: 다크 모드의 3D 별 무리 배경),
// sand(1: 라이트 모드의 모래알 배경), shadow·highlight·blur·ground(모래알 외형 세기, 숫자),
// capture(1: 픽셀 확인 도구), tier(high|mid|low: 성능 등급 고정), gpu(1: 프레임별 GPU 시간),
// float(0: 부동소수 렌더 타깃이 없는 기기 흉내), webgl(fail: WebGL 실패 흉내),
// expand(all 또는 주제 순번 쉼표 목록: 처음에 펼칠 주제). 주제를 누르면 펼치고 다시 누르면 접는다
import { StrictMode, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { createRoot } from 'react-dom/client'
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css'
import '../../index.css'
import type {
  Bridge,
  BridgeGraph,
  BridgePending,
  BridgeStatus,
  BridgeTopic,
} from '../../api/bridges'
import { setThemePref, useTheme } from '../../lib/theme'
import { TOPIC_SLOTS, type TopicColorKey } from '../../lib/topicColors'
import { BridgeCanvas, type BridgeCanvasHandle } from './BridgeCanvas'
import { BRIDGE_GRAPH_EXAMPLE } from './bridgeFixture'
import { overrideReducedMotion } from './bridgeMotion'
import { fieldDebug } from './fieldEngine'
import { fieldLuminance, readComposite, showLoupe } from './fieldLoupe'
import { SAND_DEFAULTS, sandTuning, tuneSand } from './sandLayer'
import { GRAVITY_DEFAULTS, gravityTuning, setGravitySpring, tuneGravity } from './starfieldGravity'
import { buildBridgeModel, confusedOnlyModel, type BridgeSelection } from './bridges'

const ZERO = { crossCount: 0, internalCount: 0, confusedCount: 0 }

/** 연결 목록에 맞춰 주제별 수를 다시 센다 */
function withCounts(graph: BridgeGraph): BridgeGraph {
  const tally = new Map<string, typeof ZERO>()
  const at = (id: string) => {
    if (!tally.has(id)) tally.set(id, { ...ZERO })
    return tally.get(id)!
  }
  for (const b of graph.bridges) {
    const sides = b.crossTopic ? [b.a.topic.id, b.b.topic.id] : [b.a.topic.id]
    for (const id of sides) {
      const t = at(id)
      if (b.crossTopic) t.crossCount += 1
      else t.internalCount += 1
      if (b.status === 'confused') t.confusedCount += 1
    }
  }
  return {
    ...graph,
    topics: graph.topics.map((t) => ({ ...t, ...(tally.get(t.id) ?? ZERO) })),
    unassigned: { ...graph.unassigned, ...(tally.get('none') ?? ZERO) },
    summary: {
      ...graph.summary,
      understood: graph.bridges.filter((b) => b.status === 'understood').length,
      confused: graph.bridges.filter((b) => b.status === 'confused').length,
      known: graph.bridges.filter((b) => b.status === 'known').length,
      pending: graph.pending.reduce((n, p) => n + p.count, 0),
    },
  }
}

function makeBridge(
  index: number,
  a: BridgeTopic,
  b: BridgeTopic,
  status: BridgeStatus,
  answeredAt: string,
): Bridge {
  const side = (topic: BridgeTopic, which: string) => ({
    topic: { id: topic.id, name: topic.name },
    evidence: {
      noteId: `demo-note-${index}-${which}`,
      noteTitle: `${topic.name} 노트 ${index}`,
      noteVersion: 1,
      startOffset: 0,
      endOffset: 10,
      quote: `${topic.name}의 근거 문장 ${index}`,
    },
  })
  return {
    id: `demo-bridge-${index}`,
    revision: 1,
    status,
    answeredAt,
    conclusion: `${a.name}와(과) ${b.name}을(를) 잇는 결론 ${index}`,
    relatedKeywords: [],
    a: side(a, 'a'),
    b: side(b, 'b'),
    externalKnowledge: null,
    crossTopic: a.id !== b.id,
    evidenceLost: index % 23 === 5,
  }
}

/** 주제 12개, 주제 쌍 44개, 연결 100개 안팎. 수가 많을 때의 그림과 프레임 속도를 본다 */
function manyGraph(): BridgeGraph {
  const names = [
    '운영체제',
    '데이터베이스',
    '네트워크',
    '알고리즘·자료구조',
    '보안',
    '인공지능',
    '소프트웨어공학',
    '데이터사이언스',
    '컴퓨터구조',
    '프로그래밍언어',
    '분산시스템',
    '컴파일러',
  ]
  const topics: BridgeTopic[] = names.map((name, i) => ({
    id: `demo-topic-${String(i).padStart(2, '0')}`,
    name,
    noteCount: 2 + ((i * 7) % 11),
    ...ZERO,
  }))
  const bridges: Bridge[] = []
  const start = Date.parse('2026-09-01T00:00:00Z')
  let index = 0
  let pair = 0
  for (let i = 0; i < topics.length; i++) {
    for (let j = i + 1; j < topics.length; j++) {
      // 66쌍 가운데 3분의 2를 잇는다
      if ((i * 5 + j * 3) % 3 === 0) continue
      pair += 1
      const count = 1 + ((i * 3 + j * 7) % 5) + (pair % 9 === 0 ? 4 : 0)
      for (let c = 0; c < count; c++) {
        const status: BridgeStatus =
          (pair + c * 2) % 7 === 0 ? 'confused' : (pair + c) % 5 === 0 ? 'known' : 'understood'
        const answeredAt = new Date(start + index * 19 * 3600 * 1000).toISOString()
        bridges.push(makeBridge(index, topics[i], topics[j], status, answeredAt))
        index += 1
      }
    }
  }
  for (let c = 0; c < 3; c++) {
    bridges.push(makeBridge(index + c, topics[0], topics[0], 'understood', '2026-08-20T00:00:00Z'))
  }
  bridges.sort((x, y) => y.answeredAt.localeCompare(x.answeredAt))
  // 확인 전 연결: 네 칸 건너 주제 쌍마다, 그리고 첫 주제 안에 몇 개
  const pending: BridgePending[] = []
  for (let i = 0; i + 4 < topics.length; i += 2) {
    const [a, b] = [topics[i], topics[i + 4]].sort((x, y) => x.id.localeCompare(y.id))
    pending.push({ a, b, count: 1 + (i % 3), crossTopic: true })
  }
  pending.push({ a: topics[2], b: topics[2], count: 2, crossTopic: false })
  return withCounts({
    topics,
    unassigned: { noteCount: 0, ...ZERO },
    bridges,
    pending: pending.map((p) => ({
      ...p,
      a: { id: p.a.id, name: p.a.name },
      b: { id: p.b.id, name: p.b.name },
    })),
    summary: { understood: 0, confused: 0, known: 0, evidenceLost: 2, pending: 0 },
  })
}

/** 주제 n개를 고리처럼 잇는다 (이웃 주제끼리 연결 1~3개). 같은 노트 수라 둔덕 크기가 같다 */
function ringGraph(n: number): BridgeGraph {
  const topics: BridgeTopic[] = Array.from({ length: n }, (_, i) => ({
    id: `demo-ring-${String(i).padStart(2, '0')}`,
    name: `주제 ${i + 1}`,
    noteCount: 6,
    ...ZERO,
  }))
  const bridges: Bridge[] = []
  const start = Date.parse('2026-09-01T00:00:00Z')
  let index = 0
  for (let i = 0; i < n && n > 1; i++) {
    const j = (i + 1) % n
    if (n === 2 && i === 1) break
    for (let c = 0; c < 1 + (i % 3); c++) {
      const answeredAt = new Date(start + index * 19 * 3600 * 1000).toISOString()
      bridges.push(makeBridge(index, topics[i], topics[j], 'understood', answeredAt))
      index += 1
    }
  }
  bridges.sort((x, y) => y.answeredAt.localeCompare(x.answeredAt))
  return withCounts({
    topics,
    unassigned: { noteCount: 0, ...ZERO },
    bridges,
    pending: [],
    summary: { understood: 0, confused: 0, known: 0, evidenceLost: 0, pending: 0 },
  })
}

/** slots=3,9,22: 그 색 칸들의 주제를 나란히 본다 (variant=slots). 밝게 올리면 비슷해지는 색끼리 둔덕을 비교한다 */
const chosenSlots = (new URLSearchParams(window.location.search).get('slots') ?? '3,9,22')
  .split(',')
  .map(Number)
  .filter((n) => Number.isInteger(n) && n >= 1 && n <= 24)

const VARIANTS = {
  example: { label: '예시 응답', graph: () => BRIDGE_GRAPH_EXAMPLE },
  empty: {
    label: '연결 0개',
    graph: () => withCounts({ ...BRIDGE_GRAPH_EXAMPLE, bridges: [], pending: [] }),
  },
  pending: {
    label: '확인 전 연결만',
    graph: () => withCounts({ ...BRIDGE_GRAPH_EXAMPLE, bridges: [] }),
  },
  one: {
    label: '연결 1개',
    graph: () =>
      withCounts({ ...BRIDGE_GRAPH_EXAMPLE, bridges: BRIDGE_GRAPH_EXAMPLE.bridges.slice(0, 1) }),
  },
  single: {
    label: '주제 1개',
    graph: () =>
      withCounts({
        ...BRIDGE_GRAPH_EXAMPLE,
        topics: BRIDGE_GRAPH_EXAMPLE.topics.slice(0, 1),
        unassigned: { noteCount: 0, ...ZERO },
        bridges: BRIDGE_GRAPH_EXAMPLE.bridges.filter(
          (b) => !b.crossTopic && b.a.topic.id === BRIDGE_GRAPH_EXAMPLE.topics[0].id,
        ),
      }),
  },
  many: { label: '주제 12개 · 주제 쌍 44개', graph: manyGraph },
  all24: { label: '주제 24개 (색 칸 전부)', graph: () => ringGraph(24) },
  slots: {
    label: `고른 색 칸 (${chosenSlots.join(', ')})`,
    graph: () => ringGraph(chosenSlots.length),
    slots: chosenSlots,
  },
  confused: {
    label: '이해 안 됨만',
    graph: () =>
      withCounts({
        ...BRIDGE_GRAPH_EXAMPLE,
        bridges: BRIDGE_GRAPH_EXAMPLE.bridges.map((b) => ({ ...b, status: 'confused' as const })),
      }),
  },
} satisfies Record<string, { label: string; graph: () => BridgeGraph; slots?: number[] }>

type VariantKey = keyof typeof VARIANTS

const SEEN = {
  none: { label: '처음 봄 (null)', value: null },
  recent: { label: '11/27에 봄 (새 선 일부)', value: '2026-11-27T00:00:00Z' },
  all: { label: '오래전에 봄 (모두 새 선)', value: '2020-01-01T00:00:00Z' },
} satisfies Record<string, { label: string; value: string | null }>

type SeenKey = keyof typeof SEEN

const params = new URLSearchParams(window.location.search)
function pick<T extends string>(name: string, allowed: Record<T, unknown>, fallback: T): T {
  const value = params.get(name)
  return value !== null && value in allowed ? (value as T) : fallback
}

const initialTheme = params.get('theme')
if (initialTheme === 'light' || initialTheme === 'dark') setThemePref(initialTheme)
if (params.get('motion') === 'reduce') overrideReducedMotion(true)
// tier=high|mid|low: WebGL 배경의 성능 등급을 고정한다 (등급별 프레임 측정)
const forcedTier = params.get('tier')
if (forcedTier === 'high' || forcedTier === 'mid' || forcedTier === 'low')
  fieldDebug.tier = forcedTier
// webgl=fail: WebGL을 만들지 못하는 기기처럼 군다 (2D 배경으로 돌아간다)
if (params.get('webgl') === 'fail') fieldDebug.failWebgl = true
// float=0: 부동소수 렌더 타깃이 없는 기기처럼 군다 (모래알 쓸기 자국 없이)
if (params.get('float') === '0') fieldDebug.noFloat = true
// gpu=1: WebGL 배경이 프레임마다 GPU에서 쓴 시간을 모은다 (window.fieldGpu)
if (params.get('gpu') === '1') {
  fieldDebug.gpu = []
  Object.assign(window, { fieldGpu: fieldDebug })
}
// capture=1: 배경 픽셀을 읽는 확인 도구를 켠다 (window.fieldLoupe, window.fieldRead)
if (params.get('capture') === '1') {
  fieldDebug.preserve = true
  const stage = () => document.querySelector<HTMLElement>('[data-demo-stage] > div')!
  Object.assign(window, {
    fieldLoupe: (x: number, y: number, w: number, h: number, scale: number) =>
      showLoupe(stage(), x, y, w, h, scale),
    fieldRead: (x: number, y: number, w: number, h: number) => readComposite(stage(), x, y, w, h),
    fieldLuminance: () => fieldLuminance(stage()),
  })
}
for (const key of ['shadow', 'highlight', 'blur', 'ground'] as const) {
  const value = Number(params.get(key))
  if (params.has(key) && Number.isFinite(value)) tuneSand({ [key]: value })
}

const bar: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: 8,
  padding: '8px 12px',
  borderBottom: '1px solid var(--color-border-subtle)',
  font: 'var(--text-ui-label)',
}

/** 별 무리의 포인터 중력을 화면을 보며 고르는 조절판. 값은 바로 반영된다 */
// oxlint-disable-next-line react/only-export-components -- 진입 파일이라 내보내는 것이 없다
function GravityPanel() {
  const [values, setValues] = useState({ ...gravityTuning })
  const [pull, setPull] = useState('-')
  useEffect(() => {
    const timer = window.setInterval(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('canvas[data-pull]')
      setPull(canvas?.dataset.pull ?? '-')
    }, 200)
    return () => window.clearInterval(timer)
  }, [])
  const set = (
    key: 'strength' | 'radius' | 'maxOffset' | 'spring' | 'pullSpeed' | 'clusterPull',
    value: number,
  ) => {
    if (key === 'spring') setGravitySpring(value)
    setValues(key === 'spring' ? { ...gravityTuning } : tuneGravity({ [key]: value }))
  }
  const reset = () => {
    setValues(tuneGravity(GRAVITY_DEFAULTS))
  }
  const rows: {
    key: 'strength' | 'radius' | 'maxOffset' | 'spring' | 'pullSpeed' | 'clusterPull'
    label: string
    min: number
    max: number
    step: number
    unit: string
  }[] = [
    { key: 'strength', label: '끌림 세기', min: 0, max: 240, step: 2, unit: '' },
    { key: 'radius', label: '끌림 반경', min: 40, max: 480, step: 10, unit: 'px' },
    { key: 'maxOffset', label: '최대 이동', min: 4, max: 120, step: 2, unit: 'px' },
    { key: 'clusterPull', label: '주제 주변 끌림', min: 0, max: 3, step: 0.1, unit: '배' },
    { key: 'pullSpeed', label: '끌려오는 빠르기', min: 1, max: 8, step: 0.5, unit: '' },
    { key: 'spring', label: '복귀 빠르기', min: 0.3, max: 12, step: 0.1, unit: '' },
  ]
  return (
    <div
      style={{
        position: 'absolute',
        left: 12,
        bottom: 12,
        zIndex: 2,
        display: 'grid',
        gridTemplateColumns: 'auto 160px 56px',
        alignItems: 'center',
        gap: '6px 10px',
        padding: '10px 12px',
        borderRadius: 10,
        background: 'color-mix(in srgb, var(--color-surface-raised) 88%, transparent)',
        border: '1px solid var(--color-border-subtle)',
        font: 'var(--text-ui-caption)',
        color: 'var(--color-ink)',
      }}
    >
      <strong style={{ gridColumn: '1 / -1' }}>별 무리 포인터 중력</strong>
      {rows.map((row) => (
        <label key={row.key} style={{ display: 'contents' }}>
          <span>{row.label}</span>
          <input
            type="range"
            min={row.min}
            max={row.max}
            step={row.step}
            value={values[row.key]}
            onChange={(e) => set(row.key, Number(e.target.value))}
          />
          <span style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
            {values[row.key]}
            {row.unit}
          </span>
        </label>
      ))}
      <span style={{ gridColumn: '1 / 3', color: 'var(--color-ink-muted)' }}>
        지금 가장 많이 끌린 거리 {pull}px
      </span>
      <button type="button" onClick={reset}>
        기본값
      </button>
    </div>
  )
}

/** 모래알의 그림자·하이라이트 세기를 화면을 보며 고르는 조절판. 값은 다음 프레임에 반영된다 */
// oxlint-disable-next-line react/only-export-components -- 진입 파일이라 내보내는 것이 없다
function SandPanel() {
  const [values, setValues] = useState({ ...sandTuning })
  const rows: {
    key: keyof typeof sandTuning
    label: string
    min: number
    max: number
    step: number
  }[] = [
    { key: 'shadow', label: '그림자', min: 0, max: 0.3, step: 0.01 },
    { key: 'ground', label: '접지 그림자', min: 0, max: 0.3, step: 0.01 },
    { key: 'highlight', label: '하이라이트', min: 0, max: 1, step: 0.05 },
    { key: 'blur', label: '초점 흐림', min: 0, max: 0.12, step: 0.005 },
  ]
  return (
    <div
      style={{
        position: 'absolute',
        left: 12,
        bottom: 12,
        zIndex: 2,
        display: 'grid',
        gridTemplateColumns: 'auto 160px 56px',
        alignItems: 'center',
        gap: '6px 10px',
        padding: '10px 12px',
        borderRadius: 10,
        background: 'color-mix(in srgb, var(--color-surface-raised) 88%, transparent)',
        border: '1px solid var(--color-border-subtle)',
        font: 'var(--text-ui-caption)',
        color: 'var(--color-ink)',
      }}
    >
      <strong style={{ gridColumn: '1 / -1' }}>모래알 외형</strong>
      {rows.map((row) => (
        <label key={row.key} style={{ display: 'contents' }}>
          <span>{row.label}</span>
          <input
            type="range"
            min={row.min}
            max={row.max}
            step={row.step}
            value={values[row.key]}
            onChange={(e) => setValues(tuneSand({ [row.key]: Number(e.target.value) }))}
          />
          <span style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
            {values[row.key]}
          </span>
        </label>
      ))}
      <button
        type="button"
        style={{ gridColumn: '3' }}
        onClick={() => setValues(tuneSand(SAND_DEFAULTS))}
      >
        기본값
      </button>
    </div>
  )
}

// oxlint-disable-next-line react/only-export-components -- 진입 파일이라 내보내는 것이 없다
function Demo() {
  const { theme } = useTheme()
  const [variant, setVariant] = useState<VariantKey>(pick('variant', VARIANTS, 'example'))
  const [seen, setSeen] = useState<SeenKey>(pick('seen', SEEN, 'none'))
  const [confusedOnly, setConfusedOnly] = useState(params.get('confused') === '1')
  const [reduced, setReduced] = useState(params.get('motion') === 'reduce')
  const [stars, setStars] = useState(params.get('stars') === '1')
  const [sand, setSand] = useState(params.get('sand') === '1')
  const [selection, setSelection] = useState<BridgeSelection>(null)
  const [run, setRun] = useState(0)
  const [stats, setStats] = useState('')
  const stage = useRef<HTMLDivElement>(null)
  const handle = useRef<BridgeCanvasHandle>(null)
  const bare = params.get('bare') === '1'

  const graph = useMemo(() => VARIANTS[variant].graph(), [variant])
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => {
    const want = params.get('expand')
    if (!want) return new Set()
    const ids = VARIANTS[variant].graph().topics.map((t) => t.id)
    return new Set(want === 'all' ? ids : want.split(',').map((i) => ids[Number(i)] ?? ''))
  })
  const model = useMemo(() => {
    const chosen = VARIANTS[variant] as { slots?: readonly number[] }
    const slots = chosen.slots
    const keys = new Map<string, TopicColorKey>(
      graph.topics
        .slice(0, TOPIC_SLOTS)
        .map((t, i) => [t.id, `topic-${slots?.[i] ?? i + 1}` as TopicColorKey]),
    )
    return confusedOnly
      ? confusedOnlyModel(graph, keys, expanded)
      : buildBridgeModel(graph, keys, expanded)
  }, [graph, confusedOnly, variant, expanded])
  const onSelect = (next: BridgeSelection) => {
    if (next?.kind === 'topic' && model.nodes.find((n) => n.id === next.id)?.expandable) {
      setExpanded((prev) => {
        const out = new Set(prev)
        if (out.has(next.id)) out.delete(next.id)
        else out.add(next.id)
        return out
      })
    }
    setSelection(next)
  }

  // 주소로 처음 선택을 정한다 (캡처용)
  const preselect = useRef(params.get('select'))
  useEffect(() => {
    const want = preselect.current
    preselect.current = null
    if (want === 'link' && model.links[0]) setSelection({ kind: 'link', id: model.links[0].id })
    if (want === 'topic' && model.nodes[0]) setSelection({ kind: 'topic', id: model.nodes[0].id })
  }, [model])

  useEffect(() => {
    const timer = window.setInterval(() => {
      const root = stage.current?.firstElementChild as HTMLElement | null
      if (!root) return
      const { loop = '-', fps = '-', drawMs = '-' } = root.dataset
      setStats(`루프 ${loop} · ${fps} fps · 프레임당 ${drawMs} ms`)
    }, 500)
    return () => window.clearInterval(timer)
  }, [])

  // 캡처·측정 스크립트가 읽는다
  useEffect(() => {
    document.body.dataset.selection = selection ? `${selection.kind}:${selection.id}` : ''
  }, [selection])

  const replay = () => {
    setSelection(null)
    setRun((n) => n + 1)
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100dvh' }}>
      {!bare && (
        <div style={bar}>
          <select
            value={variant}
            onChange={(e) => {
              setVariant(e.target.value as VariantKey)
              replay()
            }}
          >
            {Object.entries(VARIANTS).map(([key, v]) => (
              <option key={key} value={key}>
                {v.label}
              </option>
            ))}
          </select>
          <select
            value={seen}
            onChange={(e) => {
              setSeen(e.target.value as SeenKey)
              replay()
            }}
          >
            {Object.entries(SEEN).map(([key, v]) => (
              <option key={key} value={key}>
                {v.label}
              </option>
            ))}
          </select>
          <button type="button" onClick={() => setThemePref(theme === 'dark' ? 'light' : 'dark')}>
            테마: {theme === 'dark' ? '어두움' : '밝음'}
          </button>
          <button type="button" onClick={replay}>
            다시 재생
          </button>
          <button type="button" onClick={() => setSelection(null)}>
            선택 해제
          </button>
          <label>
            <input
              type="checkbox"
              checked={confusedOnly}
              onChange={(e) => setConfusedOnly(e.target.checked)}
            />{' '}
            이해 안 됨만 보기
          </label>
          <label>
            <input
              type="checkbox"
              checked={reduced}
              onChange={(e) => {
                setReduced(e.target.checked)
                overrideReducedMotion(e.target.checked ? true : null)
              }}
            />{' '}
            움직임 줄이기
          </label>
          <label>
            <input type="checkbox" checked={stars} onChange={(e) => setStars(e.target.checked)} />{' '}
            별 무리
          </label>
          <label>
            <input type="checkbox" checked={sand} onChange={(e) => setSand(e.target.checked)} />{' '}
            모래알
          </label>
          <button type="button" onClick={() => handle.current?.zoomBy(1.3)}>
            +
          </button>
          <button type="button" onClick={() => handle.current?.zoomBy(1 / 1.3)}>
            −
          </button>
          <button type="button" onClick={() => handle.current?.resetView()}>
            처음 보기
          </button>
          <span style={{ flexBasis: '100%', color: 'var(--color-ink-muted)' }}>
            선택: {selection ? `${selection.kind} ${selection.id.slice(0, 18)}` : '없음'} · {stats}
          </span>
        </div>
      )}
      <div ref={stage} data-demo-stage style={{ flex: 1, minHeight: 0, position: 'relative' }}>
        <BridgeCanvas
          key={`${variant}:${seen}:${run}`}
          ref={handle}
          model={model}
          selection={selection}
          onSelect={onSelect}
          onZoomExpand={(action, id) =>
            setExpanded(action === 'open' && id ? new Set([id]) : new Set())
          }
          seenAt={SEEN[seen].value}
          starfield={stars}
          sand={sand}
          seed="demo-user"
        />
        {stars && theme === 'dark' && !bare && <GravityPanel />}
        {sand && theme === 'light' && !bare && <SandPanel />}
      </div>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Demo />
  </StrictMode>,
)
