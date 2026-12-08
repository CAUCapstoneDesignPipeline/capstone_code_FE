// 로그인 튜토리얼의 예시 작업 공간이 쓰는 고정 데이터와 메모리 상태.
// 문장은 랜딩에 공개된 것만 쓴다 (landing/content.ts의 EXAMPLE·SECOND_EXAMPLE, EvidenceDemo의 노트 본문).
// 모든 id는 TUTORIAL_ID_PREFIX로 시작해 가로채기가 튜토리얼 요청만 골라 맡는다.
import type {
  Bridge,
  BridgeGraph,
  BridgeTopic,
  BridgeTopicRef,
  Capabilities,
  Features,
  Note,
  NoteSummary,
  OpenRecommendation,
  OpenRecommendationList,
  Recommendation,
  RecommendationEvidence,
  Topic,
  TopicList,
} from '../../api'
import { EXAMPLE, SECOND_EXAMPLE } from '../landing/content'
import type { RecommendationAnswer } from '../../lib/recommendations'
import { hasTutorialId, TUTORIAL_ID_PREFIX } from '../../lib/tutorialIds'
import type { TutorialCardId, TutorialTarget } from './types'

export { hasTutorialId, TUTORIAL_ID_PREFIX }

const id = (n: number) => `${TUTORIAL_ID_PREFIX}${String(n).padStart(12, '0')}`

const CREATED_AT = '2026-03-02T00:00:00Z'

export const TUTORIAL_TOPIC_IDS = {
  database: id(101),
  os: id(102),
  dataStructure: id(103),
  architecture: id(104),
} as const

export const TUTORIAL_NOTE_IDS = {
  bufferPool: id(201),
  pageCache: id(202),
  array2d: id(203),
  locality: id(204),
} as const

export const TUTORIAL_RECOMMENDATION_IDS: Record<TutorialCardId, string> = {
  'buffer-cache': id(301),
  'row-major': id(302),
}

/** 처음 여는 노트 (「버퍼 풀」) */
export const TUTORIAL_START_NOTE_ID = TUTORIAL_NOTE_IDS.bufferPool

/** 챗봇의 미리 써 둔 답. 무엇을 묻든 같다 */
export const TUTORIAL_CHAT_ANSWER =
  '2차원 배열은 행 우선으로 저장돼요. 같은 행의 원소끼리 메모리에서 이웃해 있다는 뜻이에요. 가까운 주소를 이어서 읽으면 캐시를 잘 쓰니까, 행 단위로 순회하면 이웃한 원소를 차례로 읽게 돼요. 열 단위로 순회하면 매번 멀리 떨어진 주소로 건너뛰게 됩니다.'

// 주제 넷. colorSlot을 채워 두어 색 칸을 서버로 올려 보내지 않는다
const TOPICS: readonly Topic[] = [
  { id: TUTORIAL_TOPIC_IDS.database, name: '데이터베이스' },
  { id: TUTORIAL_TOPIC_IDS.os, name: '운영체제' },
  { id: TUTORIAL_TOPIC_IDS.dataStructure, name: '자료구조' },
  { id: TUTORIAL_TOPIC_IDS.architecture, name: '컴퓨터구조' },
].map((t, i) => ({
  ...t,
  parentId: null,
  sortOrder: i,
  noteCount: 1,
  colorSlot: i + 1,
  createdAt: CREATED_AT,
}))

/** 문단 사이를 빈 줄로 잇는다. 넷째 줄은 랜딩 데모에서 제목으로 보이는 줄이다 */
const paragraphs = (lines: readonly string[]) =>
  lines.map((line, i) => (i === 3 ? `## ${line}` : line)).join('\n\n')

// 노트 넷. 「버퍼 풀」·「페이지 캐시」는 랜딩 EvidenceDemo의 여섯 줄 그대로이고, 나머지 둘은 근거 문장만 둔다
const NOTE_SEEDS: readonly { id: string; topicId: string; title: string; body: string }[] = [
  {
    id: TUTORIAL_NOTE_IDS.bufferPool,
    topicId: TUTORIAL_TOPIC_IDS.database,
    title: EXAMPLE.a.noteTitle,
    body: paragraphs([
      '디스크에서 읽은 페이지를 메모리에 두고 다시 쓴다.',
      '찾는 페이지가 없으면 디스크에서 읽어 빈 프레임에 올린다.',
      '자리가 없으면 교체 정책으로 내보낼 페이지를 고른다.',
      '쓰기',
      EXAMPLE.a.quote,
      '고친 페이지는 dirty로 표시하고 나중에 디스크에 쓴다.',
    ]),
  },
  {
    id: TUTORIAL_NOTE_IDS.pageCache,
    topicId: TUTORIAL_TOPIC_IDS.os,
    title: EXAMPLE.b.noteTitle,
    body: paragraphs([
      '파일을 읽을 때 커널이 디스크 블록을 메모리에 남겨 둔다.',
      '같은 파일을 다시 읽으면 디스크 대신 메모리에서 가져온다.',
      '쓰기도 먼저 메모리에 하고 나중에 디스크로 내보낸다.',
      '정리',
      EXAMPLE.b.quote,
      '메모리가 모자라면 오래 쓰지 않은 페이지부터 비운다.',
    ]),
  },
  {
    id: TUTORIAL_NOTE_IDS.array2d,
    topicId: TUTORIAL_TOPIC_IDS.dataStructure,
    title: '2차원 배열',
    body: SECOND_EXAMPLE.a.quote,
  },
  {
    id: TUTORIAL_NOTE_IDS.locality,
    topicId: TUTORIAL_TOPIC_IDS.architecture,
    title: '공간 지역성',
    body: SECOND_EXAMPLE.b.quote,
  },
]

const INITIAL_VERSION = 1

function initialNotes(): Note[] {
  return NOTE_SEEDS.map((n) => ({
    ...n,
    version: INITIAL_VERSION,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
  }))
}

/** 노트 본문에서 quote가 처음 나온 자리로 근거를 만든다. 분석 당시 version은 처음 version이다 */
function evidence(noteId: string, quote: string): RecommendationEvidence {
  const note = NOTE_SEEDS.find((n) => n.id === noteId)!
  const start = note.body.indexOf(quote)
  if (start < 0) throw new Error(`튜토리얼 근거 문장이 노트에 없습니다: ${quote}`)
  return {
    noteId,
    noteTitle: note.title,
    noteVersion: INITIAL_VERSION,
    startOffset: start,
    endOffset: start + quote.length,
    quote,
  }
}

/** 두 카드. 순서가 패널에서 보이는 순서다 */
export const TUTORIAL_CARDS: readonly { card: TutorialCardId; recommendation: Recommendation }[] = [
  {
    card: 'buffer-cache',
    recommendation: {
      id: TUTORIAL_RECOMMENDATION_IDS['buffer-cache'],
      revision: 1,
      freshness: 'current',
      evidenceA: evidence(TUTORIAL_NOTE_IDS.bufferPool, EXAMPLE.a.quote),
      evidenceB: evidence(TUTORIAL_NOTE_IDS.pageCache, EXAMPLE.b.quote),
      externalKnowledge: null,
      conclusion: EXAMPLE.conclusion,
      relatedKeywords: [],
    },
  },
  {
    card: 'row-major',
    recommendation: {
      id: TUTORIAL_RECOMMENDATION_IDS['row-major'],
      revision: 1,
      freshness: 'current',
      evidenceA: evidence(TUTORIAL_NOTE_IDS.array2d, SECOND_EXAMPLE.a.quote),
      evidenceB: evidence(TUTORIAL_NOTE_IDS.locality, SECOND_EXAMPLE.b.quote),
      externalKnowledge: null,
      conclusion: SECOND_EXAMPLE.conclusion,
      relatedKeywords: [],
    },
  },
]

/** 추천 id → 카드 이름. 튜토리얼 카드가 아니면 null */
export function tutorialCardOf(recommendationId: string): TutorialCardId | null {
  return TUTORIAL_CARDS.find((c) => c.recommendation.id === recommendationId)?.card ?? null
}

/** 근거(노트와 문장)가 나온 카드. 근거 A·B 어느 쪽이든 찾는다 */
export function tutorialCardOfEvidence(
  e: Pick<RecommendationEvidence, 'noteId' | 'quote'>,
): TutorialCardId | null {
  const hit = TUTORIAL_CARDS.find(({ recommendation: r }) =>
    [r.evidenceA, r.evidenceB].some((x) => x.noteId === e.noteId && x.quote === e.quote),
  )
  return hit?.card ?? null
}

/** 카드의 결론을 넣는 노트 (근거 A의 노트). 패널이 이 노트를 볼 때 카드가 보인다 */
export function tutorialCardNoteId(card: TutorialCardId): string {
  return TUTORIAL_CARDS.find((c) => c.card === card)!.recommendation.evidenceA.noteId
}

// --- 메모리 상태 ---

/** 카드에 남긴 답과 그 시각 */
export interface TutorialAnswer {
  action: RecommendationAnswer
  at: string
}

/** 예시 작업 공간 하나의 메모리 상태. 튜토리얼이 닫히면 버린다 */
export interface TutorialState {
  topics: Topic[]
  notes: Map<string, Note>
  /** 추천 id → 마지막 답 */
  answers: Map<string, TutorialAnswer>
}

export function createTutorialState(): TutorialState {
  return {
    topics: TOPICS.map((t) => ({ ...t })),
    notes: new Map(initialNotes().map((n) => [n.id, n])),
    answers: new Map(),
  }
}

/** 최종 답(이해함·알고 있던 내용)을 받은 카드인지. 이해가 안 됨은 패널에 남는다 */
export function isFinallyAnswered(state: TutorialState, card: TutorialCardId): boolean {
  const action = state.answers.get(TUTORIAL_RECOMMENDATION_IDS[card])?.action
  return action === 'understood' || action === 'known'
}

/** 카드의 두 근거 노트 */
function cardNoteIds(card: TutorialCardId): string[] {
  const r = TUTORIAL_CARDS.find((c) => c.card === card)!.recommendation
  return [r.evidenceA.noteId, r.evidenceB.noteId]
}

/**
 * 단계가 바뀔 때 패널이 볼 노트. 편집기에 열린 노트(current)가 그 카드의 근거 노트면 그대로 두고 패널만 그 노트를 본다
 * (카드는 패널의 노트에 넣으므로, 근거를 눌러 간 노트에서도 바로 넣을 수 있다). 아니면 카드의 노트를 연다.
 * - card: 첫 카드 (이미 최종 답을 했으면 둘째 카드)
 * - confused: 둘째 카드는 다른 두 노트의 추천이라 그 노트를 연다
 * 바꿀 필요가 없으면 null
 */
export function tutorialNoteForTarget(
  state: TutorialState,
  target: TutorialTarget | null,
  current: string | null = null,
): string | null {
  const card: TutorialCardId | null =
    target === 'card'
      ? !isFinallyAnswered(state, 'buffer-cache')
        ? 'buffer-cache'
        : !isFinallyAnswered(state, 'row-major')
          ? 'row-major'
          : null
      : target === 'confused' && !isFinallyAnswered(state, 'row-major')
        ? 'row-major'
        : null
  if (!card) return null
  if (current !== null && cardNoteIds(card).includes(current)) return current
  return tutorialCardNoteId(card)
}

/**
 * 단계에 맞춰 바꿀 화면: 패널이 볼 노트와, 편집기도 옮겨야 하면 편집기의 노트(아니면 null).
 * 넣기(card)는 편집기의 노트에 넣으므로 편집기도 그 노트를 연다.
 * 이해가 안 됨(confused)은 패널만 둘째 카드의 노트를 보고 편집기는 그대로 둔다 (2단계에서 넣은 결론을 계속 본다.
 * 근거로 다른 노트에 간 뒤의 메인 화면처럼 패널과 편집기의 노트가 다를 수 있다). 바꿀 것이 없으면 null
 */
export function tutorialViewForTarget(
  state: TutorialState,
  target: TutorialTarget | null,
  current: string | null,
): { panelNoteId: string; editorNoteId: string | null } | null {
  const noteId = tutorialNoteForTarget(state, target, current)
  if (!noteId) return null
  const moveEditor = target === 'card' && noteId !== current
  return { panelNoteId: noteId, editorNoteId: moveEditor ? noteId : null }
}

// --- 조회 응답 ---

export const TUTORIAL_CAPABILITIES: Capabilities = {
  // 분석 상태는 보이지 않는다. 추천·그래프만 켠다
  analysisEnabled: false,
  graphEnabled: true,
  discoveriesEnabled: true,
}

/** 비슷한 개념 추천·전에 배운 내용 알림·연결한 노트는 모두 끈다. 사이드바의 "전체 그래프"는 graph_v2가 켜져야 보인다 */
export const TUTORIAL_FEATURES: Features = {
  graphV2Enabled: true,
  graphV2StarfieldEnabled: false,
  graphV2SandEnabled: false,
}

export function topicList(state: TutorialState): TopicList {
  return { topics: state.topics.map((t) => ({ ...t })), unassignedNoteCount: 0 }
}

export function noteSummary(note: Note): NoteSummary {
  return {
    id: note.id,
    topicId: note.topicId,
    title: note.title,
    version: note.version,
    snippet: note.body.slice(0, 80),
    updatedAt: note.updatedAt,
  }
}

/** 노트 목록. topicId가 undefined면 모두, null이면 미분류 */
export function noteSummaries(
  state: TutorialState,
  filter: { topicId?: string | null; q?: string } = {},
): NoteSummary[] {
  return [...state.notes.values()]
    .filter((n) => filter.topicId === undefined || n.topicId === filter.topicId)
    .filter((n) => !filter.q || n.title.includes(filter.q) || n.body.includes(filter.q))
    .map(noteSummary)
}

function topicRef(state: TutorialState, noteId: string): BridgeTopicRef {
  const topicId = state.notes.get(noteId)?.topicId
  const topic = state.topics.find((t) => t.id === topicId)
  return topic ? { id: topic.id, name: topic.name } : { id: 'none', name: '미분류' }
}

/** 답할 수 있는 추천: 최종 답을 받지 않은 카드. 이해가 안 됨만 남긴 카드는 confused로 남는다 */
export function openRecommendations(state: TutorialState): OpenRecommendationList {
  const recommendations: OpenRecommendation[] = TUTORIAL_CARDS.filter(
    ({ card }) => !isFinallyAnswered(state, card),
  ).map(({ recommendation: r }) => ({
    ...r,
    status: state.answers.get(r.id)?.action === 'confused' ? 'confused' : 'pending',
    topicA: topicRef(state, r.evidenceA.noteId),
    topicB: topicRef(state, r.evidenceB.noteId),
    createdAt: CREATED_AT,
    answeredSameNotes: 0,
  }))
  return { recommendations }
}

/** 노트가 근거인 답할 수 있는 추천 (추천 작업의 결과) */
export function recommendationsForNote(state: TutorialState, noteId: string): Recommendation[] {
  return TUTORIAL_CARDS.filter(
    ({ card, recommendation: r }) =>
      !isFinallyAnswered(state, card) &&
      (r.evidenceA.noteId === noteId || r.evidenceB.noteId === noteId),
  ).map(({ recommendation }) => recommendation)
}

/**
 * 전체 그래프의 연결: 주제 넷과 사용자가 이 튜토리얼에서 답한 카드만. 답하지 않은 카드는 확인 전 연결로도 넣지 않는다
 */
export function bridgeGraph(state: TutorialState): BridgeGraph {
  const bridges: Bridge[] = TUTORIAL_CARDS.flatMap(({ recommendation: r }) => {
    const answer = state.answers.get(r.id)
    if (!answer) return []
    const a = topicRef(state, r.evidenceA.noteId)
    const b = topicRef(state, r.evidenceB.noteId)
    return [
      {
        id: r.id,
        revision: r.revision,
        status: answer.action,
        answeredAt: answer.at,
        conclusion: r.conclusion,
        relatedKeywords: r.relatedKeywords,
        a: { topic: a, evidence: r.evidenceA },
        b: { topic: b, evidence: r.evidenceB },
        externalKnowledge: r.externalKnowledge,
        crossTopic: a.id !== b.id,
        evidenceLost: false,
      },
    ]
  })
  bridges.sort((x, y) => y.answeredAt.localeCompare(x.answeredAt))
  const topics: BridgeTopic[] = state.topics.map((t) => {
    const touching = bridges.filter((l) => l.a.topic.id === t.id || l.b.topic.id === t.id)
    const internal = touching.filter((l) => !l.crossTopic)
    return {
      id: t.id,
      name: t.name,
      noteCount: [...state.notes.values()].filter((n) => n.topicId === t.id).length,
      crossCount: touching.length - internal.length,
      internalCount: internal.length,
      confusedCount: touching.filter((l) => l.status === 'confused').length,
    }
  })
  const count = (status: Bridge['status']) => bridges.filter((l) => l.status === status).length
  return {
    topics,
    unassigned: { noteCount: 0, crossCount: 0, internalCount: 0, confusedCount: 0 },
    bridges,
    pending: [],
    pendingNotes: [],
    summary: {
      understood: count('understood'),
      confused: count('confused'),
      known: count('known'),
      evidenceLost: 0,
      pending: 0,
    },
  }
}
