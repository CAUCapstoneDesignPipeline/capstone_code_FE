// @ts-check
// Galaxy 그래프(주제 단위 키워드 그래프, FE #44 · BE #143)의 가짜 데이터. `npm run mock -- --galaxy-demo`일 때만 쓴다.
// 응답 모양은 docs `api/openapi.yaml`의 `TopicGraph`·`GraphSearch`를 따른다 (src/api/topicGraph.ts, src/api/graphSearch.ts).
// 주제 계층(하위 주제 포함)과 노트는 저장소(사이드바)에도 만든다(BE #141). 키워드·연결은 여기 고정 데이터로만 가진다.
// Galaxy 응답의 주제 계층은 요청마다 저장소에서 읽는다(FE #66). 사이드바에서 하위 주제를 만들거나 옮기거나 지우면 Galaxy에도 보인다.
// 하위 주제의 노트는 저장소에서는 최상위 주제에 들어간다.
import { randomUUID } from 'node:crypto'

/**
 * @typedef {{ key: string, name: string, keywords: string[], children: DemoTopic[] }} DemoTopic
 * @typedef {{ label: string, concepts: number, notes: string[], origin?: 'extracted' | 'generated', confused?: boolean }} DemoKeyword
 * @typedef {{ title: string, topic: string | null, body: string }} DemoNote
 */

/** @type {DemoTopic[]} 최상위 주제. 2단계 이상(네트워크 › 전송 계층 › 혼잡 제어), 키워드가 없는 주제(읽을거리, Linux › 커널) 포함 */
const TOPICS = [
  {
    key: 'net',
    name: '네트워크',
    keywords: ['idem', 'retry', 'timeout', 'http', 'idem-write'],
    children: [
      {
        key: 'transport',
        name: '전송 계층',
        keywords: ['tcp', 'handshake'],
        children: [
          {
            key: 'congestion',
            name: '혼잡 제어',
            keywords: ['cwnd', 'rtt', 'pacing'],
            children: [],
          },
        ],
      },
      { key: 'reliability', name: '신뢰성', keywords: ['backoff', 'ack'], children: [] },
    ],
  },
  {
    key: 'db',
    name: 'DB',
    keywords: ['index', 'tx', 'wal', 'deadlock'],
    children: [
      // '타임아웃'은 네트워크에도 있다 (검색: 같은 이름이 두 경로에)
      {
        key: 'concurrency',
        name: '동시성',
        keywords: ['lock', 'isolation', 'db-timeout'],
        children: [],
      },
    ],
  },
  {
    key: 'algo',
    name: '알고리즘',
    keywords: ['bfs', 'dp', 'sort', 'heap', 'hash'],
    children: [],
  },
  {
    key: 'linux',
    name: 'Linux',
    keywords: ['proc', 'fd', 'signal'],
    children: [{ key: 'kernel', name: '커널', keywords: [], children: [] }],
  },
  { key: 'reading', name: '읽을거리', keywords: [], children: [] },
]

/** 미분류 노트(주제 없음)에서 나온 키워드. GET /graph/topics/none으로 준다 */
const UNASSIGNED_KEYWORDS = ['cache', 'ttl']

/** 미분류를 가리키는 주제 id (src/api/topicGraph.ts UNASSIGNED_TOPIC_ID) */
const UNASSIGNED_ID = 'none'

/** @type {Record<string, DemoKeyword>} */
const KEYWORDS = {
  cache: { label: '캐시', concepts: 2, notes: ['memo-cache'] },
  // "이해 안 됨" (미분류: 최상위 unassigned.hasConfused)
  ttl: { label: 'TTL', concepts: 1, notes: ['memo-cache'], confused: true },
  idem: { label: '멱등성', concepts: 3, notes: ['idempotency', 'retry-policy'] },
  retry: {
    label: '재시도',
    concepts: 4,
    notes: ['retry-policy', 'timeout-setting', 'idempotency'],
  },
  timeout: { label: '타임아웃', concepts: 2, notes: ['timeout-setting'] },
  http: { label: 'HTTP 메서드', concepts: 1, notes: ['idempotency'] },
  'idem-write': {
    label: '멱등한 쓰기 설계',
    concepts: 2,
    notes: ['retry-policy'],
    origin: 'generated',
  },
  tcp: { label: 'TCP', concepts: 3, notes: ['tcp-congestion'] },
  // "이해 안 됨" (네트워크 › 전송 계층: 두 주제 모두 hasConfused)
  handshake: {
    label: '3-way 핸드셰이크',
    concepts: 1,
    notes: ['tcp-congestion'],
    confused: true,
  },
  cwnd: { label: '혼잡 윈도우', concepts: 2, notes: ['tcp-congestion'] },
  rtt: { label: 'RTT', concepts: 1, notes: ['tcp-congestion', 'timeout-setting'] },
  pacing: {
    label: '패킷 페이싱',
    concepts: 1,
    notes: ['tcp-congestion'],
    origin: 'generated',
  },
  backoff: { label: '지수 백오프', concepts: 2, notes: ['retry-policy'] },
  ack: { label: 'ACK', concepts: 1, notes: ['tcp-congestion'] },
  'db-timeout': { label: '타임아웃', concepts: 1, notes: ['db-tx'] },
  index: { label: '인덱스', concepts: 3, notes: ['db-index'] },
  tx: { label: '트랜잭션', concepts: 4, notes: ['db-tx'] },
  wal: { label: 'WAL', concepts: 1, notes: ['db-tx'] },
  deadlock: { label: '데드락', concepts: 1, notes: ['db-tx', 'timeout-setting'] },
  lock: { label: '락', concepts: 2, notes: ['db-tx'] },
  isolation: { label: '격리 수준', concepts: 2, notes: ['db-tx'] },
  bfs: { label: 'BFS', concepts: 2, notes: ['algo-graph'] },
  dp: { label: '동적 계획법', concepts: 3, notes: ['algo-dp'] },
  sort: { label: '정렬', concepts: 2, notes: ['algo-dp'] },
  heap: { label: '힙', concepts: 1, notes: ['algo-graph'] },
  hash: { label: '해시', concepts: 2, notes: ['algo-dp', 'db-index'] },
  proc: { label: '프로세스', concepts: 2, notes: ['linux-proc'] },
  fd: { label: '파일 디스크립터', concepts: 1, notes: ['linux-proc'] },
  signal: { label: '시그널', concepts: 1, notes: ['linux-proc'] },
}

/** @type {Record<string, DemoNote>} 사이드바에 만들 노트. topic은 최상위 주제 key, null이면 미분류 */
const NOTES = {
  'memo-cache': {
    title: '캐시 메모',
    topic: null,
    body: '캐시는 TTL이 지나면 버린다.\n\n자주 읽는 값만 캐시에 둔다.',
  },
  'retry-policy': {
    title: '재시도 정책',
    topic: 'net',
    body: '클라이언트는 응답 시간이 초과되면 요청을 재전송한다.\n\n일시적 실패는 지수 백오프로 최대 3번 다시 보낸다.\n\n트랜잭션을 다시 실행해도 결과가 같으려면 쓰기가 멱등해야 한다.',
  },
  idempotency: {
    title: '멱등성',
    topic: 'net',
    body: '멱등한 연산은 여러 번 실행해도 한 번 실행한 것과 결과가 같다.\n\nPUT·DELETE는 멱등 메서드다.',
  },
  'timeout-setting': {
    title: '타임아웃 설정',
    topic: 'net',
    body: '타임아웃은 RTT보다 넉넉하게 잡는다.\n\n타임아웃이 난 요청은 재시도 대상으로 본다.\n\n락을 오래 기다리면 타임아웃으로 데드락을 끊는다.',
  },
  'tcp-congestion': {
    title: 'TCP 혼잡 제어',
    topic: 'net',
    body: 'TCP는 3-way 핸드셰이크로 연결을 맺는다.\n\n혼잡 윈도우는 ACK를 받을 때마다 커진다.',
  },
  'db-index': {
    title: '인덱스',
    topic: 'db',
    body: 'B+트리 인덱스는 범위 검색에 강하다.\n\n해시 인덱스는 같음 비교만 빠르다.',
  },
  'db-tx': {
    title: '트랜잭션',
    topic: 'db',
    body: '트랜잭션은 WAL에 먼저 기록한다.\n\n격리 수준이 높을수록 락을 오래 잡는다.\n\n데드락으로 중단된 트랜잭션은 처음부터 다시 실행한다.',
  },
  'algo-graph': { title: '그래프 탐색', topic: 'algo', body: 'BFS는 큐, 다익스트라는 힙을 쓴다.' },
  'algo-dp': {
    title: '동적 계획법',
    topic: 'algo',
    body: '정렬된 입력에서 부분 문제를 해시로 기억한다.',
  },
  'linux-proc': {
    title: '프로세스와 시그널',
    topic: 'linux',
    body: '프로세스는 파일 디스크립터 표를 가진다.\n\n시그널로 프로세스를 멈출 수 있다.',
  },
}

/** 연결 (key 쌍). 같은 단계에 양 끝이 있을 때만 응답에 들어간다 */
const EDGES = [
  // 최상위: 주제 사이 관련
  ['net', 'db'],
  ['net', 'algo'],
  ['net', 'linux'],
  ['db', 'algo'],
  ['algo', 'linux'],
  // 네트워크 안
  ['transport', 'reliability'],
  ['transport', 'idem'],
  ['reliability', 'timeout'],
  ['idem', 'retry'],
  ['idem', 'http'],
  ['retry', 'timeout'],
  ['retry', 'idem-write'],
  ['timeout', 'idem-write'],
  // 전송 계층 안
  ['congestion', 'tcp'],
  ['tcp', 'handshake'],
  // 혼잡 제어 안
  ['cwnd', 'rtt'],
  ['cwnd', 'pacing'],
  // 신뢰성 안
  ['backoff', 'ack'],
  // DB
  ['concurrency', 'tx'],
  ['index', 'tx'],
  ['tx', 'wal'],
  ['tx', 'deadlock'],
  ['lock', 'isolation'],
  ['lock', 'db-timeout'],
  // 알고리즘
  ['bfs', 'heap'],
  ['dp', 'sort'],
  ['dp', 'hash'],
  // 미분류
  ['cache', 'ttl'],
  // Linux
  ['proc', 'fd'],
  ['proc', 'signal'],
  ['kernel', 'proc'],
]

/**
 * 주제 경계를 넘는 관계 (키워드 key 쌍, 근거 노트 key, 근거 문장). 계약 docs #33 (BE #157):
 * 주제 단계에서 한쪽이 그 단계 키워드이고 다른 쪽의 home이 그 주제 하위 트리 밖이면, 다른 쪽을
 * 다른 주제 키워드(손님, external·homePath)로 내려 주고 선에 relationCount·evidence를 단다.
 * 네트워크 단계: 트랜잭션·데드락(DB)이 손님. DB 단계: 재시도·멱등성·타임아웃(네트워크)이 손님.
 * 근거 문장은 NOTES 본문에 그대로 있다 (offset은 시작할 때 계산한다).
 * @type {[string, string, string, string][]}
 */
const CROSS_RELATIONS = [
  ['retry', 'tx', 'db-tx', '데드락으로 중단된 트랜잭션은 처음부터 다시 실행한다.'],
  ['idem', 'tx', 'retry-policy', '트랜잭션을 다시 실행해도 결과가 같으려면 쓰기가 멱등해야 한다.'],
  ['timeout', 'deadlock', 'timeout-setting', '락을 오래 기다리면 타임아웃으로 데드락을 끊는다.'],
]

/**
 * "이해가 안 됨"으로 답한 데모 추천 (W3-23c, 12/01 결정 4). 시작할 때 추천 대기열에 confused로 등록한다.
 * 그래프에는 ◇ 지식 노드 '트랜잭션 재실행 조건'(home 네트워크)으로 나오고 경로 키워드 재시도·트랜잭션(DB, 손님)과 이어진다.
 * 근거 문장은 NOTES 본문에 그대로 있다
 */
const DEMO_CONFUSED = {
  label: '트랜잭션 재실행 조건',
  a: ['retry-policy', '트랜잭션을 다시 실행해도 결과가 같으려면 쓰기가 멱등해야 한다.'],
  b: ['db-tx', '데드락으로 중단된 트랜잭션은 처음부터 다시 실행한다.'],
  conclusion:
    '데드락으로 중단된 트랜잭션을 안전하게 다시 실행하려면, 그 안의 쓰기가 멱등해야 한다.',
  relatedKeywords: ['재시도', '트랜잭션'],
}

/** 지식 노드 이름 (계약 반영 전 가정: BE가 지식에 붙이는 짧은 이름). 데모 추천이 아니면 결론 앞부분 @param {string} text */
const shortLabel = (text) => (text.length > 14 ? `${text.slice(0, 14)}…` : text)

/**
 * 데모 데이터를 저장소에 넣고 Galaxy 응답을 만드는 함수를 준다.
 * @param {{
 *   createTopic: (input: { name: string, parentId?: string | null }) => { id: string },
 *   listTopics: () => { topics: { id: string, parentId: string | null, name: string }[] },
 *   createNote: (input: unknown) => { id: string, title: string, version?: number },
 *   isKeywordConfused: (label: string) => boolean | undefined,
 *   answeredKnowledge?: () => { card: any, understanding: 'confused' | 'understood' }[],
 *   registerRecommendation?: (card: any, action?: string | null) => void,
 * }} store
 */
export function seedGalaxyDemo(store) {
  /** @type {Map<string, string>} key → id (최상위 주제는 저장소의 주제 id) */
  const ids = new Map()
  /** @type {Map<string, { id: string, title: string, version: number, body: string }>} 노트 key → 저장소 노트 */
  const notes = new Map()

  /** 주제와 하위 주제를 저장소에 만든다 (사이드바 트리와 Galaxy가 같은 id) @param {DemoTopic} t @param {string | null} parentId */
  const create = (t, parentId) => {
    const id = store.createTopic({ name: t.name, parentId }).id
    ids.set(t.key, id)
    t.children.forEach((c) => create(c, id))
  }
  TOPICS.forEach((t) => create(t, null))
  for (const [key, n] of Object.entries(NOTES)) {
    const topicId = n.topic === null ? null : ids.get(n.topic)
    const created = store.createNote({ title: n.title, topicId, body: n.body })
    notes.set(key, {
      id: created.id,
      title: created.title,
      version: created.version ?? 1,
      body: n.body,
    })
  }
  /** @type {Map<string, string>} 추천 id → 데모 지식 이름 */
  const knowledgeLabels = new Map()

  // "이해가 안 됨"으로 답한 데모 추천을 대기열에 등록한다 (챗봇·답이 다른 카드처럼 동작한다)
  if (store.registerRecommendation) {
    /** @param {[string, string]} side */
    const evidence = ([noteKey, quote]) => {
      const note = /** @type {{ id: string, title: string, version: number, body: string }} */ (
        notes.get(noteKey)
      )
      const start = note.body.indexOf(quote)
      return {
        noteId: note.id,
        noteTitle: note.title,
        noteVersion: note.version,
        startOffset: start,
        endOffset: start + quote.length,
        quote,
      }
    }
    const card = {
      id: randomUUID(),
      revision: 1,
      freshness: 'current',
      evidenceA: evidence(/** @type {[string, string]} */ (DEMO_CONFUSED.a)),
      evidenceB: evidence(/** @type {[string, string]} */ (DEMO_CONFUSED.b)),
      externalKnowledge: null,
      conclusion: DEMO_CONFUSED.conclusion,
      relatedKeywords: DEMO_CONFUSED.relatedKeywords,
    }
    knowledgeLabels.set(card.id, DEMO_CONFUSED.label)
    store.registerRecommendation(card, 'confused')
  }

  for (const key of Object.keys(KEYWORDS)) ids.set(key, randomUUID())

  /** @type {Map<string, string | null>} 키워드 key → 바로 속한 주제 id (null이면 미분류). 주제 순서대로 */
  const keywordTopic = new Map()
  /** @param {DemoTopic} t */
  const place = (t) => {
    for (const k of t.keywords) keywordTopic.set(k, /** @type {string} */ (ids.get(t.key)))
    t.children.forEach(place)
  }
  TOPICS.forEach(place)

  /**
   * 주제를 지운 뒤 (server.mjs DELETE /topics/{id}). 그 주제의 키워드는 지울 때의 부모로 한 단계 올라간다
   * (최상위면 미분류). 노트·하위 주제가 한 단계 위로 올라가는 것과 같다 (계약 deleteTopic)
   * @param {string} topicId @param {string | null} parentId
   */
  function topicDeleted(topicId, parentId) {
    for (const [k, at] of keywordTopic) if (at === topicId) keywordTopic.set(k, parentId)
  }

  /**
   * 지금 저장소의 주제 계층 (사이드바와 같다, FE #66). 하위 주제를 만들거나 옮기거나 지우면 다음 응답에 반영된다.
   * 키워드는 속한 주제를 따라 움직인다
   */
  const tree = () => {
    const list = store.listTopics().topics
    const byId = new Map(list.map((t) => [t.id, t]))
    /** @type {Map<string | null, { id: string, name: string }[]>} listTopics가 부모별 순서대로 주므로 그대로 쌓는다 */
    const children = new Map()
    for (const t of list) {
      const parent = t.parentId !== null && byId.has(t.parentId) ? t.parentId : null
      children.set(parent, [...(children.get(parent) ?? []), t])
    }
    /** @type {Map<string, string[]>} 주제 id → 바로 속한 키워드 key */
    const keywordsOf = new Map()
    const unassigned = [...UNASSIGNED_KEYWORDS]
    for (const [keyword, topicId] of keywordTopic) {
      if (topicId === null || !byId.has(topicId)) unassigned.push(keyword)
      else keywordsOf.set(topicId, [...(keywordsOf.get(topicId) ?? []), keyword])
    }
    /** @param {string | null} id */
    const childrenOf = (id) => children.get(id) ?? []
    /** @param {string} id */
    const directKeywords = (id) => keywordsOf.get(id) ?? []
    /** @param {string} id @returns {string[]} 그 주제와 모든 하위 주제의 키워드 */
    const allKeywords = (id) => [
      ...directKeywords(id),
      ...childrenOf(id).flatMap((c) => allKeywords(c.id)),
    ]
    /** @param {string} id @returns {string[]} 그 주제와 모든 하위 주제의 id */
    const allTopicIds = (id) => [id, ...childrenOf(id).flatMap((c) => allTopicIds(c.id))]
    /** 키워드가 바로 속한 주제 id. 미분류거나 주제가 없어졌으면 null @param {string} key */
    const homeOf = (key) => {
      const at = keywordTopic.get(key) ?? null
      return at !== null && byId.has(at) ? at : null
    }
    /**
     * 최상위부터 그 주제까지의 경로 (자기 포함). null이면 [{ id: none, name: 미분류 }]
     * @param {string | null} topicId
     */
    const pathTo = (topicId) => {
      /** @type {{ id: string, name: string }[]} */
      const path = []
      for (let t = topicId === null ? undefined : byId.get(topicId); t;) {
        path.unshift({ id: t.id, name: t.name })
        t = t.parentId === null ? undefined : byId.get(t.parentId)
      }
      return path.length ? path : [{ id: UNASSIGNED_ID, name: '미분류' }]
    }
    return {
      byId,
      childrenOf,
      directKeywords,
      unassigned,
      allKeywords,
      allTopicIds,
      homeOf,
      pathTo,
    }
  }

  /** 고정 연결을 id 쌍으로 (주제·키워드 key 모두 ids에 있다) */
  const edgeIds = EDGES.map(([a, b]) => [
    /** @type {string} */ (ids.get(a)),
    /** @type {string} */ (ids.get(b)),
  ])
  /** 기존 고정 예시와 실제 mock 추천 피드백을 함께 표시한다. @param {string} key */
  const isConfused = (key) =>
    store.isKeywordConfused(KEYWORDS[key].label) ?? KEYWORDS[key].confused === true

  /** @param {string} label 데모 키워드 key (대표 표기가 같은 첫 키워드). 없으면 undefined */
  const keywordKeyOf = (label) =>
    Object.keys(KEYWORDS).find((k) => fold(KEYWORDS[k].label) === fold(label))

  /**
   * "이해가 안 됨"·"이해함"으로 답한 추천의 지식 노드 (계약 반영 전 가정 BE #170: origin generated + understanding).
   * home은 경로 키워드 중 주제가 있는 첫 키워드의 주제 id, 없으면 미분류(null). "알고 있던 내용"·근거 소실이면 없다
   * @param {ReturnType<typeof tree>} tr
   * @returns {{ key: string, home: string | null, paths: string[], understanding: 'confused' | 'understood', card: any }[]}
   */
  const knowledge = (tr) =>
    (store.answeredKnowledge?.() ?? []).map(({ card, understanding }) => {
      const key = `knowledge:${card.id}`
      if (!ids.has(key)) ids.set(key, randomUUID())
      const paths = /** @type {string[]} */ (card.relatedKeywords.map(keywordKeyOf).filter(Boolean))
      const home = paths.map((p) => tr.homeOf(p)).find(Boolean) ?? null
      return { key, home, paths, understanding, card }
    })

  /**
   * 지식 노드 응답
   * @param {ReturnType<typeof tree>} tr @param {ReturnType<typeof knowledge>[number]} k @param {string | null} topicId
   */
  const knowledgeView = (tr, k, topicId) => {
    /** @param {{ noteId: string, noteTitle: string }} e */
    const doc = (e) => ({ noteId: e.noteId, title: e.noteTitle })
    const docs = [doc(k.card.evidenceA), doc(k.card.evidenceB)].filter(
      (d, i, all) => all.findIndex((x) => x.noteId === d.noteId) === i,
    )
    return {
      id: ids.get(k.key),
      label: knowledgeLabels.get(k.card.id) ?? shortLabel(k.card.conclusion),
      conceptCount: 1,
      origin: 'generated',
      topicId,
      confused: false,
      external: false,
      homePath: tr.pathTo(k.home),
      documents: docs,
      understanding: k.understanding,
      // 계약 반영 전 가정 (BE #170 FE 요청): 챗봇(W3-03)을 열 추천
      recommendation: k.card,
    }
  }

  /** @param {ReturnType<typeof tree>} tr @param {{ id: string, name: string }} t */
  const topicView = (tr, t) => {
    const keys = tr.allKeywords(t.id)
    const topicIds = new Set(tr.allTopicIds(t.id))
    const inside = knowledge(tr).filter((k) => k.home !== null && topicIds.has(k.home))
    const childCount = tr.childrenOf(t.id).length
    return {
      id: t.id,
      name: t.name,
      keywordCount: keys.length + inside.length,
      hasChildren: childCount > 0,
      childTopicCount: childCount,
      hasRecommended:
        keys.some((k) => KEYWORDS[k].origin === 'generated') ||
        inside.some((k) => k.understanding === 'understood'),
      hasConfused: keys.some(isConfused) || inside.some((k) => k.understanding === 'confused'),
    }
  }

  /** @param {ReturnType<typeof tree>} tr @param {string} key @param {string | null} topicId */
  const keywordView = (tr, key, topicId) => {
    const k = KEYWORDS[key]
    return {
      id: ids.get(key),
      label: k.label,
      conceptCount: k.concepts,
      origin: k.origin ?? 'extracted',
      topicId,
      confused: isConfused(key),
      // docs #33: 모든 키워드에 external·homePath (손님은 guestView가 덮는다)
      external: false,
      homePath: tr.pathTo(tr.homeOf(key)),
      documents: k.notes.map((n) => {
        const note = /** @type {{ id: string, title: string }} */ (notes.get(n))
        return { noteId: note.id, title: note.title }
      }),
    }
  }

  /** @param {string} noteKey @param {string} quote 근거 문장 (TopicGraphEdgeEvidence) */
  const evidenceOf = (noteKey, quote) => {
    const note = /** @type {{ id: string, title: string, version: number, body: string }} */ (
      notes.get(noteKey)
    )
    const start = note.body.indexOf(quote)
    return {
      noteId: note.id,
      noteTitle: note.title,
      noteVersion: note.version,
      startOffset: start,
      endOffset: start + quote.length,
      quote,
    }
  }

  /**
   * 이 단계의 다른 주제 키워드(손님)와 그 선. levelKeys는 이 단계에 바로 속한 키워드, subtreeKeys는 하위 주제 포함 전체.
   * 하위 주제 안 키워드와의 관계는 하위 주제 노드가 대신하므로 보지 않는다. 손님끼리의 선은 없다
   * @param {string[]} levelKeys @param {Set<string>} subtreeKeys
   */
  const guestsOf = (levelKeys, subtreeKeys) => {
    const here = new Set(levelKeys)
    /** @type {string[]} */
    const guests = []
    /** @type {{ sourceId: string | undefined, targetId: string | undefined, relationCount: number, evidence: ReturnType<typeof evidenceOf>[] }[]} */
    const edges = []
    for (const [a, b, noteKey, quote] of CROSS_RELATIONS) {
      for (const [mine, other] of [
        [a, b],
        [b, a],
      ]) {
        if (!here.has(mine) || subtreeKeys.has(other)) continue
        if (!guests.includes(other)) guests.push(other)
        edges.push({
          sourceId: ids.get(mine),
          targetId: ids.get(other),
          relationCount: 1,
          evidence: [evidenceOf(noteKey, quote)],
        })
      }
    }
    return { guests, edges }
  }

  /** 손님 키워드 응답: 원래 home 주제(topicId)와 external·homePath (docs #33, BE #157) @param {ReturnType<typeof tree>} tr @param {string} key */
  const guestView = (tr, key) => ({ ...keywordView(tr, key, tr.homeOf(key)), external: true })

  /** @param {string[]} nodeIds 이 단계에 보이는 노드 id */
  const edgesAmong = (nodeIds) => {
    const here = new Set(nodeIds)
    return (
      edgeIds
        .filter(([a, b]) => here.has(a) && here.has(b))
        // docs #33: 모든 선에 relationCount·evidence (데모의 주제 안 선은 관계 1개, 근거 없음)
        .map(([a, b]) => ({ sourceId: a, targetId: b, relationCount: 1, evidence: [] }))
    )
  }

  /**
   * 이 단계에 home이 있는 지식 노드와 그 경로 키워드로 가는 선. 경로 키워드가 이 단계에 있으면 그 키워드와,
   * 이 주제 하위 트리 밖이면 손님으로 더해 잇는다(이미 손님이면 다시 넣지 않는다). 하위 주제 안 키워드는 잇지 않는다
   * @param {ReturnType<typeof tree>} tr
   * @param {string | null} homeId 주제 id (미분류는 null) @param {string[]} levelKeys @param {Set<string>} subtree
   * @param {string[]} existingGuests
   */
  const knowledgeOf = (tr, homeId, levelKeys, subtree, existingGuests) => {
    const here = new Set(levelKeys)
    /** @type {any[]} */
    const nodes = []
    /** @type {string[]} */
    const guests = []
    /** @type {{ sourceId: string | undefined, targetId: string | undefined, relationCount: number, evidence: never[] }[]} */
    const edges = []
    for (const k of knowledge(tr)) {
      if (k.home !== homeId) continue
      nodes.push(knowledgeView(tr, k, homeId))
      for (const p of k.paths) {
        if (!here.has(p) && subtree.has(p)) continue
        if (!here.has(p) && !existingGuests.includes(p) && !guests.includes(p)) guests.push(p)
        edges.push({
          sourceId: ids.get(k.key),
          targetId: ids.get(p),
          relationCount: 1,
          evidence: [],
        })
      }
    }
    return { nodes, guests, edges }
  }

  /**
   * 한 단계의 그래프. topicId가 null이면 최상위(미분류 요약 포함), 'none'이면 미분류 노트의 키워드. 없는 주제면 null (404)
   * @param {string | null} topicId
   */
  function get(topicId) {
    const tr = tree()
    /** @param {string | null} home @param {string[]} keys @param {Set<string>} subtree @param {string[]} childIds */
    const level = (home, keys, subtree, childIds) => {
      const cross = guestsOf(keys, subtree)
      const known = knowledgeOf(tr, home, keys, subtree, cross.guests)
      return {
        keywords: [
          ...keys.map((key) => keywordView(tr, key, home)),
          ...known.nodes,
          ...[...cross.guests, ...known.guests].map((key) => guestView(tr, key)),
        ],
        edges: [
          ...edgesAmong([...childIds, ...keys.map((k) => /** @type {string} */ (ids.get(k)))]),
          ...cross.edges,
          ...known.edges,
        ],
      }
    }
    if (topicId === UNASSIGNED_ID) {
      // 미분류 노트의 키워드는 바로 속한 주제가 없다 (topicId null)
      const here = level(null, tr.unassigned, new Set(tr.unassigned), [])
      return { topics: [], ...here, unassigned: null }
    }
    if (topicId !== null && !tr.byId.has(topicId)) return null
    const children = tr.childrenOf(topicId)
    const childIds = children.map((t) => t.id)
    const topics = children.map((t) => topicView(tr, t))
    if (topicId !== null) {
      const here = level(
        topicId,
        tr.directKeywords(topicId),
        new Set(tr.allKeywords(topicId)),
        childIds,
      )
      return { topics, ...here, unassigned: null }
    }
    // 최상위에는 키워드가 없으므로 손님도 없다. 미분류 요약은 최상위에만 있다
    const loose = knowledge(tr).filter((k) => k.home === null)
    return {
      topics,
      keywords: [],
      edges: edgesAmong(childIds),
      unassigned: {
        keywordCount: tr.unassigned.length,
        hasRecommended:
          tr.unassigned.some((k) => KEYWORDS[k].origin === 'generated') ||
          loose.some((k) => k.understanding === 'understood'),
        hasConfused:
          tr.unassigned.some(isConfused) || loose.some((k) => k.understanding === 'confused'),
      },
    }
  }

  /** @param {string} text */
  const fold = (text) => text.normalize('NFC').toLowerCase()

  /**
   * Galaxy 검색 (계약 GET /graph/search). 이름 부분 일치(NFC·대소문자 무시), 주제 먼저 → 키워드, 최대 limit개.
   * 같은 종류 안에서는 정확히 일치, 앞부분 일치, 이름 순. path는 최상위부터 그 노드가 속한 주제까지 (주제 결과면 자기 자신은 빼고)
   * @param {string} q @param {number} [limit]
   */
  function search(q, limit = 20) {
    const tr = tree()
    /** @type {{ id: string, name: string, parents: { id: string, name: string }[] }[]} */
    const topicEntries = []
    /** @type {{ key: string, parents: { id: string, name: string }[] }[]} */
    const keywordEntries = tr.unassigned.map((key) => ({
      key,
      // 미분류 키워드의 경로는 [{ id: none, name: 미분류 }] (계약 GraphSearch.path)
      parents: [{ id: UNASSIGNED_ID, name: '미분류' }],
    }))
    /** @param {{ id: string, name: string }} t @param {{ id: string, name: string }[]} parents */
    const walk = (t, parents) => {
      const self = [...parents, { id: t.id, name: t.name }]
      topicEntries.push({ id: t.id, name: t.name, parents })
      for (const k of tr.directKeywords(t.id)) keywordEntries.push({ key: k, parents: self })
      tr.childrenOf(t.id).forEach((c) => walk(c, self))
    }
    tr.childrenOf(null).forEach((t) => walk(t, []))

    const needle = fold(q.trim())
    /** @param {string} name */
    const rank = (name) => (fold(name) === needle ? 0 : fold(name).startsWith(needle) ? 1 : 2)
    /** @param {{ name: string }} a @param {{ name: string }} b */
    const byMatch = (a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name)
    const topics = topicEntries
      .filter((t) => fold(t.name).includes(needle))
      .map((t) => ({
        kind: 'topic',
        id: t.id,
        name: t.name,
        origin: 'extracted',
        confused: false,
        path: t.parents,
      }))
      .sort(byMatch)
    const keywords = keywordEntries
      .filter((k) => fold(KEYWORDS[k.key].label).includes(needle))
      .map((k) => ({
        kind: 'keyword',
        id: ids.get(k.key),
        name: KEYWORDS[k.key].label,
        origin: KEYWORDS[k.key].origin ?? 'extracted',
        confused: isConfused(k.key),
        path: k.parents,
      }))
      .sort(byMatch)
    // 이해 안 된·이해한 지식 노드 (계약 반영 전 가정 BE #170: understanding). 경로는 home 주제까지
    const knowledgeResults = knowledge(tr)
      .map((k) => ({ k, view: knowledgeView(tr, k, null) }))
      .filter(({ view }) => fold(view.label).includes(needle))
      .map(({ k, view }) => ({
        kind: 'keyword',
        id: view.id,
        name: view.label,
        origin: 'generated',
        confused: false,
        understanding: k.understanding,
        path: view.homePath,
      }))
    const allKeywords = [...keywords, ...knowledgeResults].sort(byMatch)
    return { results: [...topics, ...allKeywords].slice(0, limit) }
  }

  return { get, search, topicDeleted }
}
