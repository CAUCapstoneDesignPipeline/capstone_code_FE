// @ts-check
import { createHash } from 'node:crypto'
// 비슷한 개념 추천(docs #55, 팀 확인 전 제안)의 가짜 데이터. `npm run mock -- --analogy`일 때만 쓴다.
// 응답 모양은 src/api/types.ts의 RecommendationAnalogy, src/api/features.ts, src/api/developer.ts의 DeveloperAnalogyRun을 따른다.
//
// 이 옵션이 없으면 이 파일은 쓰이지 않고 모든 응답이 옵션이 생기기 전과 같다.
// 옵션이 있으면:
//   - 기능 플래그 analogy가 켜진 채로 시작한다(audience developers). PUT /developer/features/analogy로 끄고 켠다.
//     끄면 GET /features의 analogyEnabled, 추천·그래프의 kind·analogy, 비슷한 개념 카드가 모두 사라지고(응답이 이전과 같다),
//     그 카드의 id로 답·챗봇을 부르면 404다. 다시 켜면 그대로 보인다. 끌 때 audience는 developers로 되돌아간다.
//   - 시작할 때 가짜 노트 5개와 비슷한 개념 카드 3장을 만든다(아래 CARDS). 카드는 근거 노트 어느 쪽의 추천 작업에서나 나오고,
//     그 노트가 A가 되게 돈다. 새 결론 카드 뒤에 놓인다.
//   - 개발자 대시보드(--developer-demo)의 작업 상세에 실행 기록(DeveloperAnalysisJob.analogy)이 붙는다.
//
// 카드가 달린 노트 (주제 → 노트: 문단):
//   네트워크 → 이더넷: 프레임 길이 상한 ↔ 운영체제 → CPU 스케줄링: Round Robin       (카드 1, 대응 3개)
//   데이터베이스 → 버퍼 풀 교체: LRU 리스트 ↔ 운영체제 → 가상 메모리: 페이지 교체       (카드 2, 대응 2개)
//   네트워크 → ARP와 주소 캐시: ARP 캐시 ↔ 운영체제 → 가상 메모리: TLB                (카드 3, 대응 2개)

/**
 * @typedef {{ topic: string, title: string, body: string }} DemoNote
 * @typedef {{ item: string, quote: string }} DemoSide 대응 항목 이름과 그 문단 안의 원문 문장
 * @typedef {{ a: DemoSide, b: DemoSide }} DemoMapping
 * @typedef {{ noteA: string, noteB: string, headingPathA: string[], headingPathB: string[], idea: string,
 *   mappings: DemoMapping[], difference: string }} DemoCard note는 DemoNote.title
 * @typedef {{ id: string, parentId: string | null, name: string }} StoreTopic
 * @typedef {{
 *   listTopics: () => { topics: StoreTopic[] },
 *   createTopic: (input: unknown) => { id: string },
 *   listNotes: (params: URLSearchParams) => { notes: { id: string, topicId: string | null, title: string }[] },
 *   createNote: (input: unknown) => { id: string },
 *   updateNote: (id: string, input: unknown) => unknown,
 *   getNote: (id: string) => { id: string, title: string, topicId: string | null, body: string, version: number },
 *   registerRecommendation: (card: any, action?: string | null) => void,
 * }} AnalogyStore server.mjs createStore 중 여기서 쓰는 것
 */

/** 고정 id (UUID 모양). 같은 글이면 늘 같은 id다 @param {string} text */
function demoId(text) {
  const h = createHash('sha1').update(text).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`
}

/** @type {DemoNote[]} 문단(## 제목 아래)은 공백을 뺀 본문이 80자를 넘게 썼다 (계약: 80자 미만 문단은 쓰지 않는다) */
const NOTES = [
  {
    topic: '네트워크',
    title: '이더넷',
    body: [
      '# 이더넷',
      '## 공유 버스',
      '여러 노드가 버스 하나를 함께 쓴다. 먼저 전송을 시작한 노드가 버스를 쓰는 동안 다른 노드는 버스가 빌 때까지 기다린다. 두 노드가 동시에 보내면 충돌이 나서 둘 다 멈추고 잠시 뒤에 다시 보낸다.',
      '## 프레임 길이 상한',
      '공유 버스에서는 먼저 전송을 시작한 노드가 오래 붙잡고 있으면 다른 노드가 보내지 못한다. 그래서 프레임 길이를 1500바이트로 제한한다. 프레임 하나를 보낸 뒤에는 모든 노드가 다시 경쟁한다. 이 상한 덕분에 한 노드가 버스를 독점하지 못한다.',
    ].join('\n\n'),
  },
  {
    topic: '운영체제',
    title: 'CPU 스케줄링',
    body: [
      '# CPU 스케줄링',
      '## FCFS',
      '먼저 도착한 프로세스부터 차례로 처리한다. 구현이 단순하지만 긴 프로세스가 앞에 있으면 뒤의 프로세스가 오래 기다리는 문제가 있어서 평균 대기 시간이 길어질 수 있다.',
      '## Round Robin',
      'FCFS에서는 먼저 온 프로세스가 끝날 때까지 CPU를 독점한다. Round Robin은 이를 막으려고 프로세스마다 time quantum을 정하고, time quantum이 끝나면 실행 중인 프로세스를 선점해 ready queue의 맨 뒤로 보낸다. CPU는 ready queue의 다음 프로세스에게 넘어간다.',
    ].join('\n\n'),
  },
  {
    topic: '데이터베이스',
    title: '버퍼 풀 교체',
    body: [
      '# 버퍼 풀 교체',
      '## LRU 리스트',
      '버퍼 풀은 디스크 페이지를 메모리 슬롯에 올려 두는 캐시다. 풀이 가득 차면 가장 오래 쓰지 않은 페이지를 내보내고 그 슬롯에 새 페이지를 읽어 온다. 요청한 페이지가 풀에 없으면 DBMS가 디스크에서 읽어 오므로 느리다.',
    ].join('\n\n'),
  },
  {
    topic: '운영체제',
    title: '가상 메모리',
    body: [
      '# 가상 메모리',
      '## 페이지 교체',
      '물리 메모리의 프레임이 가득 찬 상태에서 페이지 폴트가 나면 LRU는 가장 오래 쓰지 않은 페이지를 내보내고 그 프레임에 새 페이지를 올린다. 페이지 폴트가 나면 운영체제가 디스크에서 읽어 와야 해서 느리다.',
      '## TLB',
      '가상 주소를 물리 주소로 바꿀 때마다 페이지 테이블을 읽으면 느리므로 최근에 쓴 변환 결과를 TLB에 담아 둔다. TLB에 없으면 페이지 테이블을 따라가 변환 결과를 구한 뒤 TLB에 채운다. 프로세스가 바뀌면 TLB를 비우거나 프로세스 번호를 붙여 구분한다.',
    ].join('\n\n'),
  },
  {
    topic: '네트워크',
    title: 'ARP와 주소 캐시',
    body: [
      '# ARP와 주소 캐시',
      '## ARP 캐시',
      'IP 주소로 프레임을 보내려면 상대의 MAC 주소를 알아야 한다. 매번 묻지 않도록 최근에 알아낸 IP와 MAC의 짝을 ARP 캐시에 담아 둔다. 캐시에 없으면 ARP 요청을 보내 답을 받은 뒤 캐시에 채운다. 오래된 항목은 시간이 지나면 지운다.',
    ].join('\n\n'),
  },
]

/** @type {DemoCard[]} */
const CARDS = [
  {
    noteA: '이더넷',
    noteB: 'CPU 스케줄링',
    headingPathA: ['이더넷', '프레임 길이 상한'],
    headingPathB: ['CPU 스케줄링', 'Round Robin'],
    idea: '먼저 자원을 잡은 쪽이 계속 쓰지 못하도록 한 번에 쓸 수 있는 양에 상한을 두고, 상한에 닿으면 다른 쪽에 기회를 준다.',
    mappings: [
      {
        a: {
          item: '먼저 잡은 노드의 버스 점유',
          quote: '먼저 전송을 시작한 노드가 오래 붙잡고 있으면 다른 노드가 보내지 못한다',
        },
        b: { item: 'FCFS의 CPU 독점', quote: '먼저 온 프로세스가 끝날 때까지 CPU를 독점한다' },
      },
      {
        a: { item: '프레임 길이 상한 1500바이트', quote: '프레임 길이를 1500바이트로 제한한다' },
        b: { item: 'time quantum', quote: '프로세스마다 time quantum을 정하고' },
      },
      {
        a: {
          item: '상한 뒤의 재경쟁',
          quote: '프레임 하나를 보낸 뒤에는 모든 노드가 다시 경쟁한다',
        },
        b: { item: '선점 뒤의 순서 넘김', quote: 'CPU는 ready queue의 다음 프로세스에게 넘어간다' },
      },
    ],
    difference:
      'Round Robin은 ready queue의 다음 프로세스에 CPU를 주지만, 이더넷은 프레임 하나를 보낸 뒤 모든 노드가 다시 경쟁한다.',
  },
  {
    noteA: '버퍼 풀 교체',
    noteB: '가상 메모리',
    headingPathA: ['버퍼 풀 교체', 'LRU 리스트'],
    headingPathB: ['가상 메모리', '페이지 교체'],
    idea: '빠른 저장소가 가득 차면 가장 오래 쓰지 않은 것을 내보내고, 그 자리에 필요한 것을 새로 올린다.',
    mappings: [
      {
        a: {
          item: '버퍼 풀의 메모리 슬롯',
          quote: '디스크 페이지를 메모리 슬롯에 올려 두는 캐시다',
        },
        b: {
          item: '물리 메모리의 프레임',
          quote: 'LRU는 가장 오래 쓰지 않은 페이지를 내보내고 그 프레임에 새 페이지를 올린다',
        },
      },
      {
        a: {
          item: '풀에 없는 페이지 요청',
          quote: '요청한 페이지가 풀에 없으면 DBMS가 디스크에서 읽어 오므로 느리다',
        },
        b: {
          item: '페이지 폴트',
          quote: '페이지 폴트가 나면 운영체제가 디스크에서 읽어 와야 해서 느리다',
        },
      },
    ],
    difference:
      '버퍼 풀은 DBMS가 풀에 없는 페이지를 직접 읽어 오지만, 가상 메모리는 페이지 폴트가 난 뒤에 운영체제가 읽어 온다.',
  },
  {
    noteA: 'ARP와 주소 캐시',
    noteB: '가상 메모리',
    headingPathA: ['ARP와 주소 캐시', 'ARP 캐시'],
    headingPathB: ['가상 메모리', 'TLB'],
    idea: '자주 쓰는 주소 변환 결과를 가까운 곳에 담아 두고, 없을 때만 느린 방법으로 구해 채운다.',
    mappings: [
      {
        a: {
          item: 'ARP 캐시',
          quote: '최근에 알아낸 IP와 MAC의 짝을 ARP 캐시에 담아 둔다',
        },
        b: { item: 'TLB', quote: '최근에 쓴 변환 결과를 TLB에 담아 둔다' },
      },
      {
        a: {
          item: '캐시에 없을 때의 ARP 요청',
          quote: '캐시에 없으면 ARP 요청을 보내 답을 받은 뒤 캐시에 채운다',
        },
        b: {
          item: '페이지 테이블 탐색',
          quote: 'TLB에 없으면 페이지 테이블을 따라가 변환 결과를 구한 뒤 TLB에 채운다',
        },
      },
    ],
    difference:
      'ARP 캐시는 오래된 항목을 시간이 지나면 지우지만, TLB는 프로세스가 바뀔 때 비우거나 프로세스 번호로 구분한다.',
  },
]

/**
 * 기능 플래그 analogy 하나 (GET·PUT /developer/features/analogy). 가짜 서버의 사용자는 한 명이고 개발자로 보므로
 * 켜져 있으면(audience가 developers든 all이든) 이 사용자에게 켜져 있다. 같은 세 단계인 reminder(fakeReminder.mjs)도 key만 바꿔 쓴다.
 * @param {() => string} now @param {string} [key]
 */
export function createAnalogyFlag(now, key = 'analogy') {
  /** @type {{ enabled: boolean, audience: 'all' | 'developers', updatedBy: { id: string, email: string | null } | null, updatedAt: string }} */
  const state = { enabled: true, audience: 'developers', updatedBy: null, updatedAt: now() }
  return {
    /** 이 사용자에게 켜져 있다 */
    on: () => state.enabled,
    /** DeveloperFeature 한 행. audience는 플래그 값과 무관하게 늘 온다 */
    row: () => ({ key, ...state }),
    /**
     * PUT 본문을 적용한다. 틀리면 { field, message }. 켤 때 audience가 없으면 저장된 값을 두고,
     * 끌 때는 요청에 audience가 있어도 developers로 되돌린다 (docs api/rules.md "기능 플래그 analogy")
     * @param {unknown} body @param {{ id: string, email: string | null }} user
     */
    update(body, user) {
      const input =
        typeof body === 'object' && body !== null && !Array.isArray(body)
          ? /** @type {Record<string, unknown>} */ (body)
          : {}
      if (typeof input.enabled !== 'boolean')
        return { field: 'enabled', message: 'enabled는 true 또는 false입니다.' }
      if (
        input.audience !== undefined &&
        input.audience !== 'all' &&
        input.audience !== 'developers'
      )
        return { field: 'audience', message: 'audience는 all 또는 developers입니다.' }
      state.enabled = input.enabled
      if (!input.enabled) state.audience = 'developers'
      else if (input.audience !== undefined) state.audience = input.audience
      state.updatedBy = { id: user.id, email: user.email }
      state.updatedAt = now()
      return { row: { key, ...state } }
    },
  }
}

/**
 * 카드의 A·B를 맞바꾼다 (추천 작업 조회가 A를 요청한 노트로 돌려 줄 때, analogy 안의 A·B도 함께 돈다)
 * @param {any} analogy
 */
export function swapAnalogy(analogy) {
  return {
    ...analogy,
    mappings: analogy.mappings.map((/** @type {any} */ m) => ({
      itemA: m.itemB,
      itemB: m.itemA,
      evidenceA: m.evidenceB,
      evidenceB: m.evidenceA,
    })),
    headingPathA: analogy.headingPathB,
    headingPathB: analogy.headingPathA,
  }
}

/** 카드의 모든 근거 (첫 대응 항목의 근거가 카드의 evidenceA·evidenceB다) @param {any} card */
export function analogyEvidences(card) {
  return card.analogy
    ? card.analogy.mappings.flatMap((/** @type {any} */ m) => [m.evidenceA, m.evidenceB])
    : []
}

/**
 * 가짜 노트와 비슷한 개념 카드를 저장소에 만들고 추천 흉내에 등록한다. 같은 이름의 최상위 주제나 같은 주제 안의 같은 제목 노트가
 * 이미 있으면(--galaxy-demo·--graph-v2-demo를 함께 켠 경우) 그것을 쓰고, 근거 문장이 없으면 본문 끝에 문단을 덧붙인다.
 * @param {AnalogyStore} store
 */
export function seedAnalogyDemo(store) {
  /** @param {string} name */
  const rootId = (name) => {
    const found = store.listTopics().topics.find((t) => t.parentId === null && t.name === name)
    return found ? found.id : store.createTopic({ name, parentId: null }).id
  }
  /** @type {Map<string, string>} 노트 제목 → 저장소 노트 id */
  const noteIds = new Map()
  for (const n of NOTES) {
    const topicId = rootId(n.topic)
    const existing = store
      .listNotes(new URLSearchParams({ topicId }))
      .notes.find((x) => x.title === n.title && x.topicId === topicId)
    if (!existing) {
      noteIds.set(n.title, store.createNote({ title: n.title, topicId, body: n.body }).id)
      continue
    }
    const note = store.getNote(existing.id)
    const missing = n.body.split('\n\n').filter((block) => !note.body.includes(block))
    if (missing.length)
      store.updateNote(note.id, {
        title: note.title,
        topicId: note.topicId,
        body: `${note.body}\n\n${missing.join('\n\n')}`,
        version: note.version,
      })
    noteIds.set(n.title, note.id)
  }

  /** @param {string} title @param {string} quote */
  const evidence = (title, quote) => {
    const note = store.getNote(/** @type {string} */ (noteIds.get(title)))
    const start = note.body.indexOf(quote)
    if (start < 0) throw new Error(`가짜 노트 '${title}'에 근거 문장이 없습니다: ${quote}`)
    return {
      noteId: note.id,
      noteTitle: note.title,
      noteVersion: note.version,
      startOffset: start,
      endOffset: start + quote.length,
      quote,
    }
  }

  for (const c of CARDS) {
    const mappings = c.mappings.map((m) => ({
      itemA: m.a.item,
      itemB: m.b.item,
      evidenceA: evidence(c.noteA, m.a.quote),
      evidenceB: evidence(c.noteB, m.b.quote),
    }))
    store.registerRecommendation({
      id: demoId(
        `analogy|${c.noteA}|${c.noteB}|${c.headingPathA.join('/')}|${c.headingPathB.join('/')}`,
      ),
      revision: 1,
      freshness: 'current',
      kind: 'analogy',
      // 계약: 기존 필드는 공통 발상과 첫 대응 항목의 근거로 채운다
      evidenceA: mappings[0].evidenceA,
      evidenceB: mappings[0].evidenceB,
      externalKnowledge: null,
      conclusion: c.idea,
      relatedKeywords: [],
      analogy: {
        idea: c.idea,
        mappings,
        difference: c.difference,
        headingPathA: c.headingPathA,
        headingPathB: c.headingPathB,
      },
    })
  }
}

/**
 * 개발자 대시보드의 실행 기록 (DeveloperAnalysisJob.analogy)과 AI 단계. --developer-demo와 --analogy를 함께 줄 때 작업에 붙는다.
 * 여러 끝난 모양을 돌아가며 준다. 일부 작업은 기능이 꺼져 있던 때처럼 기록이 없다.
 * @param {number} i 작업 번호(0부터) @param {'pending' | 'running' | 'succeeded' | 'failed'} status @param {string} createdAt
 * @returns {{ analogy?: any, stages: any[] }}
 */
export function demoAnalogyRun(i, status, createdAt) {
  if (status === 'pending' || status === 'running' || i % 5 === 4) return { stages: [] }
  /** @type {any[]} */
  const shapes = [
    {
      status: 'completed',
      reason: null,
      queries: 14,
      candidates: 1830,
      attempts: 4,
      cards: 3,
      durationMs: 86_400,
      inputTokens: 148_000,
      outputTokens: 7200,
      feedback: { understood: 2, known: 0, confused: 1 },
    },
    {
      status: 'completed',
      reason: null,
      queries: 6,
      candidates: 412,
      attempts: 2,
      cards: 0,
      durationMs: 31_900,
      inputTokens: 52_000,
      outputTokens: 2100,
      feedback: { understood: 0, known: 0, confused: 0 },
    },
    {
      status: 'partial',
      reason: 'TIMEOUT',
      queries: 24,
      candidates: 2140,
      attempts: 6,
      cards: 1,
      durationMs: 300_000,
      inputTokens: 212_000,
      outputTokens: 9800,
      feedback: { understood: 1, known: 0, confused: 0 },
    },
    {
      status: 'skipped',
      reason: 'CARD_LIMIT',
      queries: 0,
      candidates: 0,
      attempts: 0,
      cards: 0,
      durationMs: 0,
    },
    {
      status: 'partial',
      reason: 'YIELDED',
      queries: 9,
      candidates: 960,
      attempts: 1,
      cards: 0,
      durationMs: 18_700,
      inputTokens: 34_000,
      outputTokens: 1200,
      feedback: { understood: 0, known: 0, confused: 0 },
    },
    {
      status: 'failed',
      reason: 'INVALID_RESPONSE',
      queries: 12,
      candidates: 1210,
      attempts: 3,
      cards: 0,
      durationMs: 42_300,
      feedback: { understood: 0, known: 0, confused: 0 },
    },
    {
      status: 'skipped',
      reason: 'NO_CANDIDATES',
      queries: 5,
      candidates: 0,
      attempts: 0,
      cards: 0,
      durationMs: 0,
    },
  ]
  const analogy = shapes[i % shapes.length]
  const stages =
    analogy.attempts > 0
      ? [
          {
            stageKey: `analogy:map:${demoId(`stage|${i}`).slice(0, 8)}`,
            operation: 'ANALOGY_MAPPINGS',
            attempts: analogy.status === 'failed' ? 3 : 1,
            durationMs: analogy.status === 'failed' ? 0 : 9100,
            completed: analogy.status !== 'failed',
            createdAt,
          },
        ]
      : []
  return { analogy, stages }
}
