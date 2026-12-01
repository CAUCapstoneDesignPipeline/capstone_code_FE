// @ts-check
// Galaxy 그래프(주제 단위 키워드 그래프, FE #44 · BE #143)의 가짜 데이터. `npm run mock -- --galaxy-demo`일 때만 쓴다.
// 응답 모양은 docs `api/openapi.yaml`의 `TopicGraph`·`GraphSearch`를 따른다 (src/api/topicGraph.ts, src/api/graphSearch.ts).
// 가짜 서버에는 주제 계층(BE #141)이 없다. 그래서 최상위 주제와 노트만 저장소(사이드바)에 만들고,
// 하위 주제·키워드·연결은 여기 고정 데이터로만 가진다. 하위 주제의 노트는 저장소에서는 최상위 주제에 들어간다.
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
 * 데모 데이터를 저장소에 넣고 Galaxy 응답을 만드는 함수를 준다.
 * @param {{
 *   createTopic: (input: unknown) => { id: string },
 *   createNote: (input: unknown) => { id: string, title: string, version?: number },
 *   isKeywordConfused: (label: string) => boolean | undefined,
 * }} store
 */
export function seedGalaxyDemo(store) {
  /** @type {Map<string, string>} key → id (최상위 주제는 저장소의 주제 id) */
  const ids = new Map()
  /** @type {Map<string, { id: string, title: string, version: number, body: string }>} 노트 key → 저장소 노트 */
  const notes = new Map()

  for (const t of TOPICS) ids.set(t.key, store.createTopic({ name: t.name }).id)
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
  /** @param {DemoTopic} t */
  const assign = (t) => {
    if (!ids.has(t.key)) ids.set(t.key, randomUUID())
    t.children.forEach(assign)
  }
  TOPICS.forEach(assign)
  for (const key of Object.keys(KEYWORDS)) ids.set(key, randomUUID())

  /** @type {Map<string, DemoTopic>} */
  const byId = new Map()
  /** @param {DemoTopic} t */
  const index = (t) => {
    byId.set(/** @type {string} */ (ids.get(t.key)), t)
    t.children.forEach(index)
  }
  TOPICS.forEach(index)

  /** @param {DemoTopic} t @returns {string[]} 그 주제와 모든 하위 주제의 키워드 */
  const allKeywords = (t) => [...t.keywords, ...t.children.flatMap(allKeywords)]

  /** 기존 고정 예시와 실제 mock 추천 피드백을 함께 표시한다. @param {string} key */
  const isConfused = (key) =>
    store.isKeywordConfused(KEYWORDS[key].label) ?? KEYWORDS[key].confused === true

  /** @param {DemoTopic} t */
  const topicView = (t) => {
    const keys = allKeywords(t)
    return {
      id: ids.get(t.key),
      name: t.name,
      keywordCount: keys.length,
      hasChildren: t.children.length > 0,
      childTopicCount: t.children.length,
      hasRecommended: keys.some((k) => KEYWORDS[k].origin === 'generated'),
      hasConfused: keys.some(isConfused),
    }
  }

  /** @param {string} key */
  const keywordView = (key, /** @type {string | null} */ topicId) => {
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
      homePath: homePathOf(key),
      documents: k.notes.map((n) => {
        const note = /** @type {{ id: string, title: string }} */ (notes.get(n))
        return { noteId: note.id, title: note.title }
      }),
    }
  }

  /** 키워드가 바로 속한 주제까지의 경로. 미분류면 [{ id: none, name: 미분류 }] @param {string} key */
  const homePathOf = (key) => {
    const home = keywordHome.get(key)
    const path = home ? topicPaths.get(home) : undefined
    return path ?? [{ id: UNASSIGNED_ID, name: '미분류' }]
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

  /** 손님 키워드 응답: 원래 home 주제(topicId)와 external·homePath (docs #33, BE #157) @param {string} key */
  const guestView = (key) => {
    const home = keywordHome.get(key)
    const homePath = home ? topicPaths.get(home) : undefined
    return {
      ...keywordView(key, home ? (homePath?.at(-1)?.id ?? null) : null),
      external: true,
      homePath: homePath ?? [{ id: UNASSIGNED_ID, name: '미분류' }],
    }
  }

  /** @param {string[]} keys */
  const edgesAmong = (keys) => {
    const here = new Set(keys)
    // docs #33: 모든 선에 relationCount·evidence (데모의 주제 안 선은 관계 1개, 근거 없음)
    return EDGES.filter(([a, b]) => here.has(a) && here.has(b)).map(([a, b]) => ({
      sourceId: ids.get(a),
      targetId: ids.get(b),
      relationCount: 1,
      evidence: [],
    }))
  }

  /**
   * 한 단계의 그래프. topicId가 null이면 최상위(미분류 요약 포함), 'none'이면 미분류 노트의 키워드. 없는 주제면 null (404)
   * @param {string | null} topicId
   */
  function get(topicId) {
    if (topicId === UNASSIGNED_ID) {
      const cross = guestsOf(UNASSIGNED_KEYWORDS, new Set(UNASSIGNED_KEYWORDS))
      return {
        topics: [],
        // 미분류 노트의 키워드는 바로 속한 주제가 없다 (topicId null)
        keywords: [
          ...UNASSIGNED_KEYWORDS.map((key) => keywordView(key, null)),
          ...cross.guests.map(guestView),
        ],
        edges: [...edgesAmong(UNASSIGNED_KEYWORDS), ...cross.edges],
        unassigned: null,
      }
    }
    const topic = topicId === null ? null : byId.get(topicId)
    if (topicId !== null && !topic) return null
    const children = topic ? topic.children : TOPICS
    const keywordKeys = topic ? topic.keywords : []
    // 최상위에는 키워드가 없으므로 손님도 없다
    const cross = topic
      ? guestsOf(keywordKeys, new Set(allKeywords(topic)))
      : { guests: [], edges: [] }
    return {
      topics: children.map(topicView),
      keywords: [
        ...keywordKeys.map((key) => keywordView(key, topicId)),
        ...cross.guests.map(guestView),
      ],
      edges: [...edgesAmong([...children.map((t) => t.key), ...keywordKeys]), ...cross.edges],
      // 최상위에만 미분류 요약, 주제 안 단계는 null
      unassigned: topic
        ? null
        : {
            keywordCount: UNASSIGNED_KEYWORDS.length,
            hasRecommended: UNASSIGNED_KEYWORDS.some((k) => KEYWORDS[k].origin === 'generated'),
            hasConfused: UNASSIGNED_KEYWORDS.some(isConfused),
          },
    }
  }

  /** @type {Map<string, { id: string, name: string }[]>} 주제 key → 최상위부터 그 주제까지의 경로 (자기 포함) */
  const topicPaths = new Map()
  /** @type {Map<string, string>} 키워드 key → 바로 속한 주제 key (미분류 키워드는 없다) */
  const keywordHome = new Map()
  /** @type {{ key: string, name: string, parents: { id: string, name: string }[] }[]} */
  const topicEntries = []
  /** @type {{ key: string, parents: { id: string, name: string }[] }[]} */
  const keywordEntries = UNASSIGNED_KEYWORDS.map((key) => ({
    key,
    // 미분류 키워드의 경로는 [{ id: none, name: 미분류 }] (계약 GraphSearch.path)
    parents: [{ id: UNASSIGNED_ID, name: '미분류' }],
  }))
  /** @param {DemoTopic} t @param {{ id: string, name: string }[]} parents */
  const walk = (t, parents) => {
    const self = [...parents, { id: /** @type {string} */ (ids.get(t.key)), name: t.name }]
    topicPaths.set(t.key, self)
    topicEntries.push({ key: t.key, name: t.name, parents })
    for (const k of t.keywords) {
      keywordEntries.push({ key: k, parents: self })
      keywordHome.set(k, t.key)
    }
    t.children.forEach((c) => walk(c, self))
  }
  TOPICS.forEach((t) => walk(t, []))

  /** @param {string} text */
  const fold = (text) => text.normalize('NFC').toLowerCase()

  /**
   * Galaxy 검색 (계약 GET /graph/search). 이름 부분 일치(NFC·대소문자 무시), 주제 먼저 → 키워드, 최대 limit개.
   * 같은 종류 안에서는 정확히 일치, 앞부분 일치, 이름 순. path는 최상위부터 그 노드가 속한 주제까지 (주제 결과면 자기 자신은 빼고)
   * @param {string} q @param {number} [limit]
   */
  function search(q, limit = 20) {
    const needle = fold(q.trim())
    /** @param {string} name */
    const rank = (name) => (fold(name) === needle ? 0 : fold(name).startsWith(needle) ? 1 : 2)
    /** @param {{ name: string }} a @param {{ name: string }} b */
    const byMatch = (a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name)
    const topics = topicEntries
      .filter((t) => fold(t.name).includes(needle))
      .map((t) => ({
        kind: 'topic',
        id: ids.get(t.key),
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
    return { results: [...topics, ...keywords].slice(0, limit) }
  }

  return { get, search }
}
