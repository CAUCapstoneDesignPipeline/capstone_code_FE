// @ts-check
import { createHash } from 'node:crypto'
// 전체 그래프 v2(GET /graph/bridges, 계약 BridgeGraph)와 기능 플래그(GET /features, 개발자 플래그 API)의 가짜 데이터.
// `npm run mock -- --graph-v2-demo [변형]`일 때만 쓴다. 응답 모양은 src/api/bridges.ts·src/api/features.ts를 따른다.
//
// 기본 데이터는 src/features/graph/bridgeFixture.ts(docs `api/fixtures/graph-v2/bridges.example.json`)와 같은 내용이다.
// 다만 주제·노트는 저장소(사이드바)에 실제로 만들고 그 id를 쓴다. 그래야 사이드바 순서·주제 색·근거 누르기가 실제처럼 동작한다.
// 그래서 id(추천 id 제외)와 noteVersion은 예시와 다르다. 근거 문장은 노트 본문에 들어 있고 offset은 그 위치다.
//
// 응답은 요청마다 저장소에서 다시 만든다. 사이드바에서 노트를 다른 주제로 옮기거나 주제를 지우면
// 연결의 주제(근거 노트가 지금 속한 최상위 주제)와 수가 따라 바뀐다. 근거 문장을 지우면 그 연결은 근거 소실(evidenceLost)로
// 남고, 근거 노트를 지우면 빠지고 summary.evidenceLost로만 센다.
// 고정 연결 말고도 답 대기 추천(확인 전 연결)을 추천 흉내(fakeRecommend.mjs)에 등록한다. 앱에서 카드에 답하면
// 그 추천은 pending에서 빠지고 답한 종류의 연결이 된다. 앱에서 분석해 만든 추천도 같다.
//
// 변형 (화면 확인용):
//   default  예시 응답과 같은 데이터 (주제 8개, 연결 13개, 미분류 연결 1개)
//   empty    연결 0개, 확인 전 연결 0개 (주제만 있다. 빈 상태 문구)
//   pending  답한 연결 0개, 확인 전 연결만 (점선과 "점선을 눌러 연결을 확인해 보세요")
//   one      연결 1개 (들어올 때의 애니메이션이 선 하나일 때)
//   single   주제 1개 (주제 안 연결만 있다)
//   many     주제 12개, 연결 46개 (원 위 노드 겹침, 굵은 선, 성능)
//   notes    예시 응답에 운영체제 노트 12개의 연결을 더한다 (노트 단계: 한 주제에 이어진 노트가 열 개를 넘을 때)
// 기능 플래그 graph_v2는 메모리에 두고 처음에는 꺼져 있다. PUT /developer/features/graph_v2로 켠다.

/**
 * @typedef {{ name: string, noteCount: number }} DemoTopic noteCount만큼 노트가 되도록 빈 노트를 채운다
 * @typedef {{ key: string, title: string, topic: string | null }} DemoNote topic은 최상위 주제 이름 (null이면 미분류)
 * @typedef {{ note: string, quote: string }} DemoSide
 * @typedef {{ id: string, revision: number, status: 'understood' | 'confused' | 'known', answeredAt: string, conclusion: string,
 *   relatedKeywords: string[], a: DemoSide, b: DemoSide, externalKnowledge: { summary: string, sourceUrl: string } | null }} DemoBridge
 * @typedef {{ topics: DemoTopic[], unassignedNoteCount?: number, notes: DemoNote[], bridges: DemoBridge[], known: number, evidenceLost: number,
 *   pending?: number, sides?: DemoBridge[] }} DemoSet known·evidenceLost는 만들 알고 있던 내용·근거 소실 연결 수,
 *   pending은 등록할 답 대기 추천 수, sides는 근거 문장을 고를 연결 (없으면 bridges)
 * @typedef {{ id: string, parentId: string | null, name: string }} StoreTopic
 * @typedef {{ id: string, topicId: string | null, title: string, body: string, version: number }} StoreNote
 * @typedef {{
 *   listTopics: () => { topics: StoreTopic[] },
 *   createTopic: (input: unknown) => { id: string },
 *   listNotes: (params: URLSearchParams) => { notes: { id: string, topicId: string | null, title: string }[] },
 *   createNote: (input: unknown) => { id: string },
 *   updateNote: (id: string, input: unknown) => unknown,
 *   getNote: (id: string) => StoreNote,
 *   registerRecommendation?: (card: any, action?: string | null) => void,
 *   answeredRecommendations?: () => { card: any, action: string, answeredAt: string, intact: boolean, exists: boolean }[],
 *   listRecommendations?: () => { recommendations: any[] },
 * }} BridgeStore server.mjs createStore 중 여기서 쓰는 것
 */

export const GRAPH_V2_VARIANTS = /** @type {const} */ ([
  'default',
  'empty',
  'pending',
  'one',
  'single',
  'many',
  'notes',
])
/** @typedef {(typeof GRAPH_V2_VARIANTS)[number]} GraphV2Variant */

const UNASSIGNED = { id: 'none', name: '미분류' }

/** 데모 연결·추천의 고정 id (UUID 모양). 같은 글이면 늘 같은 id다 @param {string} text */
function demoId(text) {
  const h = createHash('sha1').update(text).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`
}
/**
 * 기능 플래그 (key 순). graph_v2_starfield는 v2의 다크 모드 3D 별 무리 배경, graph_v2_sand는 라이트 모드 모래알 배경이다
 * (graph_v2와 따로 켜고 끈다)
 */
const FEATURE_KEYS = ['graph_v2', 'graph_v2_sand', 'graph_v2_starfield']

/** @param {GraphV2Variant} variant @returns {DemoSet} */
export function demoSet(variant) {
  switch (variant) {
    case 'empty':
      return { ...FIXTURE_SET, bridges: [], known: 0, evidenceLost: 0, pending: 0 }
    case 'pending':
      return {
        ...FIXTURE_SET,
        bridges: [],
        known: 0,
        evidenceLost: 0,
        pending: 7,
        sides: FIXTURE_SET.bridges,
      }
    case 'one':
      return {
        ...FIXTURE_SET,
        bridges: FIXTURE_SET.bridges.slice(0, 1),
        known: 0,
        evidenceLost: 0,
        pending: 2,
        sides: FIXTURE_SET.bridges,
      }
    case 'single':
      return SINGLE_SET
    case 'many':
      return MANY_SET
    case 'notes':
      return notesSet()
    default:
      return FIXTURE_SET
  }
}

/**
 * 데모 주제·노트를 저장소에 만들고, 연결 조회와 기능 플래그를 답하는 객체를 돌려준다.
 * 같은 이름의 최상위 주제나 같은 주제 안의 같은 제목 노트가 이미 있으면 그것을 쓴다.
 * analogy는 --analogy나 --link-cards일 때만 있다(둘 가운데 하나라도 켜져 있으면 on). 켜져 있으면 모든 연결에 kind를,
 * 비슷한 개념 연결에는 analogy, 연결형 카드의 연결에는 link도 준다 (없으면 응답이 이전과 같다)
 * @param {BridgeStore} store @param {GraphV2Variant} [variant] @param {() => string} [now] @param {{ on: () => boolean } | null} [analogy]
 */
export function seedBridgesDemo(
  store,
  variant = 'default',
  now = () => new Date().toISOString(),
  analogy = null,
) {
  const set = demoSet(variant)

  /** @param {string} name */
  const rootId = (name) => {
    const found = store.listTopics().topics.find((t) => t.parentId === null && t.name === name)
    return found ? found.id : store.createTopic({ name, parentId: null }).id
  }
  /** @type {Map<string, string>} 주제 이름 → id */
  const topicIds = new Map(set.topics.map((t) => [t.name, rootId(t.name)]))

  // 노트마다 들어갈 근거 문장 (같은 문장은 한 번만)
  /** @type {Map<string, string[]>} */
  const quotesOf = new Map()
  for (const b of set.sides ?? set.bridges)
    for (const side of [b.a, b.b]) {
      const list = quotesOf.get(side.note) ?? []
      if (!list.includes(side.quote)) list.push(side.quote)
      quotesOf.set(side.note, list)
    }

  /** @param {string | null} topicId @param {string} title @param {string} body */
  const ensureNote = (topicId, title, body) => {
    const params = new URLSearchParams({ topicId: topicId ?? 'none' })
    const existing = store
      .listNotes(params)
      .notes.find((n) => n.title === title && n.topicId === topicId)
    if (!existing) return store.createNote({ title, topicId, body }).id
    // 이미 있는 노트에는 근거 문장이 본문에 있도록 덧붙인다
    const note = store.getNote(existing.id)
    const missing = body.split('\n\n').filter((line) => !note.body.includes(line))
    if (missing.length)
      store.updateNote(note.id, {
        title: note.title,
        topicId: note.topicId,
        body: `${note.body}\n\n${missing.join('\n\n')}`,
        version: note.version,
      })
    return note.id
  }

  /** @type {Map<string, string>} 노트 key → 저장소 노트 id */
  const noteIds = new Map()
  for (const n of set.notes) {
    const topicId = n.topic === null ? null : (topicIds.get(n.topic) ?? rootId(n.topic))
    const body = (quotesOf.get(n.key) ?? []).join('\n\n') || `${n.title}에 대한 메모.`
    noteIds.set(n.key, ensureNote(topicId, n.title, body))
  }
  // 노드 크기(노트 수)가 예시와 같도록 빈 노트를 채운다
  /** @param {string | null} topicName @param {number} want */
  const fill = (topicName, want) => {
    const topicId = topicName === null ? null : (topicIds.get(topicName) ?? null)
    const have = set.notes.filter((n) => n.topic === topicName).length
    for (let i = have + 1; i <= want; i++)
      ensureNote(topicId, `${topicName ?? '미분류'} 메모 ${i}`, '정리할 내용.')
  }
  for (const t of set.topics) fill(t.name, t.noteCount)
  if (set.unassignedNoteCount) fill(null, set.unassignedNoteCount)

  // 근거 문장 후보: 노트 key와 그 노트에 넣은 문장 (같은 문장은 한 번만)
  /** @type {DemoSide[]} */
  const sides = []
  for (const [note, quotes] of quotesOf) for (const quote of quotes) sides.push({ note, quote })
  const pairKey = (/** @type {string} */ x, /** @type {string} */ y) => [x, y].sort().join('|')
  const used = new Set(set.bridges.map((b) => pairKey(b.a.note, b.b.note)))
  /** 아직 연결이 없는 노트 쌍의 근거 문장 쌍을 차례로 n개. 쌍마다 한 번만 쓴다 @param {number} n */
  const freshPairs = (n) => {
    /** @type {[DemoSide, DemoSide][]} */
    const out = []
    for (let gap = 1; gap < sides.length && out.length < n; gap++)
      for (let i = 0; i + gap < sides.length && out.length < n; i += 2) {
        const x = sides[i]
        const y = sides[i + gap]
        if (x.note === y.note || used.has(pairKey(x.note, y.note))) continue
        used.add(pairKey(x.note, y.note))
        out.push([x, y])
      }
    return out
  }
  const titleOf = (/** @type {string} */ key) => set.notes.find((n) => n.key === key)?.title ?? key
  /** 고정 연결: 예시 연결 + 알고 있던 내용 + 근거 소실(근거 문장이 본문에 없다) */
  /** @type {(DemoBridge & { lost?: boolean })[]} */
  const fixed = [...set.bridges]
  freshPairs(set.known).forEach(([x, y], i) => {
    fixed.push({
      id: demoId(`known|${x.note}|${y.note}`),
      revision: 1,
      status: 'known',
      answeredAt: `2026-11-${String(10 + (i % 15)).padStart(2, '0')}T09:00:00Z`,
      conclusion: `'${titleOf(x.note)}'와 '${titleOf(y.note)}'는 이미 알던 내용으로 이어집니다. (가짜 서버의 예시 결론)`,
      relatedKeywords: [],
      a: x,
      b: y,
      externalKnowledge: null,
    })
  })
  freshPairs(set.evidenceLost).forEach(([x, y], i) => {
    fixed.push({
      id: demoId(`lost|${x.note}|${y.note}`),
      revision: 1,
      status: i % 2 === 0 ? 'understood' : 'confused',
      answeredAt: `2026-11-0${1 + (i % 8)}T09:00:00Z`,
      conclusion: `'${titleOf(x.note)}'의 근거 문장이 지워져 근거가 사라진 연결입니다. (가짜 서버의 예시 결론)`,
      relatedKeywords: [],
      a: { note: x.note, quote: '지운 근거 문장입니다. (가짜 서버 예시)' },
      b: y,
      externalKnowledge: null,
      lost: true,
    })
  })
  // 답 대기 추천: 추천 흉내에 등록해 GET /recommendations·답·챗봇이 그대로 동작하게 한다
  if (store.registerRecommendation) {
    for (const [x, y] of freshPairs(set.pending ?? 4)) {
      /** @param {DemoSide} side */
      const evidence = (side) => {
        const note = store.getNote(/** @type {string} */ (noteIds.get(side.note)))
        const start = Math.max(0, note.body.indexOf(side.quote))
        return {
          noteId: note.id,
          noteTitle: note.title,
          noteVersion: note.version,
          startOffset: start,
          endOffset: start + side.quote.length,
          quote: side.quote,
        }
      }
      store.registerRecommendation({
        id: demoId(`pending|${x.note}|${y.note}`),
        revision: 1,
        freshness: 'current',
        evidenceA: evidence(x),
        evidenceB: evidence(y),
        externalKnowledge: null,
        conclusion: `'${titleOf(x.note)}'에서 본 내용이 '${titleOf(y.note)}'의 내용을 새롭게 읽게 합니다. (가짜 서버의 예시 결론)`,
        relatedKeywords: [],
      })
    }
  }

  /** @type {Map<string, { enabled: boolean, updatedBy: { id: string, email: string | null } | null, updatedAt: string }>} */
  const flags = new Map(
    FEATURE_KEYS.map((key) => [key, { enabled: false, updatedBy: null, updatedAt: now() }]),
  )
  const on = (/** @type {string} */ key) => flags.get(key)?.enabled === true

  /** 노트가 지금 속한 최상위 주제 @param {Map<string, StoreTopic>} byId @param {string | null} topicId */
  const rootOf = (byId, topicId) => {
    let t = topicId === null ? undefined : byId.get(topicId)
    while (t && t.parentId !== null && byId.has(t.parentId)) t = byId.get(t.parentId)
    return t ? { id: t.id, name: t.name } : UNASSIGNED
  }

  /** 지금 저장소로 만든 응답 (계약 BridgeGraph) */
  function graph() {
    const all = store.listTopics().topics
    const byId = new Map(all.map((t) => [t.id, t]))
    const roots = all.filter((t) => t.parentId === null)
    const zero = () => ({ noteCount: 0, crossCount: 0, internalCount: 0, confusedCount: 0 })
    /** @type {Map<string, ReturnType<typeof zero>>} */
    const counts = new Map()
    for (const id of [...roots.map((t) => t.id), UNASSIGNED.id]) counts.set(id, zero())
    for (const n of store.listNotes(new URLSearchParams()).notes)
      /** @type {ReturnType<typeof zero>} */ (counts.get(rootOf(byId, n.topicId).id)).noteCount++

    let evidenceLost = 0
    /** @type {any[]} */
    const bridges = []
    /** @param {any} a @param {any} c @param {string} status */
    const tally = (a, c, status) => {
      const crossTopic = a.topic.id !== c.topic.id
      for (const topicId of crossTopic ? [a.topic.id, c.topic.id] : [a.topic.id]) {
        const count = /** @type {ReturnType<typeof zero>} */ (counts.get(topicId))
        if (crossTopic) count.crossCount++
        else count.internalCount++
        if (status === 'confused') count.confusedCount++
      }
      return crossTopic
    }
    for (const b of fixed) {
      const sides = [b.a, b.b].map((side) => {
        const id = noteIds.get(side.note)
        let note
        try {
          note = id ? store.getNote(id) : undefined
        } catch {
          note = undefined // 지운 노트
        }
        if (!note) return null
        const start = note.body.indexOf(side.quote)
        return {
          lost: start < 0,
          side: {
            topic: rootOf(byId, note.topicId),
            evidence: {
              noteId: note.id,
              noteTitle: note.title,
              noteVersion: note.version,
              startOffset: Math.max(0, start),
              endOffset: Math.max(0, start) + side.quote.length,
              quote: side.quote,
            },
          },
        }
      })
      const [a, c] = sides
      // 근거 노트가 지워지면 주제를 알 수 없어 그리지 않는다
      if (!a || !c) {
        evidenceLost++
        continue
      }
      const lost = a.lost || c.lost
      if (lost) evidenceLost++
      const crossTopic = tally(a.side, c.side, b.status)
      bridges.push({
        id: b.id,
        revision: b.revision,
        status: b.status,
        answeredAt: b.answeredAt,
        conclusion: b.conclusion,
        relatedKeywords: b.relatedKeywords,
        a: a.side,
        b: c.side,
        externalKnowledge: b.externalKnowledge,
        crossTopic,
        evidenceLost: lost,
        ...(analogy?.on() && { kind: 'conclusion' }),
      })
    }
    // 앱에서 답한 추천 (데모의 답 대기 추천, 앱에서 분석한 추천)
    for (const r of store.answeredRecommendations?.() ?? []) {
      if (!r.exists) {
        evidenceLost++
        continue
      }
      if (!r.intact) evidenceLost++
      /** @param {any} e */
      const side = (e) => ({ topic: rootOf(byId, store.getNote(e.noteId).topicId), evidence: e })
      const a = side(r.card.evidenceA)
      const c = side(r.card.evidenceB)
      const crossTopic = tally(a, c, r.action)
      bridges.push({
        id: r.card.id,
        revision: r.card.revision,
        status: r.action,
        answeredAt: r.answeredAt,
        conclusion: r.card.conclusion,
        relatedKeywords: r.card.relatedKeywords,
        a,
        b: c,
        externalKnowledge: r.card.externalKnowledge,
        crossTopic,
        evidenceLost: !r.intact,
        ...(analogy?.on() && { kind: r.card.kind ?? 'conclusion' }),
        ...(r.card.analogy && { analogy: r.card.analogy }),
        ...(r.card.link && { link: r.card.link }),
      })
    }
    bridges.sort((x, y) => y.answeredAt.localeCompare(x.answeredAt) || x.id.localeCompare(y.id))
    // 확인 전 연결: 답 대기 추천의 주제 쌍별 수 (결론은 주지 않는다)
    /** @type {Map<string, { a: { id: string, name: string }, b: { id: string, name: string }, count: number, crossTopic: boolean }>} */
    const pending = new Map()
    for (const r of store.listRecommendations?.().recommendations ?? []) {
      if (r.status !== 'pending') continue
      const [a, c] = [r.topicA, r.topicB].sort((x, y) => x.id.localeCompare(y.id))
      const key = `${a.id}~${c.id}`
      const got = pending.get(key)
      if (got) got.count++
      else pending.set(key, { a, b: c, count: 1, crossTopic: a.id !== c.id })
    }
    const pendingList = [...pending.entries()]
      .sort(([x], [y]) => x.localeCompare(y))
      .map(([, v]) => v)
    // 확인 전 연결의 노트 쌍별 수 (노트 단계에서 펼친 주제의 노트 사이에 점선을 긋는다)
    /** @type {Map<string, { a: any, b: any, count: number }>} */
    const pendingNotes = new Map()
    for (const r of store.listRecommendations?.().recommendations ?? []) {
      if (r.status !== 'pending') continue
      const [a, c] = [
        { noteId: r.evidenceA.noteId, noteTitle: r.evidenceA.noteTitle, topic: r.topicA },
        { noteId: r.evidenceB.noteId, noteTitle: r.evidenceB.noteTitle, topic: r.topicB },
      ].sort((x, y) => x.noteId.localeCompare(y.noteId))
      const key = `${a.noteId}~${c.noteId}`
      const got = pendingNotes.get(key)
      if (got) got.count++
      else pendingNotes.set(key, { a, b: c, count: 1 })
    }
    const pendingNotesList = [...pendingNotes.entries()]
      .sort(([x], [y]) => x.localeCompare(y))
      .map(([, v]) => v)
    return {
      topics: roots.map((t) => ({ id: t.id, name: t.name, ...counts.get(t.id) })),
      unassigned: counts.get(UNASSIGNED.id),
      bridges: bridges.slice(0, 500),
      pending: pendingList,
      pendingNotes: pendingNotesList,
      summary: {
        understood: bridges.filter((x) => x.status === 'understood').length,
        confused: bridges.filter((x) => x.status === 'confused').length,
        known: bridges.filter((x) => x.status === 'known').length,
        evidenceLost,
        pending: pendingList.reduce((n, x) => n + x.count, 0),
      },
    }
  }

  const feature = (/** @type {string} */ key) => ({ key, ...flags.get(key) })

  return {
    /** GET /features */
    features: () => ({
      graphV2Enabled: on('graph_v2'),
      graphV2StarfieldEnabled: on('graph_v2_starfield'),
      graphV2SandEnabled: on('graph_v2_sand'),
    }),
    /** GET /graph/bridges. 플래그 graph_v2가 꺼져 있으면 null (404) */
    bridges: () => (on('graph_v2') ? graph() : null),
    /** GET /developer/features (key 순) */
    developerFeatures: () => ({ features: FEATURE_KEYS.map(feature) }),
    /**
     * PUT /developer/features/{key}. 없는 key면 null (404), 본문이 틀리면 'invalid' (400)
     * @param {string} key @param {unknown} body @param {{ id: string, email: string | null }} user
     */
    setDeveloperFeature(key, body, user) {
      const flag = flags.get(key)
      if (!flag) return null
      const value =
        typeof body === 'object' && body !== null && !Array.isArray(body)
          ? /** @type {Record<string, unknown>} */ (body).enabled
          : undefined
      if (typeof value !== 'boolean') return 'invalid'
      flag.enabled = value
      flag.updatedBy = { id: user.id, email: user.email }
      flag.updatedAt = now()
      return feature(key)
    },
  }
}

/** @type {DemoSet} src/features/graph/bridgeFixture.ts와 같은 내용 (노트는 근거 노트 제목으로 묶었다) */
const FIXTURE_SET = {
  topics: [
    {
      name: '운영체제',
      noteCount: 8,
    },
    {
      name: '데이터베이스',
      noteCount: 6,
    },
    {
      name: '네트워크',
      noteCount: 5,
    },
    {
      name: '알고리즘·자료구조',
      noteCount: 7,
    },
    {
      name: '보안',
      noteCount: 3,
    },
    {
      name: '인공지능',
      noteCount: 4,
    },
    {
      name: '소프트웨어공학',
      noteCount: 4,
    },
    {
      name: '데이터사이언스',
      noteCount: 2,
    },
  ],
  unassignedNoteCount: 1,
  notes: [
    {
      key: 'n1',
      title: 'WAL과 버퍼 풀',
      topic: '데이터베이스',
    },
    {
      key: 'n2',
      title: '페이지 캐시',
      topic: '운영체제',
    },
    {
      key: 'n3',
      title: '페이지 교체 알고리즘',
      topic: '운영체제',
    },
    {
      key: 'n4',
      title: '버퍼 관리',
      topic: '데이터베이스',
    },
    {
      key: 'n5',
      title: '트랜잭션 격리 수준',
      topic: '데이터베이스',
    },
    {
      key: 'n6',
      title: '교착 상태',
      topic: '운영체제',
    },
    {
      key: 'n7',
      title: 'fsync와 내구성',
      topic: '운영체제',
    },
    {
      key: 'n8',
      title: 'TCP 혼잡 제어',
      topic: '네트워크',
    },
    {
      key: 'n9',
      title: '소켓 버퍼',
      topic: '운영체제',
    },
    {
      key: 'n10',
      title: 'TLS 핸드셰이크',
      topic: '네트워크',
    },
    {
      key: 'n11',
      title: '공개 키 암호',
      topic: '보안',
    },
    {
      key: 'n12',
      title: '해시 함수',
      topic: '보안',
    },
    {
      key: 'n13',
      title: '해시 테이블',
      topic: '알고리즘·자료구조',
    },
    {
      key: 'n14',
      title: 'B-트리',
      topic: '알고리즘·자료구조',
    },
    {
      key: 'n15',
      title: '인덱스',
      topic: '데이터베이스',
    },
    {
      key: 'n16',
      title: '그래프 탐색',
      topic: '알고리즘·자료구조',
    },
    {
      key: 'n17',
      title: '라우팅',
      topic: '네트워크',
    },
    {
      key: 'n18',
      title: '경사 하강법',
      topic: '인공지능',
    },
    {
      key: 'n19',
      title: '탐욕 알고리즘',
      topic: '알고리즘·자료구조',
    },
    {
      key: 'n20',
      title: '스케줄링',
      topic: '운영체제',
    },
    {
      key: 'n21',
      title: '문맥 교환',
      topic: '운영체제',
    },
    {
      key: 'n22',
      title: '정규화',
      topic: '데이터베이스',
    },
    {
      key: 'n23',
      title: '조인',
      topic: '데이터베이스',
    },
    {
      key: 'n24',
      title: 'DNS',
      topic: '네트워크',
    },
    {
      key: 'n25',
      title: '캐시 메모',
      topic: null,
    },
  ],
  bridges: [
    {
      id: '948b2995-58b4-5006-9254-78b29fabf388',
      revision: 2,
      status: 'understood',
      answeredAt: '2026-11-30T05:12:00Z',
      conclusion:
        'DB와 OS가 같은 페이지를 각자 캐시하면 메모리를 두 번 쓴다. 그래서 DB는 O_DIRECT로 OS 캐시를 건너뛴다.',
      relatedKeywords: ['버퍼 풀', '페이지 캐시', '이중 버퍼링'],
      a: {
        note: 'n1',
        quote: 'InnoDB는 버퍼 풀에 페이지를 올려 두고 변경을 먼저 로그에 쓴다.',
      },
      b: {
        note: 'n2',
        quote: '커널은 읽은 파일 블록을 페이지 캐시에 남겨 다음 읽기를 빠르게 한다.',
      },
      externalKnowledge: {
        summary:
          'InnoDB는 innodb_flush_method=O_DIRECT로 데이터 파일의 OS 캐시 사용을 피할 수 있다.',
        sourceUrl: 'https://dev.mysql.com/doc/refman/8.4/en/innodb-parameters.html',
      },
    },
    {
      id: '5d6c5659-9ebc-5825-b428-e35927b59249',
      revision: 1,
      status: 'confused',
      answeredAt: '2026-11-29T11:40:00Z',
      conclusion:
        '단순 LRU는 한 번의 큰 스캔에 오염된다. DB 버퍼 풀이 목록을 young·old로 나누는 이유다.',
      relatedKeywords: ['LRU', '버퍼 풀'],
      a: {
        note: 'n3',
        quote: 'LRU는 가장 오래 쓰이지 않은 페이지를 내보낸다.',
      },
      b: {
        note: 'n4',
        quote: '테이블 전체 스캔은 버퍼 풀의 자주 쓰는 페이지를 밀어낼 수 있다.',
      },
      externalKnowledge: null,
    },
    {
      id: 'bf8a2549-bd61-5990-be2a-fb11d32f8bb6',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-11-28T08:03:00Z',
      conclusion:
        '행 잠금도 순환 대기를 만들 수 있어 DB는 대기 그래프로 교착을 찾아 한쪽을 되돌린다.',
      relatedKeywords: ['교착 상태', '잠금'],
      a: {
        note: 'n5',
        quote: '잠금은 두 트랜잭션이 같은 행을 동시에 고치지 못하게 한다.',
      },
      b: {
        note: 'n6',
        quote: '교착 상태는 점유 대기와 순환 대기가 함께 있을 때 생긴다.',
      },
      externalKnowledge: null,
    },
    {
      id: '5692f482-0913-50cc-96d9-080402e812b3',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-11-27T02:15:00Z',
      conclusion: '커밋의 내구성은 fsync가 실제로 디스크까지 쓰는지에 달려 있다.',
      relatedKeywords: ['fsync', 'WAL'],
      a: {
        note: 'n7',
        quote: 'write는 커널 버퍼에 쓰고 돌아오며 디스크 반영은 나중에 일어난다.',
      },
      b: {
        note: 'n1',
        quote: '커밋은 로그가 디스크에 닿은 뒤에야 끝난 것으로 본다.',
      },
      externalKnowledge: {
        summary: 'PostgreSQL은 wal_sync_method로 WAL을 디스크에 밀어내는 방법을 고른다.',
        sourceUrl: 'https://www.postgresql.org/docs/current/runtime-config-wal.html',
      },
    },
    {
      id: '249c5cdc-0478-58c3-bcda-5353e11a3cc0',
      revision: 2,
      status: 'understood',
      answeredAt: '2026-11-26T13:30:00Z',
      conclusion:
        '혼잡 제어는 망을, 흐름 제어는 받는 쪽 커널 버퍼를 지킨다. 둘 중 작은 창이 보내는 양을 정한다.',
      relatedKeywords: ['혼잡 창', '수신 창'],
      a: {
        note: 'n8',
        quote: '혼잡 창은 손실이 생기면 절반으로 줄인다.',
      },
      b: {
        note: 'n9',
        quote: '수신 버퍼가 차면 커널은 창 크기를 0으로 알린다.',
      },
      externalKnowledge: null,
    },
    {
      id: 'cc3c65eb-5b5c-54f9-aa6e-aa61a73a214d',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-11-25T09:00:00Z',
      conclusion: 'TLS는 공개 키 암호로 세션 키를 나눈 뒤 빠른 대칭 키 암호로 본문을 보호한다.',
      relatedKeywords: ['TLS', '세션 키'],
      a: {
        note: 'n10',
        quote: '서버는 인증서로 자신의 공개 키를 증명한다.',
      },
      b: {
        note: 'n11',
        quote: '공개 키로 암호화한 값은 짝이 되는 개인 키로만 풀 수 있다.',
      },
      externalKnowledge: {
        summary: 'TLS 1.3은 핸드셰이크에서 (EC)DHE로 키를 합의한다.',
        sourceUrl: 'https://www.rfc-editor.org/rfc/rfc8446',
      },
    },
    {
      id: '717b6c5c-d8a7-5dbe-9c42-7990ed587c25',
      revision: 1,
      status: 'confused',
      answeredAt: '2026-11-24T16:45:00Z',
      conclusion:
        '충돌을 고를 수 있는 해시를 쓰면 공격자가 해시 테이블을 느리게 만들 수 있다(해시 플러딩).',
      relatedKeywords: ['해시 충돌', '해시 플러딩'],
      a: {
        note: 'n12',
        quote: '암호학적 해시는 같은 출력을 내는 두 입력을 찾기 어려워야 한다.',
      },
      b: {
        note: 'n13',
        quote: '해시 테이블은 충돌이 몰리면 탐색이 O(n)으로 느려진다.',
      },
      externalKnowledge: null,
    },
    {
      id: '5479c139-22fd-5ba9-a13e-8f426eb86aff',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-11-23T07:20:00Z',
      conclusion: 'B-트리의 노드 크기를 디스크 페이지에 맞추면 높이가 곧 디스크 읽기 횟수가 된다.',
      relatedKeywords: ['B-트리', '인덱스'],
      a: {
        note: 'n14',
        quote: 'B-트리는 노드 하나에 키를 많이 담아 높이를 낮춘다.',
      },
      b: {
        note: 'n15',
        quote: '인덱스 탐색 비용은 읽는 디스크 페이지 수에 비례한다.',
      },
      externalKnowledge: null,
    },
    {
      id: '7a6f0e2a-115a-53d8-9bab-942853908346',
      revision: 2,
      status: 'understood',
      answeredAt: '2026-11-22T10:10:00Z',
      conclusion: 'OSPF는 망 지도 위에서 다익스트라를 돌려 최단 경로 표를 만든다.',
      relatedKeywords: ['다익스트라', 'OSPF'],
      a: {
        note: 'n16',
        quote: '다익스트라는 가장 가까운 정점부터 거리를 확정한다.',
      },
      b: {
        note: 'n17',
        quote: '링크 상태 라우팅은 모든 라우터가 같은 망 지도를 가진다.',
      },
      externalKnowledge: null,
    },
    {
      id: '323ab5aa-1af2-550e-bc63-0be66bdb3aa1',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-11-21T04:55:00Z',
      conclusion:
        '경사 하강법은 지금 자리의 기울기만 보는 탐욕적 탐색이라 지역 최솟값에 멈출 수 있다.',
      relatedKeywords: ['경사 하강법', '지역 최솟값'],
      a: {
        note: 'n18',
        quote: '학습률이 크면 손실이 발산한다.',
      },
      b: {
        note: 'n19',
        quote: '탐욕 알고리즘은 지금 가장 좋아 보이는 선택을 한다.',
      },
      externalKnowledge: null,
    },
    {
      id: '4ed6743d-48a0-5ce9-9ec0-31511b9a879e',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-11-20T12:00:00Z',
      conclusion: '시간 조각이 짧으면 응답은 빨라지지만 문맥 교환 비용이 처리량을 깎는다.',
      relatedKeywords: ['시간 조각', '문맥 교환'],
      a: {
        note: 'n20',
        quote: '라운드 로빈은 각 프로세스에 같은 시간 조각을 준다.',
      },
      b: {
        note: 'n21',
        quote: '문맥 교환마다 레지스터와 캐시 상태를 바꾸는 비용이 든다.',
      },
      externalKnowledge: null,
    },
    {
      id: '5eb4b342-955b-56f8-928b-c2a2aac21a65',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-11-19T06:30:00Z',
      conclusion: '정규화로 줄인 중복은 읽을 때의 조인 비용으로 돌아온다.',
      relatedKeywords: ['정규화', '조인'],
      a: {
        note: 'n22',
        quote: '정규화는 같은 사실을 한 곳에만 저장한다.',
      },
      b: {
        note: 'n23',
        quote: '조인은 나뉜 테이블을 키로 다시 잇는다.',
      },
      externalKnowledge: null,
    },
    {
      id: '6312696b-62f6-5ef8-8928-2a9fabc75060',
      revision: 2,
      status: 'understood',
      answeredAt: '2026-11-18T03:05:00Z',
      conclusion: 'DNS 레코드를 바꿔도 TTL이 지나야 모든 사용자에게 닿는다.',
      relatedKeywords: ['TTL', '캐시 무효화'],
      a: {
        note: 'n24',
        quote: 'DNS 응답은 TTL 동안 캐시된다.',
      },
      b: {
        note: 'n25',
        quote: '캐시는 원본이 바뀌어도 만료 전까지 옛 값을 준다.',
      },
      externalKnowledge: null,
    },
  ],
  known: 4,
  evidenceLost: 1,
  pending: 6,
}

/** 운영체제 노트 12개가 다른 주제·같은 주제의 노트와 이어진 데이터 (variant=notes) @returns {DemoSet} */
function notesSet() {
  const titles = [
    '프로세스와 스레드',
    '스케줄링 정책',
    '가상 메모리',
    '페이지 폴트 처리',
    '세마포어',
    '뮤텍스와 조건 변수',
    '파일 시스템 저널링',
    '인터럽트 처리',
    'DMA',
    '메모리 매핑 파일',
    '커널 모드와 사용자 모드',
    '스왑 공간',
  ]
  const notes = titles.map((title, i) => ({ key: `os-${i}`, title, topic: '운영체제' }))
  const others = FIXTURE_SET.notes.filter((n) => n.topic && n.topic !== '운영체제')
  const statuses = /** @type {const} */ (['understood', 'understood', 'confused', 'understood'])
  /** @type {DemoBridge[]} */
  const extra = notes.map((n, i) => {
    const other = others[(i * 5) % others.length]
    return {
      id: demoId(`notes|${n.key}|${other.key}`),
      revision: 1,
      status: statuses[i % statuses.length],
      answeredAt: `2026-11-${String(10 + i).padStart(2, '0')}T10:00:00Z`,
      conclusion: `${n.title}과 ${other.title}은 같은 자원을 나눠 쓰는 문제로 이어진다.`,
      relatedKeywords: ['자원 공유'],
      a: { note: n.key, quote: `${n.title}은 운영체제가 자원을 나누는 방식이다.` },
      b: { note: other.key, quote: `${other.title}도 자원을 나눠 쓴다.` },
      externalKnowledge: null,
    }
  })
  // 같은 주제 안 노트 사이 연결 몇 개 (한 쌍은 두 번 이어 수를 붙인다)
  for (const [x, y, k] of [
    [0, 1, 0],
    [2, 3, 0],
    [2, 3, 1],
    [4, 5, 0],
    [9, 2, 0],
  ]) {
    extra.push({
      id: demoId(`notes-in|${x}|${y}|${k}`),
      revision: 1,
      status: /** @type {'confused' | 'understood'} */ (k === 1 ? 'confused' : 'understood'),
      answeredAt: `2026-11-${String(22 + (x % 8))}T08:0${k}:00Z`,
      conclusion: `${titles[x]}과 ${titles[y]}은 함께 볼 때 이해된다.`,
      relatedKeywords: ['운영체제'],
      a: { note: `os-${x}`, quote: `${titles[x]}은 운영체제가 자원을 나누는 방식이다.` },
      b: { note: `os-${y}`, quote: `${titles[y]}은 운영체제가 자원을 나누는 방식이다.` },
      externalKnowledge: null,
    })
  }
  return {
    ...FIXTURE_SET,
    topics: FIXTURE_SET.topics.map((t) =>
      t.name === '운영체제' ? { ...t, noteCount: t.noteCount + notes.length + 20 } : t,
    ),
    notes: [...FIXTURE_SET.notes, ...notes],
    bridges: [...FIXTURE_SET.bridges, ...extra],
  }
}

/** @type {DemoSet} 주제 1개: 운영체제 안의 연결만 있다 */
const SINGLE_SET = {
  topics: [{ name: '운영체제', noteCount: 5 }],
  notes: [
    { key: 'sched', title: '스케줄링', topic: '운영체제' },
    { key: 'ctx', title: '문맥 교환', topic: '운영체제' },
    { key: 'cache', title: '페이지 캐시', topic: '운영체제' },
    { key: 'replace', title: '페이지 교체 알고리즘', topic: '운영체제' },
  ],
  bridges: [
    {
      id: '4ed6743d-48a0-5ce9-9ec0-31511b9a879e',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-11-20T12:00:00Z',
      conclusion: '시간 조각이 짧으면 응답은 빨라지지만 문맥 교환 비용이 처리량을 깎는다.',
      relatedKeywords: ['시간 조각', '문맥 교환'],
      a: { note: 'sched', quote: '라운드 로빈은 각 프로세스에 같은 시간 조각을 준다.' },
      b: { note: 'ctx', quote: '문맥 교환마다 레지스터와 캐시 상태를 바꾸는 비용이 든다.' },
      externalKnowledge: null,
    },
    {
      id: 'a3c1f0d2-7b4e-4c5a-9f61-2d8e0b7c4a19',
      revision: 1,
      status: 'confused',
      answeredAt: '2026-11-16T09:30:00Z',
      conclusion:
        '페이지 캐시도 메모리가 모자라면 교체 대상이 되어, 파일을 많이 읽으면 프로세스의 페이지가 밀려날 수 있다.',
      relatedKeywords: ['페이지 캐시', '페이지 교체'],
      a: {
        note: 'cache',
        quote: '커널은 읽은 파일 블록을 페이지 캐시에 남겨 다음 읽기를 빠르게 한다.',
      },
      b: { note: 'replace', quote: 'LRU는 가장 오래 쓰이지 않은 페이지를 내보낸다.' },
      externalKnowledge: null,
    },
    {
      id: 'c9e2b7a4-1f3d-4e8b-a6c0-5b2d9f1e7c38',
      revision: 2,
      status: 'understood',
      answeredAt: '2026-11-12T15:10:00Z',
      conclusion:
        '문맥 교환 뒤에는 캐시가 식어 있어, 바로 다음 실행이 느려지는 비용까지 함께 든다.',
      relatedKeywords: ['캐시 지역성'],
      a: { note: 'ctx', quote: '문맥 교환마다 레지스터와 캐시 상태를 바꾸는 비용이 든다.' },
      b: {
        note: 'cache',
        quote: '캐시는 가까운 시간에 다시 쓰일 데이터를 남겨 둘 때 효과가 크다.',
      },
      externalKnowledge: null,
    },
  ],
  known: 1,
  evidenceLost: 0,
  pending: 2,
}

/** @type {DemoSet} 주제 12개, 연결 46개 (주제 안 연결 5개, 미분류 연결 3개) */
const MANY_SET = {
  topics: [
    { name: '운영체제', noteCount: 9 },
    { name: '데이터베이스', noteCount: 7 },
    { name: '네트워크', noteCount: 6 },
    { name: '자료구조', noteCount: 5 },
    { name: '알고리즘', noteCount: 8 },
    { name: '컴퓨터구조', noteCount: 4 },
    { name: '컴파일러', noteCount: 5 },
    { name: '보안', noteCount: 10 },
    { name: '분산시스템', noteCount: 6 },
    { name: '소프트웨어공학', noteCount: 12 },
    { name: '인공지능', noteCount: 7 },
    { name: '웹개발', noteCount: 11 },
  ],
  notes: [
    { key: 'os-sched', title: '프로세스 스케줄링', topic: '운영체제' },
    { key: 'os-mem', title: '가상 메모리', topic: '운영체제' },
    { key: 'os-sync', title: '동기화와 교착상태', topic: '운영체제' },
    { key: 'os-fs', title: '파일 시스템', topic: '운영체제' },
    { key: 'db-tx', title: '트랜잭션과 격리 수준', topic: '데이터베이스' },
    { key: 'db-index', title: '인덱스와 B-트리', topic: '데이터베이스' },
    { key: 'db-norm', title: '정규화', topic: '데이터베이스' },
    { key: 'db-wal', title: '로그와 복구', topic: '데이터베이스' },
    { key: 'net-tcp', title: 'TCP 혼잡 제어', topic: '네트워크' },
    { key: 'net-http', title: 'HTTP와 캐시', topic: '네트워크' },
    { key: 'net-dns', title: 'DNS 동작 방식', topic: '네트워크' },
    { key: 'net-tls', title: 'TLS 핸드셰이크', topic: '네트워크' },
    { key: 'ds-hash', title: '해시 테이블', topic: '자료구조' },
    { key: 'ds-tree', title: '균형 이진 트리', topic: '자료구조' },
    { key: 'ds-heap', title: '힙과 우선순위 큐', topic: '자료구조' },
    { key: 'ds-graph', title: '그래프 표현', topic: '자료구조' },
    { key: 'algo-dp', title: '동적 계획법', topic: '알고리즘' },
    { key: 'algo-sort', title: '정렬 알고리즘', topic: '알고리즘' },
    { key: 'algo-short', title: '최단 경로', topic: '알고리즘' },
    { key: 'algo-cx', title: '시간 복잡도', topic: '알고리즘' },
    { key: 'arch-cache', title: '캐시 메모리', topic: '컴퓨터구조' },
    { key: 'arch-pipe', title: '파이프라이닝', topic: '컴퓨터구조' },
    { key: 'arch-isa', title: '명령어 집합', topic: '컴퓨터구조' },
    { key: 'comp-lex', title: '어휘 분석', topic: '컴파일러' },
    { key: 'comp-parse', title: '구문 분석', topic: '컴파일러' },
    { key: 'comp-gc', title: '가비지 컬렉션', topic: '컴파일러' },
    { key: 'comp-opt', title: '코드 최적화', topic: '컴파일러' },
    { key: 'sec-crypto', title: '공개키 암호', topic: '보안' },
    { key: 'sec-auth', title: '인증과 세션', topic: '보안' },
    { key: 'sec-web', title: '웹 취약점', topic: '보안' },
    { key: 'sec-hash', title: '해시 함수와 서명', topic: '보안' },
    { key: 'sec-sandbox', title: '샌드박스와 격리', topic: '보안' },
    { key: 'dist-cap', title: 'CAP 정리', topic: '분산시스템' },
    { key: 'dist-consensus', title: '합의 알고리즘', topic: '분산시스템' },
    { key: 'dist-repl', title: '복제와 일관성', topic: '분산시스템' },
    { key: 'dist-mq', title: '메시지 큐', topic: '분산시스템' },
    { key: 'se-test', title: '테스트 전략', topic: '소프트웨어공학' },
    { key: 'se-ci', title: '지속적 통합', topic: '소프트웨어공학' },
    { key: 'se-design', title: '설계 원칙', topic: '소프트웨어공학' },
    { key: 'se-arch', title: '아키텍처 패턴', topic: '소프트웨어공학' },
    { key: 'ai-gd', title: '경사 하강법', topic: '인공지능' },
    { key: 'ai-nn', title: '신경망 기초', topic: '인공지능' },
    { key: 'ai-trans', title: '트랜스포머', topic: '인공지능' },
    { key: 'ai-eval', title: '모델 평가', topic: '인공지능' },
    { key: 'web-render', title: '브라우저 렌더링', topic: '웹개발' },
    { key: 'web-js', title: '자바스크립트 이벤트 루프', topic: '웹개발' },
    { key: 'web-rest', title: 'REST API 설계', topic: '웹개발' },
    { key: 'web-state', title: '상태 관리', topic: '웹개발' },
    { key: 'etc-memo', title: '스터디 메모', topic: null },
    { key: 'etc-review', title: '면접 질문 정리', topic: null },
  ],
  bridges: [
    {
      id: '3f9a1c72-8b4e-4d15-9a63-c1e7d02b5f48',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-11-30T09:12:00Z',
      conclusion:
        'TLB와 캐시는 모두 지역성에 기대어 느린 접근을 줄이는 장치이며, 주소 변환 결과도 일종의 캐시로 볼 수 있다.',
      relatedKeywords: ['지역성', 'TLB'],
      a: { note: 'os-mem', quote: 'TLB는 최근 변환 결과를 저장해 주소 변환 속도를 높인다.' },
      b: {
        note: 'arch-cache',
        quote: '캐시는 시간 지역성과 공간 지역성을 활용해 접근 시간을 줄인다.',
      },
      externalKnowledge: null,
    },
    {
      id: 'a1d84e09-52c3-4b7a-8e21-6f0b93d7a4c5',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-11-29T11:40:00Z',
      conclusion:
        '격리 수준을 높이는 선택과 분단 시 일관성을 택하는 선택은 모두 성능이나 가용성을 내주고 정합성을 얻는 거래이다.',
      relatedKeywords: ['일관성', '트레이드오프'],
      a: {
        note: 'db-tx',
        quote: '격리 수준이 높을수록 이상 현상은 줄지만 동시 처리 성능은 떨어진다.',
      },
      b: {
        note: 'dist-cap',
        quote: 'CAP 정리에 따르면 네트워크 분단 시 일관성과 가용성을 함께 보장할 수 없다.',
      },
      externalKnowledge: {
        summary: 'PostgreSQL 문서는 격리 수준별로 허용되는 이상 현상을 표로 정리하고 있다.',
        sourceUrl: 'https://www.postgresql.org/docs/current/transaction-iso.html',
      },
    },
    {
      id: 'c7b2650d-19fa-4e83-b4d6-0a8e5c31f927',
      revision: 1,
      status: 'confused',
      answeredAt: '2026-11-28T21:05:00Z',
      conclusion:
        'TLS는 공개키 암호로 세션 키를 안전하게 합의한 뒤 대칭 암호로 실제 데이터를 보호한다.',
      relatedKeywords: ['세션 키', '대칭 암호'],
      a: { note: 'net-tls', quote: 'TLS 핸드셰이크에서 클라이언트와 서버는 세션 키를 협상한다.' },
      b: { note: 'sec-crypto', quote: '공개키 암호는 공개키로 암호화하고 개인키로 복호화한다.' },
      externalKnowledge: {
        summary: 'RFC 8446은 TLS 1.3의 핸드셰이크와 키 교환 절차를 규정한다.',
        sourceUrl: 'https://datatracker.ietf.org/doc/html/rfc8446',
      },
    },
    {
      id: '5e0d93b1-7a26-4c48-a9f3-d2b61e84c07a',
      revision: 2,
      status: 'understood',
      answeredAt: '2026-11-27T14:22:00Z',
      conclusion:
        'REST의 자원 단위 요청은 HTTP/2 다중화와 만나면 한 연결에서 여러 자원을 효율적으로 가져올 수 있다.',
      relatedKeywords: ['다중화', 'REST'],
      a: { note: 'web-rest', quote: 'REST는 자원을 URI로 나타내고 HTTP 메서드로 동작을 표현한다.' },
      b: { note: 'net-http', quote: 'HTTP/2는 하나의 연결에서 여러 요청을 다중화해 전송한다.' },
      externalKnowledge: null,
    },
    {
      id: '90f4a6e3-c5d1-4b92-8a07-3e6d1b95f2c8',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-11-26T08:47:00Z',
      conclusion:
        '교착상태는 데이터베이스의 잠금에서도 같은 조건으로 생기므로, 두 단계 잠금을 쓰는 시스템은 대기 순환을 감지해야 한다.',
      relatedKeywords: ['교착상태', '잠금'],
      a: {
        note: 'os-sync',
        quote: '교착상태는 상호 배제, 점유와 대기, 비선점, 순환 대기가 모두 성립할 때 생긴다.',
      },
      b: {
        note: 'db-tx',
        quote: '두 단계 잠금은 잠금을 얻는 단계와 푸는 단계를 분리해 직렬 가능성을 보장한다.',
      },
      externalKnowledge: {
        summary: 'PostgreSQL 문서는 MVCC로 읽기와 쓰기가 서로 막지 않도록 하는 방식을 설명한다.',
        sourceUrl: 'https://www.postgresql.org/docs/current/mvcc.html',
      },
    },
    {
      id: 'e28b7d14-3f90-4a6c-bd58-91c4a07e6f32',
      revision: 1,
      status: 'confused',
      answeredAt: '2026-11-25T19:30:00Z',
      conclusion:
        '인덱스 페이지가 메모리에 없으면 페이지 폴트로 디스크를 읽게 되어, 인덱스의 크기가 곧 조회 비용이 된다.',
      relatedKeywords: ['페이지 폴트', '인덱스'],
      a: {
        note: 'db-index',
        quote: '인덱스는 조회 속도를 높이는 대신 쓰기 비용과 저장 공간을 늘린다.',
      },
      b: {
        note: 'os-mem',
        quote: '페이지 폴트가 발생하면 운영체제가 디스크에서 해당 페이지를 읽어 온다.',
      },
      externalKnowledge: null,
    },
    {
      id: '1b6c8f05-d7e2-4930-96a1-4f3c8d2b0e59',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-11-24T13:15:00Z',
      conclusion:
        '다익스트라의 효율은 우선순위 큐의 로그 시간 삽입과 삭제에서 나오므로 자료구조 선택이 알고리즘 성능을 좌우한다.',
      relatedKeywords: ['우선순위 큐', '다익스트라'],
      a: { note: 'algo-short', quote: '우선순위 큐를 쓰면 다익스트라의 시간 복잡도가 줄어든다.' },
      b: { note: 'ds-heap', quote: '우선순위 큐에서 삽입과 삭제는 로그 시간이 걸린다.' },
      externalKnowledge: null,
    },
    {
      id: '7d3e19a8-0b64-4f2d-a5c7-e81f9b4306d2',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-11-23T10:02:00Z',
      conclusion:
        '세션 쿠키가 담긴 응답이 공유 캐시에 저장되면 다른 사용자에게 노출될 수 있어 인증 응답의 캐시 헤더를 신중히 지정해야 한다.',
      relatedKeywords: ['세션', 'Cache-Control'],
      a: {
        note: 'sec-auth',
        quote: '세션 쿠키는 서버가 사용자의 로그인 상태를 식별하는 데 쓰인다.',
      },
      b: {
        note: 'net-http',
        quote: 'HTTP 캐시는 ETag와 Cache-Control 헤더로 재사용 여부를 정한다.',
      },
      externalKnowledge: {
        summary: 'MDN은 Cache-Control 지시어와 공유 캐시, 개인 캐시의 차이를 정리하고 있다.',
        sourceUrl: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Caching',
      },
    },
    {
      id: 'b45f02c6-e8a1-4d73-8c19-7a0d3e5b92f1',
      revision: 1,
      status: 'confused',
      answeredAt: '2026-11-22T22:41:00Z',
      conclusion:
        '동기 복제는 복제본에 변경을 먼저 반영하는 방식이어서, 로그를 먼저 쓰는 규칙과 같은 원리로 데이터 손실을 막는다.',
      relatedKeywords: ['동기 복제', '선 기록 로그'],
      a: {
        note: 'dist-repl',
        quote: '동기 복제는 지연이 늘지만 복제본 간 데이터 손실 위험을 줄인다.',
      },
      b: {
        note: 'db-wal',
        quote: '선 기록 로그는 데이터 페이지보다 로그를 먼저 디스크에 쓰는 규칙이다.',
      },
      externalKnowledge: null,
    },
    {
      id: '28c9d7e1-6a35-4b08-b3f4-5d1e0a97c6b3',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-11-21T16:09:00Z',
      conclusion:
        '컨텍스트 스위칭은 파이프라인과 캐시 상태를 버리게 만들어, 전환 비용이 단순한 레지스터 저장보다 크다.',
      relatedKeywords: ['컨텍스트 스위칭', '파이프라인'],
      a: { note: 'os-sched', quote: '컨텍스트 스위칭이 잦으면 CPU 시간이 전환 비용에 소모된다.' },
      b: {
        note: 'arch-pipe',
        quote: '분기 예측이 틀리면 파이프라인을 비워야 해서 성능이 떨어진다.',
      },
      externalKnowledge: null,
    },
    {
      id: 'f6a03b52-91d8-4e47-a2c6-8b7f4d10e395',
      revision: 2,
      status: 'understood',
      answeredAt: '2026-11-20T07:55:00Z',
      conclusion:
        '어텐션의 제곱 연산량은 메모리 접근량과 맞물려 캐시 미스를 늘리므로 긴 시퀀스에서 병목이 된다.',
      relatedKeywords: ['어텐션', '캐시 미스'],
      a: { note: 'ai-trans', quote: '셀프 어텐션의 연산량은 시퀀스 길이의 제곱에 비례한다.' },
      b: { note: 'arch-cache', quote: '캐시 미스가 늘면 CPU가 메모리 응답을 기다리며 대기한다.' },
      externalKnowledge: null,
    },
    {
      id: '04e5c8a9-b2f7-4136-9d80-c6a1e3f75b24',
      revision: 1,
      status: 'confused',
      answeredAt: '2026-11-19T20:18:00Z',
      conclusion:
        '가비지 컬렉션 중 힙이 커지면 페이지 교체가 늘 수 있어서 수집 주기와 메모리 한도를 함께 조정해야 한다.',
      relatedKeywords: ['스래싱', 'GC'],
      a: {
        note: 'comp-gc',
        quote: '마크 앤 스윕은 도달 가능한 객체를 표시한 뒤 나머지를 해제한다.',
      },
      b: {
        note: 'os-mem',
        quote: '스래싱은 페이지 교체가 지나치게 잦아 처리량이 급감하는 현상이다.',
      },
      externalKnowledge: {
        summary:
          'Java 가비지 컬렉션 튜닝 가이드는 힙 크기와 수집기 선택이 정지 시간에 주는 영향을 설명한다.',
        sourceUrl: 'https://docs.oracle.com/en/java/javase/21/gctuning/',
      },
    },
    {
      id: '8a17d3f4-5c09-4b62-b7e5-2f9a06c1d8e3',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-11-18T12:33:00Z',
      conclusion:
        'DNS 조회가 끝나야 첫 요청을 보낼 수 있으므로, TTL 캐시는 렌더링이 시작되기 전의 대기 시간을 줄여 준다.',
      relatedKeywords: ['TTL', '초기 로딩'],
      a: {
        note: 'net-dns',
        quote: 'DNS 응답에는 TTL이 있어 캐시된 결과가 유지되는 시간을 정한다.',
      },
      b: { note: 'web-render', quote: '브라우저는 DOM과 CSSOM을 합쳐 렌더 트리를 만든다.' },
      externalKnowledge: null,
    },
    {
      id: 'd93b6e20-a478-4c15-8f02-b5e7c1a39d64',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-11-17T09:48:00Z',
      conclusion:
        'B-트리는 균형 이진 트리의 로그 시간 탐색을 디스크 블록 단위로 넓힌 구조라서 데이터베이스 인덱스에 쓰인다.',
      relatedKeywords: ['B-트리', '균형 트리'],
      a: { note: 'ds-tree', quote: '균형 이진 트리의 탐색과 삽입은 로그 시간에 수행된다.' },
      b: {
        note: 'db-index',
        quote: 'B-트리 인덱스는 키를 정렬된 상태로 유지해 범위 검색에 유리하다.',
      },
      externalKnowledge: null,
    },
    {
      id: '36f8a1c5-0e7d-4a94-a63b-d9402e8f7b15',
      revision: 1,
      status: 'confused',
      answeredAt: '2026-11-16T18:26:00Z',
      conclusion:
        '인증서 검증은 인증 기관이 공개키 소유자 정보를 해시한 값에 서명했는지 확인하는 과정이다.',
      relatedKeywords: ['인증서', '서명'],
      a: {
        note: 'net-tls',
        quote: '서버 인증서는 인증 기관의 서명으로 공개키의 소유자를 증명한다.',
      },
      b: { note: 'sec-hash', quote: '디지털 서명은 메시지의 해시를 개인키로 서명해 만든다.' },
      externalKnowledge: null,
    },
    {
      id: '6c2e9b07-f134-4d58-9b7a-1a8d5c03e6f9',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-11-15T11:11:00Z',
      conclusion:
        '저널링과 선 기록 로그는 같은 아이디어로, 변경 전에 로그를 남겨 두면 비정상 종료 뒤에도 복구할 수 있다.',
      relatedKeywords: ['저널링', 'WAL'],
      a: {
        note: 'os-fs',
        quote: '저널링 파일 시스템은 변경 내용을 먼저 로그에 기록해 비정상 종료에 대비한다.',
      },
      b: { note: 'db-wal', quote: '체크포인트는 복구 시 되돌려야 할 로그의 범위를 줄여 준다.' },
      externalKnowledge: {
        summary: 'PostgreSQL 문서는 WAL의 목적과 장애 복구 시 로그를 재생하는 절차를 설명한다.',
        sourceUrl: 'https://www.postgresql.org/docs/current/wal-intro.html',
      },
    },
    {
      id: 'b08d4f63-27ac-4e91-8d36-f5c0e7a2194b',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-11-14T15:37:00Z',
      conclusion:
        '분산 환경에서 원자성을 지키려면 참여 노드가 같은 결과에 합의해야 하며 Raft 같은 알고리즘이 그 기반이 된다.',
      relatedKeywords: ['원자성', 'Raft'],
      a: { note: 'db-tx', quote: '트랜잭션은 원자성, 일관성, 격리성, 지속성을 만족해야 한다.' },
      b: { note: 'dist-consensus', quote: 'Raft는 리더를 선출하고 로그를 복제해 합의를 이룬다.' },
      externalKnowledge: {
        summary:
          'Raft 논문은 리더 선출과 로그 복제로 합의를 이해하기 쉽게 설명하는 것을 목표로 한다.',
        sourceUrl: 'https://raft.github.io/raft.pdf',
      },
    },
    {
      id: '4a71e5d2-c9b0-4f36-a841-0d6b83f9e7c2',
      revision: 2,
      status: 'understood',
      answeredAt: '2026-11-13T06:59:00Z',
      conclusion:
        '힙 정렬은 힙의 루트를 반복해서 꺼내는 방식이어서, 병합 정렬처럼 최악의 경우에도 로그 배수 시간을 유지한다.',
      relatedKeywords: ['힙 정렬', '최악 복잡도'],
      a: { note: 'ds-heap', quote: '힙은 완전 이진 트리 구조로 최댓값이나 최솟값을 루트에 둔다.' },
      b: { note: 'algo-sort', quote: '병합 정렬은 입력 상태와 무관하게 O(n log n) 시간이 걸린다.' },
      externalKnowledge: null,
    },
    {
      id: 'e5c30a98-6d14-4b27-b95e-7f2a1c8d04b6',
      revision: 1,
      status: 'confused',
      answeredAt: '2026-11-12T21:44:00Z',
      conclusion:
        '인라이닝과 루프 전개는 분기와 호출을 줄여 파이프라인이 끊기지 않고 흐르도록 돕는다.',
      relatedKeywords: ['인라이닝', '파이프라인'],
      a: { note: 'comp-opt', quote: '컴파일러는 인라이닝과 루프 전개로 실행 속도를 높인다.' },
      b: { note: 'arch-pipe', quote: '파이프라이닝은 명령어 실행 단계를 겹쳐 처리량을 높인다.' },
      externalKnowledge: null,
    },
    {
      id: '13d7b4f9-8a52-4c60-9e18-a3c5f0d2b7e4',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-11-11T13:20:00Z',
      conclusion:
        'CSRF 토큰은 요청마다 달라지므로 해당 응답을 공유 캐시에 저장하지 않도록 헤더를 설정해야 한다.',
      relatedKeywords: ['CSRF', '캐시'],
      a: { note: 'sec-web', quote: 'CSRF 토큰은 요청이 사용자의 의도에서 나왔는지 확인하게 한다.' },
      b: {
        note: 'net-http',
        quote: 'Cache-Control의 private 지시어는 공유 캐시에 응답을 저장하지 못하게 한다.',
      },
      externalKnowledge: {
        summary: 'OWASP는 CSRF 공격의 동작 방식과 토큰을 이용한 방어 방법을 정리하고 있다.',
        sourceUrl: 'https://owasp.org/www-community/attacks/csrf',
      },
    },
    {
      id: '9f2a6c01-e3b8-4d75-8a49-5b1e7d63c0f8',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-11-10T10:36:00Z',
      conclusion:
        '나중 쓰기 캐시의 더티 라인과 페이지 테이블의 변경 비트는 모두 쓰기를 미뤄 두기 위한 표시이다.',
      relatedKeywords: ['나중 쓰기', '더티 비트'],
      a: { note: 'arch-cache', quote: '쓰기 정책에는 즉시 쓰기와 나중 쓰기 방식이 있다.' },
      b: {
        note: 'os-mem',
        quote: '페이지 테이블은 가상 주소를 물리 주소로 변환하는 매핑 정보를 담는다.',
      },
      externalKnowledge: null,
    },
    {
      id: 'c4e08d37-1f6a-4a92-b0d5-83a7e92f1c46',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-11-09T17:52:00Z',
      conclusion:
        '이벤트 기반 구조에서 서비스 사이를 이어 주는 것이 메시지 큐이며, 큐가 처리 속도 차이를 흡수한다.',
      relatedKeywords: ['이벤트', '비동기'],
      a: { note: 'se-arch', quote: '이벤트 기반 아키텍처는 서비스 간 결합도를 낮춘다.' },
      b: { note: 'dist-mq', quote: '메시지 큐는 생산자와 소비자의 처리 속도를 분리해 준다.' },
      externalKnowledge: {
        summary:
          'Kafka 문서는 토픽과 파티션을 기반으로 생산자와 소비자를 분리하는 구조를 설명한다.',
        sourceUrl: 'https://kafka.apache.org/documentation/',
      },
    },
    {
      id: '5b93f1a4-d702-4e68-a1c3-e4f60b8d2a79',
      revision: 1,
      status: 'confused',
      answeredAt: '2026-11-08T08:14:00Z',
      conclusion:
        '역전파는 순전파의 중간 값을 저장해 재사용하므로 동적 계획법과 같은 방식으로 중복 계산을 피한다.',
      relatedKeywords: ['역전파', '메모이제이션'],
      a: { note: 'ai-nn', quote: '역전파는 연쇄 법칙으로 각 층의 기울기를 계산한다.' },
      b: { note: 'algo-dp', quote: '동적 계획법은 겹치는 부분 문제의 결과를 저장해 재사용한다.' },
      externalKnowledge: null,
    },
    {
      id: 'a7d15c82-4e09-4b3f-8c56-1d9f0a73e5b2',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-11-06T19:03:00Z',
      conclusion:
        '상태를 한곳에서 다루는 구조는 모듈마다 하나의 변경 이유만 갖게 하는 단일 책임 원칙과 맞닿아 있다.',
      relatedKeywords: ['단일 책임', '상태 관리'],
      a: {
        note: 'se-design',
        quote: '단일 책임 원칙은 하나의 모듈이 하나의 변경 이유만 갖도록 한다.',
      },
      b: {
        note: 'web-state',
        quote: '상태 관리 라이브러리는 여러 컴포넌트가 공유하는 데이터를 한곳에서 다룬다.',
      },
      externalKnowledge: null,
    },
    {
      id: '2e68b0d5-93c7-4a14-9f81-c05d7a3b6e19',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-11-05T12:28:00Z',
      conclusion:
        '선점으로 실행이 중간에 끊길 수 있으므로 공유 자원을 쓰는 코드는 세마포어 같은 동기화가 반드시 필요하다.',
      relatedKeywords: ['선점', '세마포어'],
      a: {
        note: 'os-sched',
        quote: '선점형 스케줄러는 실행 중인 프로세스를 중단시키고 CPU를 회수할 수 있다.',
      },
      b: { note: 'os-sync', quote: '세마포어는 정수 값으로 공유 자원의 접근 가능 수를 관리한다.' },
      externalKnowledge: null,
    },
    {
      id: 'f1a4e7c3-5b08-4d92-a67e-39c2d8105fb4',
      revision: 2,
      status: 'understood',
      answeredAt: '2026-11-03T09:41:00Z',
      conclusion:
        'MVCC가 쌓는 이전 버전은 체크포인트와 정리 작업을 거쳐야 하므로 읽기 성능과 저장 공간이 서로 얽힌다.',
      relatedKeywords: ['MVCC', '체크포인트'],
      a: {
        note: 'db-tx',
        quote: 'MVCC는 데이터의 여러 버전을 유지해 읽기가 쓰기를 막지 않게 한다.',
      },
      b: {
        note: 'db-wal',
        quote: 'WAL 로그에는 변경 전후 값이 기록되어 되돌리기와 다시 실행이 모두 가능하다.',
      },
      externalKnowledge: null,
    },
    {
      id: '7c05d9e2-a3f6-4b81-b24d-6e8a1f90c373',
      revision: 1,
      status: 'confused',
      answeredAt: '2026-11-01T14:57:00Z',
      conclusion:
        '빅오는 상한을 나타내므로 퀵 정렬의 평균과 최악 복잡도가 다르다는 점을 구분해서 표기해야 한다.',
      relatedKeywords: ['빅오', '퀵 정렬'],
      a: { note: 'algo-sort', quote: '퀵 정렬은 평균적으로 O(n log n)이지만 최악에는 O(n^2)이다.' },
      b: {
        note: 'algo-cx',
        quote: '빅오 표기법은 입력 크기에 따른 시간 증가율의 상한을 나타낸다.',
      },
      externalKnowledge: null,
    },
    {
      id: 'd2b81f46-0c95-4e7a-8310-a5f7c94e2b68',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-10-30T11:19:00Z',
      conclusion:
        'RSA 서명은 메시지를 직접 서명하지 않고 해시를 서명하므로, 해시 함수의 성질이 안전성을 함께 결정한다.',
      relatedKeywords: ['RSA', '해시'],
      a: {
        note: 'sec-crypto',
        quote: 'RSA의 안전성은 큰 수의 소인수분해가 어렵다는 점에 기대고 있다.',
      },
      b: {
        note: 'sec-hash',
        quote: '암호학적 해시 함수는 입력이 조금만 달라도 출력이 크게 달라진다.',
      },
      externalKnowledge: null,
    },
    {
      id: '08f3a5b9-e61d-4c27-9a54-b7d02e6c18f5',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-10-28T20:06:00Z',
      conclusion:
        '분단을 피할 수 없다면 일관성을 느슨하게 두는 최종 일관성이 현실적인 선택지가 된다.',
      relatedKeywords: ['CAP', '최종 일관성'],
      a: {
        note: 'dist-cap',
        quote: '분산 시스템에서 네트워크 분단은 피할 수 없는 장애로 가정한다.',
      },
      b: {
        note: 'dist-repl',
        quote: '최종 일관성은 갱신이 멈추면 모든 복제본이 같은 값으로 수렴함을 뜻한다.',
      },
      externalKnowledge: null,
    },
    {
      id: 'b9e47c10-2a8d-4f53-a6b9-4c1f83d07e25',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-10-26T07:33:00Z',
      conclusion:
        '처리량과 지연은 서로 다른 지표이고, 슬로 스타트는 초기 지연을 감수하면서 처리량을 키워 가는 방식이다.',
      relatedKeywords: ['처리량', '지연 시간'],
      a: {
        note: 'etc-memo',
        quote: '처리량과 지연 시간은 시스템 성능을 말할 때 함께 따지는 지표이다.',
      },
      b: { note: 'net-tcp', quote: '슬로 스타트는 혼잡 윈도우를 지수적으로 늘려 가며 시작한다.' },
      externalKnowledge: null,
    },
    {
      id: '3a6d0e85-f7b2-4961-8e0c-d5a94b2f1c76',
      revision: 1,
      status: 'confused',
      answeredAt: '2026-10-24T16:45:00Z',
      conclusion:
        '실행 계획을 보면 복합 인덱스의 컬럼 순서가 맞지 않아 인덱스를 쓰지 못하는 경우를 찾아낼 수 있다.',
      relatedKeywords: ['실행 계획', '복합 인덱스'],
      a: {
        note: 'db-index',
        quote: '복합 인덱스는 컬럼 순서에 따라 활용할 수 있는 조건이 달라진다.',
      },
      b: { note: 'etc-review', quote: '실행 계획을 확인하면 쿼리가 인덱스를 쓰는지 알 수 있다.' },
      externalKnowledge: null,
    },
    {
      id: 'e07b92c4-6d3a-4a58-b1f7-0c8e5d4a39b1',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-10-22T13:08:00Z',
      conclusion:
        '스레드가 힙을 공유하기 때문에 경쟁 상태가 생기고, 뮤텍스로 임계 구역을 지켜야 한다.',
      relatedKeywords: ['스레드', '뮤텍스'],
      a: { note: 'etc-review', quote: '스레드는 같은 프로세스의 주소 공간과 힙을 공유한다.' },
      b: {
        note: 'os-sync',
        quote: '뮤텍스는 임계 구역에 한 번에 하나의 스레드만 들어가도록 보장한다.',
      },
      externalKnowledge: null,
    },
    {
      id: '51c8f3a7-b904-4e26-9d63-a2e7106c5f8d',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-10-20T10:51:00Z',
      conclusion:
        'inode가 파일 위치를 가리키는 구조와 B-트리 인덱스가 키로 레코드를 찾는 구조는 같은 계열의 간접 참조이다.',
      relatedKeywords: ['inode', '간접 참조'],
      a: {
        note: 'db-index',
        quote: '인덱스 탐색은 루트에서 리프까지 적은 횟수의 블록 읽기로 끝난다.',
      },
      b: { note: 'os-fs', quote: 'inode는 파일의 메타데이터와 데이터 블록 위치를 저장한다.' },
      externalKnowledge: null,
    },
    {
      id: '96d2a0e4-3c7b-4f19-a85e-7b1c4f09d2a3',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-10-18T18:17:00Z',
      conclusion:
        '낙관적 잠금은 잠금 없이 버전을 비교한다는 점에서 모니터로 접근을 막는 방식과 대비된다.',
      relatedKeywords: ['낙관적 잠금', '모니터'],
      a: {
        note: 'os-sync',
        quote: '모니터는 락과 조건 변수를 묶어 동기화 코드를 구조화한 도구이다.',
      },
      b: {
        note: 'db-tx',
        quote: '낙관적 잠금은 충돌이 드물다고 가정하고 커밋 시점에 버전을 검사한다.',
      },
      externalKnowledge: null,
    },
    {
      id: 'cb4e17d8-85a0-4c3f-b92a-e6f30d71a584',
      revision: 1,
      status: 'confused',
      answeredAt: '2026-10-16T09:24:00Z',
      conclusion:
        '라운드 로빈의 시간 할당량은 타이머 인터럽트로 구현되므로 CPU의 인터럽트 처리가 스케줄링의 기반이 된다.',
      relatedKeywords: ['인터럽트', '라운드 로빈'],
      a: { note: 'os-sched', quote: '라운드 로빈은 시간 할당량마다 프로세스를 번갈아 실행한다.' },
      b: {
        note: 'arch-isa',
        quote: '인터럽트가 발생하면 CPU는 현재 상태를 저장하고 핸들러로 분기한다.',
      },
      externalKnowledge: null,
    },
    {
      id: '1f90c6b3-d2e5-4a78-8b14-93a5e7c0f6d2',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-10-14T21:39:00Z',
      conclusion:
        '중복 처리를 견디려면 로그를 재생해도 결과가 같아야 하며, 멱등성은 메시지 처리와 복구에 모두 필요하다.',
      relatedKeywords: ['멱등성', '로그 재생'],
      a: {
        note: 'dist-mq',
        quote: '적어도 한 번 전달 방식에서는 소비자가 중복 메시지를 처리할 수 있어야 한다.',
      },
      b: { note: 'db-wal', quote: '로그를 재생하면 장애 직전의 상태로 데이터를 복원할 수 있다.' },
      externalKnowledge: {
        summary:
          'PostgreSQL 문서는 연속 아카이빙으로 로그를 재생해 특정 시점으로 복구하는 방법을 설명한다.',
        sourceUrl: 'https://www.postgresql.org/docs/current/continuous-archiving.html',
      },
    },
    {
      id: '84a5e2f1-7c36-4d09-a0b8-5e1d9f3c27a6',
      revision: 2,
      status: 'understood',
      answeredAt: '2026-10-12T12:02:00Z',
      conclusion:
        'GET이 멱등하고 안전하다고 정의되어 있어 REST API 설계에서 조회 요청은 캐시해도 문제가 없다.',
      relatedKeywords: ['멱등성', 'GET'],
      a: {
        note: 'web-rest',
        quote: '멱등한 메서드는 같은 요청을 반복해도 결과가 달라지지 않는다.',
      },
      b: {
        note: 'net-http',
        quote: 'GET 요청은 멱등하고 캐시할 수 있는 안전한 메서드로 정의된다.',
      },
      externalKnowledge: null,
    },
    {
      id: 'ad3f68c0-19e4-4b57-9c72-f08b5a2d4e13',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-10-10T15:46:00Z',
      conclusion:
        '다익스트라의 시간 복잡도는 그래프 표현에 따라 달라지며, 희소 그래프에서는 인접 리스트가 유리하다.',
      relatedKeywords: ['인접 리스트', '다익스트라'],
      a: {
        note: 'algo-short',
        quote: '다익스트라 알고리즘은 음수 가중치가 없는 그래프에서 최단 경로를 구한다.',
      },
      b: { note: 'ds-graph', quote: '인접 리스트는 간선이 적은 희소 그래프에서 공간을 아낀다.' },
      externalKnowledge: null,
    },
    {
      id: '4d17b9e6-a0c3-4e82-8f45-2b6d07c1a9f8',
      revision: 1,
      status: 'confused',
      answeredAt: '2026-10-08T08:58:00Z',
      conclusion: '프로세스별 가상 주소 공간은 샌드박스가 기대는 가장 기본적인 격리 수단이다.',
      relatedKeywords: ['격리', '주소 공간'],
      a: {
        note: 'sec-sandbox',
        quote: '샌드박스는 프로세스가 접근할 수 있는 자원을 제한해 피해를 가둔다.',
      },
      b: {
        note: 'os-mem',
        quote: '프로세스마다 독립된 가상 주소 공간을 가져 다른 프로세스의 메모리를 볼 수 없다.',
      },
      externalKnowledge: null,
    },
    {
      id: 'f8c2a3d5-6e91-4b04-b7d3-19a4e5f0c862',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-10-06T19:21:00Z',
      conclusion:
        '여러 노드에서 학습할 때는 기울기를 모아 하나의 갱신 값으로 맞춰야 하므로 노드 간 동기화가 필요하다.',
      relatedKeywords: ['분산 학습', '동기화'],
      a: {
        note: 'ai-gd',
        quote: '경사 하강법은 손실 함수의 기울기 반대 방향으로 가중치를 갱신한다.',
      },
      b: {
        note: 'dist-consensus',
        quote: '합의 알고리즘은 과반수 노드의 동의를 얻어야 값을 확정한다.',
      },
      externalKnowledge: null,
    },
    {
      id: '0b5e7d29-c4a8-4f13-a269-d73f1e8b0c45',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-10-05T11:34:00Z',
      conclusion:
        '정적 분석은 파서가 만든 구문 트리를 순회하므로 CI에서 규칙 위반을 자동으로 잡을 수 있다.',
      relatedKeywords: ['정적 분석', '구문 트리'],
      a: {
        note: 'se-ci',
        quote: '정적 분석 도구는 소스를 구문 트리로 바꾼 뒤 규칙 위반을 찾는다.',
      },
      b: {
        note: 'comp-parse',
        quote: '구문 분석은 토큰 열을 문법 규칙에 따라 구문 트리로 만든다.',
      },
      externalKnowledge: null,
    },
    {
      id: '62f1c8a7-3d5b-4e90-9a46-b0e2d7f5a1c9',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-10-04T14:10:00Z',
      conclusion:
        'DNS는 여러 서버에 복제되어 조회를 나누고, 갱신이 전파되는 동안에는 서버마다 응답이 다를 수 있다.',
      relatedKeywords: ['DNS', '전파 지연'],
      a: {
        note: 'net-dns',
        quote: 'DNS는 도메인 이름을 IP 주소로 바꾸는 계층형 분산 데이터베이스이다.',
      },
      b: {
        note: 'dist-repl',
        quote: '읽기 전용 복제본을 두면 조회 부하를 여러 노드로 분산할 수 있다.',
      },
      externalKnowledge: null,
    },
    {
      id: 'c18d4b02-f6a7-4c35-8e91-5a3b7d0e2f64',
      revision: 1,
      status: 'confused',
      answeredAt: '2026-10-03T10:27:00Z',
      conclusion:
        '정렬 병합 조인은 정렬이 선행되어야 하므로 정렬 알고리즘의 비용이 쿼리 실행 계획에 그대로 반영된다.',
      relatedKeywords: ['외부 정렬', '조인'],
      a: {
        note: 'algo-sort',
        quote: '외부 정렬은 메모리보다 큰 데이터를 디스크에서 나눠 정렬한 뒤 합친다.',
      },
      b: {
        note: 'db-index',
        quote: '정렬 병합 조인은 두 테이블을 조인 키로 정렬해 한 번씩만 훑는다.',
      },
      externalKnowledge: null,
    },
    {
      id: 'a39e06f5-2b14-4d78-b5c0-e8a1f7c3d926',
      revision: 2,
      status: 'understood',
      answeredAt: '2026-10-02T16:53:00Z',
      conclusion:
        '디렉터리 조회는 이름을 키로 inode를 찾는 해시 테이블과 같은 역할이며, 적재율 관리가 성능에 영향을 준다.',
      relatedKeywords: ['디렉터리', '재해시'],
      a: { note: 'ds-hash', quote: '적재율이 높아지면 해시 테이블은 크기를 늘려 재해시한다.' },
      b: { note: 'os-fs', quote: '디렉터리는 파일 이름과 inode 번호의 대응표로 구현된다.' },
      externalKnowledge: null,
    },
    {
      id: '7e4c1a93-d8f0-4b62-9137-0c5e2a8b6d4f',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-10-02T16:53:00Z',
      conclusion:
        '메모이제이션과 공통 부분식 제거는 이미 계산한 값을 다시 계산하지 않는다는 같은 원리를 쓴다.',
      relatedKeywords: ['메모이제이션', '중복 제거'],
      a: {
        note: 'algo-dp',
        quote: '메모이제이션은 계산한 결과를 캐시에 저장해 중복 호출을 피한다.',
      },
      b: {
        note: 'comp-opt',
        quote: '최적화 단계에서는 중간 표현을 바탕으로 불필요한 계산을 제거한다.',
      },
      externalKnowledge: null,
    },
    {
      id: '25b8f0d7-a1c6-4e49-8a3d-c9e74b1f0a52',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-10-01T09:05:00Z',
      conclusion:
        '단위 테스트와 검증 데이터는 모두 구현이나 학습에 쓰지 않은 기준으로 결과를 점검한다는 점에서 닮았다.',
      relatedKeywords: ['검증', '테스트'],
      a: { note: 'se-test', quote: '테스트 피라미드는 단위 테스트를 가장 많이 두라고 권한다.' },
      b: { note: 'ai-eval', quote: '검증 데이터는 하이퍼파라미터를 고르는 데 쓰인다.' },
      externalKnowledge: null,
    },
  ],
  known: 6,
  evidenceLost: 2,
  pending: 12,
}
