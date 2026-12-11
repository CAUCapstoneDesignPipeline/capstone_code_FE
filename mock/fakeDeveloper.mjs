// @ts-check
// Issue #50: 실사용자·노트 원문을 포함하지 않는 개발자 조회 전용 fixture.
// docs main 9c6cb86의 DeveloperAnalysisJob* 계약. --developer-demo / --developer-empty 전용.
// analogy(--analogy)면 끝난 작업 대부분에 비슷한 개념 추천 흐름의 실행 기록(DeveloperAnalysisJob.analogy)과 AI 단계를 붙인다 (fakeAnalogy.mjs).
// linkCards(--link-cards)면 게시한 작업 대부분에 연결형 카드 실행 기록(DeveloperAnalysisJob.link)을 붙인다.
// docs #106(9362a9f): noteId 필터, noteTitle·cards(개발 사용자 자신의 노트일 때만), 실행의 queuedAt·startedAt·finishedAt.
//   작업 셋 중 하나(번호 % 3 === 0)가 개발 사용자의 노트다. 나머지는 noteTitle이 null이고 cards가 없다.
//   맨 앞 작업은 서버를 켠 때부터 시간이 흐르며 진행한다: 분석 중(약 12초) → 게시 → 비슷한 개념·연결형 실행(약 1분) → 모두 끝남.
//   대시보드의 자동 갱신과 멈춤을 이 작업으로 본다. 다시 보려면 서버를 다시 켠다.

import { demoAnalogyRun } from './fakeAnalogy.mjs'

const DEV_USER = { id: '00000000-0000-4000-8000-000000000001', email: 'dev@capstone.local' }
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const TITLES = [
  '재시도 정책',
  '메시지 큐',
  '가상 메모리',
  'CPU 스케줄링',
  '버퍼 풀 교체',
  'ARP와 주소 캐시',
]
const CONCLUSIONS = [
  '재시도는 멱등 키가 있을 때만 안전하게 여러 번 보낼 수 있다',
  '지수 백오프는 몰린 요청을 시간에 흩어 실패한 서버가 회복할 틈을 준다',
  '큐 깊이는 처리량이 아니라 대기 시간을 늘린다',
  '교체 정책은 다음에 쓸 것을 맞히는 문제로 바꿔 볼 수 있다',
]
const iso = (/** @type {number} */ ms) => new Date(ms).toISOString()

/**
 * 연결형 카드 실행 기록의 끝난 모양들. calls는 시작부터의 밀리초다
 * @type {{ status: string, reason: string | null, sentences: number, candidates: number, useful: number,
 *   calls: number[], cards: number, held: number, known: number, heldReasons: Record<string, number>,
 *   tokens: boolean, ms: number }[]}
 */
const LINK_SHAPES = [
  {
    status: 'completed',
    reason: null,
    sentences: 64,
    candidates: 60,
    useful: 10,
    calls: [17_000, 33_000],
    cards: 2,
    held: 0,
    known: 0,
    heldReasons: {},
    tokens: true,
    ms: 45_000,
  },
  {
    status: 'partial',
    reason: 'DAILY_LIMIT',
    sentences: 41,
    candidates: 38,
    useful: 6,
    calls: [12_000],
    cards: 1,
    held: 0,
    known: 0,
    heldReasons: {},
    tokens: true,
    ms: 20_000,
  },
  {
    status: 'failed',
    reason: 'AI_UNAVAILABLE',
    sentences: 52,
    candidates: 60,
    useful: 0,
    calls: [],
    cards: 0,
    held: 0,
    known: 0,
    heldReasons: {},
    tokens: false,
    ms: 9_000,
  },
  {
    status: 'completed',
    reason: null,
    sentences: 30,
    candidates: 27,
    useful: 4,
    calls: [9_000, 21_000, 30_000],
    cards: 0,
    held: 2,
    known: 1,
    heldReasons: { WEAK_EVIDENCE: 1, OFF_TOPIC: 1 },
    tokens: true,
    ms: 36_000,
  },
  {
    status: 'skipped',
    reason: 'NO_CANDIDATES',
    sentences: 12,
    candidates: 0,
    useful: 0,
    calls: [],
    cards: 0,
    held: 0,
    known: 0,
    heldReasons: {},
    tokens: false,
    ms: 0,
  },
]

/**
 * 연결형 실행 기록. queuedMs는 줄에 들어간 때, now까지 지난 만큼만 진행한 모양을 준다
 * @param {(typeof LINK_SHAPES)[number]} shape @param {number} queuedMs @param {number} [now]
 */
function linkRun(shape, queuedMs, now = Infinity) {
  const startMs = queuedMs + 2_000
  const endMs = startMs + shape.ms
  const started = shape.status !== 'skipped' && now >= startMs
  const finished = now >= endMs
  const calls = shape.calls.map((c) => startMs + c).filter((t) => t <= now)
  const share = (/** @type {number} */ n) =>
    finished ? n : Math.floor((n * calls.length) / Math.max(1, shape.calls.length))
  return {
    status: finished ? shape.status : started ? 'running' : 'queued',
    reason: finished ? shape.reason : null,
    queuedAt: iso(queuedMs),
    startedAt: started ? iso(startMs) : null,
    finishedAt: finished ? iso(shape.status === 'skipped' ? queuedMs + 300 : endMs) : null,
    sentences: started || finished ? shape.sentences : 0,
    candidates: started || finished ? shape.candidates : 0,
    useful: started || finished ? shape.useful : 0,
    attempts: calls.length,
    cards: share(shape.cards),
    held: share(shape.held),
    known: share(shape.known),
    heldReasons: finished ? shape.heldReasons : {},
    ...(finished && shape.tokens && { inputTokens: 16_038, outputTokens: 2_100 }),
    calls: calls.map(iso),
  }
}

/**
 * @param {boolean} [empty]
 * @param {boolean} [analogy]
 * @param {boolean} [linkCards]
 */
export function createDeveloperDemo(empty = false, analogy = false, linkCards = false) {
  const now = Date.now()
  const id = (/** @type {number} */ n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
  /** @type {('pending' | 'running' | 'succeeded' | 'failed')[]} */
  const statuses = ['running', 'succeeded', 'failed', 'succeeded', 'pending', 'failed', 'succeeded']
  /** @param {number} i */
  const owner = (i) =>
    i % 3 === 0
      ? DEV_USER
      : { id: id(100 + (i % 3)), email: i % 3 === 1 ? null : `fixture-${i % 3}@example.test` }

  /**
   * 작업 하나. 맨 앞 작업(live)은 at까지 지난 만큼만 진행한 모양이다
   * @param {number} i @param {number} [at]
   */
  function makeJob(i, at = Infinity) {
    const live = i === 0
    const own = i % 3 === 0
    const createdMs = live ? now - 5_000 : now - (i + 1) * 600_000
    const startMs = createdMs + 1_000
    const durationFull = live ? 17_000 : (i + 1) * 1200
    /** @type {'pending' | 'running' | 'succeeded' | 'failed'} */
    const status = live ? (at >= startMs + durationFull ? 'succeeded' : 'running') : statuses[i % 7]
    const finished = status === 'succeeded' || status === 'failed'
    const durationMs = finished ? durationFull : null
    const finishedMs = durationMs === null ? null : startMs + durationMs
    const createdAt = iso(createdMs)
    // 게시 뒤의 실행은 게시한 때 줄에 들어간다. 대기·분석 중 작업은 아직 없다
    const run = analogy && finished ? demoAnalogyRun(live ? 0 : i, status, createdAt) : null
    /** @type {any} */
    let analogyRun = null
    if (run?.analogy && finishedMs !== null) {
      const a = run.analogy
      const queuedMs = finishedMs
      const aStart = queuedMs + 1_500
      const aEnd = a.status === 'skipped' ? queuedMs + 200 : aStart + (live ? 15_000 : a.durationMs)
      const aDone = at >= aEnd
      analogyRun = {
        ...a,
        ...(!aDone && {
          status: at >= aStart && a.status !== 'skipped' ? 'running' : 'queued',
          reason: null,
          queries: 0,
          candidates: 0,
          attempts: 0,
          cards: 0,
          durationMs: 0,
          inputTokens: undefined,
          outputTokens: undefined,
          feedback: { understood: 0, known: 0, confused: 0 },
        }),
        ...(live && aDone && { durationMs: 15_000 }),
        queuedAt: iso(queuedMs),
        startedAt: a.status !== 'skipped' && at >= aStart ? iso(aStart) : null,
        finishedAt: aDone ? iso(aEnd) : null,
      }
    }
    const linkRecord =
      linkCards && status === 'succeeded' && finishedMs !== null && (live || i % 6 !== 5)
        ? linkRun(live ? LINK_SHAPES[0] : LINK_SHAPES[i % LINK_SHAPES.length], finishedMs, at)
        : null
    const analogyStages = (run?.stages ?? []).map((s) => ({
      ...s,
      createdAt: analogyRun?.startedAt ?? s.createdAt,
      ...(analogyRun && !analogyRun.finishedAt && { completed: false, durationMs: 0 }),
    }))
    const factsMs = Math.round(durationFull * 0.4)
    const factsDone = finished || at >= startMs + factsMs
    const stages =
      status === 'pending'
        ? []
        : [
            {
              stageKey: 'facts:fixture-a',
              operation: 'FACTS',
              attempts: 1,
              durationMs: factsDone ? factsMs : 0,
              completed: factsDone,
              createdAt: iso(startMs),
            },
            ...(factsDone
              ? [
                  {
                    stageKey: 'derive:fixture',
                    operation: 'DERIVE',
                    attempts: status === 'failed' ? 3 : 1,
                    durationMs: status === 'succeeded' ? durationFull - factsMs : 0,
                    completed: status === 'succeeded',
                    createdAt: iso(startMs + factsMs),
                  },
                ]
              : []),
            ...analogyStages,
          ]
    /** @type {{ kind: string, otherNoteTitle: string | null, conclusion: string, createdAt: string }[]} */
    const cards = []
    if (own && status === 'succeeded' && finishedMs !== null) {
      for (let c = 0; c < 3; c++)
        cards.push({
          kind: 'conclusion',
          otherNoteTitle: c === 2 ? null : TITLES[(i + c + 1) % TITLES.length],
          conclusion: CONCLUSIONS[(i + c) % CONCLUSIONS.length],
          createdAt: iso(finishedMs),
        })
      if (analogyRun?.finishedAt)
        for (let c = 0; c < analogyRun.cards; c++)
          cards.push({
            kind: 'analogy',
            otherNoteTitle: TITLES[(i + c + 2) % TITLES.length],
            conclusion: CONCLUSIONS[(i + c + 3) % CONCLUSIONS.length],
            createdAt: analogyRun.finishedAt,
          })
      if (linkRecord)
        linkRecord.calls.slice(0, linkRecord.cards).forEach((callAt, c) =>
          cards.push({
            kind: 'link',
            otherNoteTitle: TITLES[(i + c + 1) % TITLES.length],
            conclusion: CONCLUSIONS[(i + c + 1) % CONCLUSIONS.length],
            createdAt: callAt,
          }),
        )
    }
    return {
      id: id(i + 1),
      user: owner(i),
      noteId: id(1000 + i),
      noteTitle: own ? TITLES[(i / 3) % TITLES.length] : null,
      noteVersion: i % 8,
      status,
      lifecycleState: status === 'pending' ? 'queued' : status,
      failureCode: status === 'failed' ? 'INVALID_RESPONSE' : null,
      attempt: status === 'pending' ? 0 : 1,
      createdAt,
      startedAt: status === 'pending' ? null : iso(startMs),
      finishedAt: finishedMs === null ? null : iso(finishedMs),
      durationMs,
      extractor: 'developer-demo-1',
      deadline: iso(createdMs + 120_000),
      stages,
      inputs: [
        { noteId: id(1000 + i), factsCacheHit: false },
        { noteId: id(2000 + i), factsCacheHit: null },
        { noteId: id(3000 + i), factsCacheHit: true },
      ],
      results: {
        total: status === 'succeeded' ? 4 : 0,
        recommendable: status === 'succeeded' ? 3 : 0,
        // 같은 카드의 여러 피드백 이벤트도 포함하므로 합이 추천 수보다 클 수 있다.
        feedback: {
          understood: status === 'succeeded' ? 2 : 0,
          known: 0,
          confused: status === 'succeeded' ? 3 : 0,
        },
      },
      ...(analogyRun && { analogy: analogyRun }),
      ...(linkRecord && { link: linkRecord }),
      ...(own && { cards }),
    }
  }

  const count = empty ? 0 : 56
  // 맨 앞 작업만 요청마다 다시 만든다(시간이 흐르며 진행한다)
  const fixed = Array.from({ length: count }, (_, i) => (i === 0 ? null : makeJob(i)))
  const jobs = () => fixed.map((j, i) => j ?? makeJob(i, Date.now()))
  return {
    /** @param {URLSearchParams} params */
    list(params) {
      const status = params.get('status')
      if (status !== null && !statuses.some((s) => s === status)) return { field: 'status' }
      const dates = { from: params.get('from'), to: params.get('to') }
      for (const [field, value] of Object.entries(dates))
        if (
          value !== null &&
          (!/^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/i.test(value) ||
            !Number.isFinite(Date.parse(value)))
        )
          return { field }
      if (dates.from && dates.to && Date.parse(dates.from) >= Date.parse(dates.to))
        return { field: 'to' }
      const rawLimit = params.get('limit') ?? '50'
      const limit = Number(rawLimit)
      if (!/^\d+$/.test(rawLimit) || !Number.isInteger(limit) || limit < 1 || limit > 100)
        return { field: 'limit' }
      const noteId = params.get('noteId')
      if (noteId !== null && !UUID_RE.test(noteId)) return { field: 'noteId' }
      const page = jobs()
        .filter(
          (j) =>
            (!status || j.status === status) &&
            (!noteId || j.noteId === noteId.toLowerCase()) &&
            (!dates.from || Date.parse(j.createdAt) >= Date.parse(dates.from)) &&
            (!dates.to || Date.parse(j.createdAt) < Date.parse(dates.to)),
        )
        .slice(0, limit)
      return {
        jobs: page.map(
          ({
            extractor: _extractor,
            deadline: _deadline,
            stages: _stages,
            inputs: _inputs,
            results: _results,
            analogy: _analogy,
            link: _link,
            cards: _cards,
            ...summary
          }) => summary,
        ),
      }
    },
    /** @param {string} jobId */
    get(jobId) {
      return jobs().find((j) => j.id === jobId)
    },
  }
}
