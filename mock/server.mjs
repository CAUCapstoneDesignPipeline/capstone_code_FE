// @ts-check
// 데이터를 메모리에 기억하는 가짜 서버. BE 연결 전 개발용이며 docs/api/openapi.yaml(v0.3, 그래프·추천은 v0.4.0-draft)과 docs/api/rules.md를 따른다.
// 추천(사용자가 모르는 지식)은 fakeRecommend.mjs의 규칙으로 흉내 낸다.
// 분석·그래프(draft)는 fakeAnalysis.mjs의 규칙으로 흉내 낸다.
// 로그인은 개발용 로그인만 있다 (GET /auth/providers의 devTokenEnabled: true). 사용자는 한 명이다.
// 서버를 끄면 데이터는 사라진다. 계약 모양만 확인하려면 `npm run mock:prism`.
//
// 실행: npm run mock [-- --legacy-topic-colors --developer-demo --developer-empty --port 4010 --delay 300 --analysis-debounce 5000 --analysis-run 1500 --fail-analysis --ai-off --external-knowledge --chat-off --fail-feedback --fail-note-save --fail-export --cut-export --fail-account-delete --batch-max-waiting 1000 --galaxy-demo --graph-v2-demo many --analogy --reminder --connections-home --folder-link --login-tutorial --in-note-find --note-card-limit 1 --conversion --convert-handwriting --conversion-page-limit 200 --conversion-used-pages 37 --conversion-no-provider]
//   --delay: 모든 응답을 늦춘다 (ms). "저장 중" 상태나 요청 겹침을 볼 때 쓴다.
//   --analysis-debounce: 저장 후 분석을 시작하기까지 (ms, 기본 5000). --analysis-run: 분석에 걸리는 시간 (ms, 기본 1500)
//   --fail-analysis: AI 서버가 꺼진 것처럼 분석이 모두 실패한다 (시연 6번). 추천 작업도 outcome RECOMMENDATION_FAILED로 끝난다.
//   --external-knowledge: 추천에 예시 외부 지식을 넣는다. 기본은 지금 AI처럼 null이다 (AI #19).
//   --fail-feedback: 추천 카드의 답(POST /recommendations/{id}/feedback)이 모두 500 INTERNAL. 노트에 끌어다 놓은 뒤
//   '이해함'을 보내지 못하는 경우(다시 보내기 → 카드 위 안내)를 볼 때 쓴다 (Issue #43).
//   --fail-note-save: 노트 저장(PUT /notes/{id})이 모두 500 INTERNAL. 카드를 넣은 뒤 저장이 실패하는 경우
//   (카드 위 "아직 저장되지 않았어요" → 다시 시도)를 볼 때 쓴다 (Issue #43).
//   --fail-export: 내보내기(GET /account/export)가 모두 500 INTERNAL (내보내기 창의 실패 안내와 다시 내려받기를 볼 때 쓴다, docs #63).
//   --cut-export: 내보내기가 200으로 받기 시작한 뒤 중간에 끊긴다 (zip을 쓰는 도중 실패하면 서버가 오류 본문 없이 연결을 끊는다, docs #65).
//   --batch-max-waiting <n>: 계정의 일괄 분석 대기 상한 (기본 1000). 줄이면 일괄 접수가 일부만 받는다(accepted가 대상보다 적다).
//   --fail-account-delete: 탈퇴(POST /account/delete)가 모두 500 INTERNAL. 확인 문구를 맞게 넣어도 계정은 그대로 남는다.
//   --chat-off: 추천 챗봇이 503 AI_UNAVAILABLE. 챗봇에 '끊김'이 든 질문을 보내면 답 중간에 CHAT_INTERRUPTED로 끊긴다.
//   챗봇 413(CHAT_INPUT_TOO_LARGE)은 카드와 대화가 60,000자를 넘을 때다.
//   --galaxy-demo: Galaxy 그래프(GET /graph/topics, 계약 TopicGraph · BE #143)를 준다. 시작할 때 데모 주제·노트를 만든다.
//   주제 계층은 저장소(사이드바)를 따르고, 키워드·연결은 fakeGalaxy.mjs의 고정 데이터다. 없으면 이 경로는 404다
//   (경로가 없는 서버. 앱은 페이지 그래프로 돌아간다). Galaxy 검색(GET /graph/search?q=, 계약 GraphSearch · BE #144)도 이 옵션일 때만 있다.
//   --graph-v2-demo [default|empty|pending|one|single|many|notes]: 전체 그래프 v2(GET /graph/bridges, 계약 BridgeGraph)와 기능 플래그
//   (GET /features, GET /developer/features, PUT /developer/features/graph_v2)를 준다. 시작할 때 데모 주제·노트를 만든다.
//   플래그 graph_v2는 메모리에 두고 처음에는 꺼져 있어 /graph/bridges가 404 NOT_FOUND다. PUT으로 켜면 200이다.
//   플래그 graph_v2_starfield(다크 모드 3D 별 무리 배경)와 graph_v2_sand(라이트 모드 모래알 배경)도 같은 방법으로 켜고 끈다.
//   변형은 fakeBridges.mjs 맨 위 주석에 있다 (연결 0개·1개, 주제 1개, 주제 12개). 이 옵션이 없으면 /features는 graphV2Enabled: false다.
//   --legacy-topic-colors: 시작할 때 만든 데모 주제의 색 칸(colorSlot)을 비운다. 색 칸이 생기기 전(BE #204 이전) 주제처럼 두고
//   앱이 브라우저에 기억한 칸을 한 번 PATCH로 올려 보내는지 볼 때 쓴다.
//   --ai-off: 지금 BE(AI-off)처럼 GET /capabilities가 모두 false, 분석 요청은 503 AI_UNAVAILABLE, 그래프·추천 경로는 404.
//   --analogy: 비슷한 개념 추천(docs #55, 팀 확인 전 제안)을 켠다. GET /features에 analogyEnabled: true, 추천 작업·목록에 새 결론 카드 뒤로
//   kind=analogy 카드 3장(이더넷↔CPU 스케줄링, 버퍼 풀 교체↔가상 메모리, ARP 캐시↔TLB. 시작할 때 가짜 노트 5개를 만든다), 그래프 v2 연결의 kind·analogy,
//   기능 플래그 analogy(GET·PUT /developer/features/analogy, audience), --developer-demo의 작업 상세에 실행 기록을 준다. 자세한 내용은 fakeAnalogy.mjs 맨 위 주석.
//   플래그를 PUT으로 끄면 analogyEnabled와 모든 kind·analogy·카드가 사라지고 옵션이 없을 때와 같다. 없으면 이 옵션이 생기기 전과 응답이 같다.
//   --reminder: 전에 배운 내용 알림(docs #59, 팀 확인 전 제안)을 켠다. GET /features에 reminderEnabled: true, 가짜 노트 6개(그 가운데 알림이 있는 노트 둘),
//   GET /notes/{id}/reminders, POST /reminders/dismissals(그만 보기), POST /reminders/events(열람 기록, 메모리에 쌓임), 기능 플래그 reminder(GET·PUT
//   /developer/features/reminder, audience). 플래그를 PUT으로 끄면 reminderEnabled가 없고 조회는 빈 목록, 나머지 둘은 404다. 없으면 이 옵션이 생기기 전과 응답이 같다
//   (새 경로 셋은 404). 데모 주제 일부에 수강 학기(termYear·term, docs #61)가 들어 있고 알림의 timing은 그 학기로 가린다(앞이면 earlier, 같거나 한쪽이 없으면 unknown, 뒤면 뺀다).
//   주제의 학기를 PATCH로 고치면 다음 조회에 바로 반영된다. 자세한 내용은 fakeReminder.mjs 맨 위 주석.
//   --login-tutorial: 로그인 튜토리얼(FE #168, 팀 확인 전 제안)을 켠다. GET /features에 loginTutorialEnabled: true, 기능 플래그 login_tutorial(GET·PUT
//   /developer/features/login_tutorial, audience)을 준다. 플래그를 PUT으로 끄면 loginTutorialEnabled가 없다. 없으면 이 옵션이 생기기 전과 응답이 같다.
//   --in-note-find: 노트 안에서 찾기(FE #171, docs #73 제안). GET /features에 inNoteFindEnabled: true, 기능 플래그 in_note_find(GET·PUT
//   /developer/features/in_note_find, audience)를 준다. 플래그를 PUT으로 끄면 inNoteFindEnabled가 없다.
//   없으면 GET /features가 이 옵션이 생기기 전과 같다. 노트 검색(GET /notes?q=)이 검색어의 앞뒤 공백을 지우고 찾는 것은 이 옵션과
//   상관없이 늘 그렇다 (계약 q 설명 "앞뒤 공백을 지운 뒤", 같은 때 고쳤다).
//   --connections-home · --folder-link · --note-card-limit <1~5> · --conversion: 연결한 노트(docs #63, 팀 확인 전 제안). 기능 플래그 connections_home(찾은 연결: 예시 노트,
//   분석 진행 현황·일괄 접수, 추천의 noteCardLimit·checkRank)과 folder_link(폴더 연결과 동기화)를 따로 켠다(PUT /developer/features/{key}로 끄고 켠다).
//   --conversion은 GET /features의 conversionEnabled와 가져오기 변환(PDF 텍스트)을 준다. 연결 목록·끊기, 예시 노트 지우기, 내보내기, 탈퇴는 플래그와 무관하게 늘 있고,
//   연결된 노트의 고치기·옮기기는 409 NOTE_READ_ONLY다. 옵션이 없으면 만드는 경로는 404라 이 기능이 생기기 전과 응답이 같다. 자세한 내용은 fakeConnections.mjs·fakeConversion.mjs 맨 위 주석.
//   --convert-handwriting: 필기 변환(docs #73 제안)을 켠다. --conversion도 함께 켠 것으로 본다. GET /features에 convertHandwritingEnabled: true, 기능 플래그
//   convert_handwriting(GET·PUT /developer/features/convert_handwriting, audience), GET /conversion-usage, POST /conversions의 handwritten: true를 준다.
//   handwritten: true인 변환은 쪽마다 조금씩 진행(progress)한 뒤 route handwriting인 쪽, [읽지 못함]이 든 Markdown, unknownRegions, 실패한 쪽 하나가 섞인 결과가 된다.
//   플래그를 PUT으로 끄면 convertHandwritingEnabled가 없고 handwritten: true는 400, GET /conversion-usage는 404다. 없으면 이 옵션이 생기기 전과 응답이 같다.
//   --conversion-page-limit <n>: 계정의 한 달 필기 변환 쪽 수 한도 (기본 0, 한도 없음). 넘게 되는 요청은 409 CONVERSION_PAGE_LIMIT_EXCEEDED다.
//   --conversion-used-pages <n>: 이번 달에 이미 쓴 쪽 수의 시작값 (기본 0). 끝난 필기 작업에서 옮긴 쪽이 여기에 더해진다.
//   --conversion-no-provider: GET /conversion-usage에 externalProvider가 없고 handwritten: true는 503 CONVERSION_UNAVAILABLE이다 (서버가 필기의 길을 받지 않는 상태).
//   올리는 파일의 한도는 30MiB·60쪽이다 (--conversion이면 필기 변환과 상관없이).

import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'
import { createAnalysisQueue, createConceptRegistry } from './fakeAnalysis.mjs'
import { CHAT_INPUT_MAX_CHARS, chatEvents, invalidChatRequest } from './fakeChat.mjs'
import { createAnalogyFlag, seedAnalogyDemo } from './fakeAnalogy.mjs'
import { createReminderFlag, seedReminderDemo } from './fakeReminder.mjs'
import {
  DEFAULT_ACCOUNT_LINKED_NOTES,
  DEFAULT_BATCH_MAX_WAITING,
  DEFAULT_SYNC_LIMITS,
  createConnectionFlags,
  createConnections,
  emptyConnectionsConfig,
} from './fakeConnections.mjs'
import { createConversions, parseMultipartFile } from './fakeConversion.mjs'
import { createDeveloperDemo } from './fakeDeveloper.mjs'
import { GRAPH_V2_VARIANTS, seedBridgesDemo } from './fakeBridges.mjs'
import { seedGalaxyDemo } from './fakeGalaxy.mjs'
import { createRecommendationQueue } from './fakeRecommend.mjs'
import { HttpError, invalid, notFound } from './httpError.mjs'

/**
 * colorSlot: 주제 색 칸 1~24 (docs api/rules.md "주제 색", BE #204). 최상위 주제만 값을 가진다.
 * termYear·term: 수강 학기 (docs api/rules.md "수강 학기", docs #61). 학기를 적은 최상위 주제에만 두 필드가 함께 있고, 없으면 키가 없다(null로 두지 않는다).
 * @typedef {'first' | 'summer' | 'second' | 'winter'} TermName
 * @typedef {{ id: string, parentId: string | null, name: string, sortOrder: number, colorSlot: number | null, termYear?: number, term?: TermName, createdAt: string }} Topic
 * @typedef {{ id: string, topicId: string | null, title: string, body: string, version: number, createdAt: string, updatedAt: string }} Note
 * stream이 있으면 본문 대신 SSE 이벤트를 차례로 보낸다 (추천 챗봇).
 * raw가 있으면 JSON 대신 파일을 보낸다 (내보내기 zip, 내려받기). raw.cut이면 앞부분만 보내고 연결을 끊는다 (--cut-export).
 * @typedef {{ status: number, body?: unknown, cookie?: string, stream?: { event: string, data: unknown }[], raw?: { contentType: string, body: Buffer, headers: Record<string, string>, cut?: boolean } }} Reply
 */

const NAME_MAX = 50
/** 주제 색 칸 수 (앱 팔레트 --color-topic-1 ~ 24) */
const COLOR_SLOTS = 24
/** 수강 학기의 연도 범위와 학기 값 (docs Topic.termYear·term) */
const TERM_YEAR_MIN = 2000
const TERM_YEAR_MAX = 2100
const TERM_NAMES = ['first', 'summer', 'second', 'winter']
const TITLE_MAX = 200
const BODY_MAX = 1_000_000
const Q_MAX = 100
const SNIPPET_LEN = 80

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const now = () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')

/** 서버 규칙: NFC 정규화 후 앞뒤 공백 제거 */
const normalize = (/** @type {string} */ s) => s.normalize('NFC').trim()

/**
 * 주제 이름·노트 제목 검사
 * @param {unknown} value @param {string} field @param {string} label @param {number} max
 */
function checkName(value, field, label, max) {
  if (typeof value !== 'string') throw invalid(field, 'invalid', `${label}이 필요합니다.`)
  const name = normalize(value)
  if (!name) throw invalid(field, 'empty', `${label}을 입력하세요.`)
  if (name.includes('/'))
    throw invalid(field, 'contains_slash', `${label}에는 '/'를 쓸 수 없습니다.`)
  if ([...name].length > max)
    throw invalid(field, 'too_long', `${label}은 ${max}자까지 쓸 수 있습니다.`)
  return name
}

/** @param {unknown} value */
function checkBody(value) {
  if (typeof value !== 'string') throw invalid('body', 'invalid', '본문이 필요합니다.')
  if (value.length > BODY_MAX) throw invalid('body', 'too_long', '본문이 너무 깁니다.')
  return value.normalize('NFC')
}

/** @param {unknown} body */
function asObject(body) {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new HttpError(400, 'VALIDATION_FAILED', '요청 본문이 JSON 객체가 아닙니다.')
  }
  return /** @type {Record<string, unknown>} */ (body)
}

/** @param {string} text @param {string} q */
function snippet(text, q) {
  const flat = text.replace(/\s+/g, ' ').trim()
  if (!q) return flat.slice(0, SNIPPET_LEN)
  const at = flat.toLowerCase().indexOf(q.toLowerCase())
  if (at < 0) return flat.slice(0, SNIPPET_LEN)
  const start = Math.max(
    0,
    Math.min(at - Math.floor((SNIPPET_LEN - q.length) / 2), flat.length - SNIPPET_LEN),
  )
  return flat.slice(start, start + SNIPPET_LEN)
}

/**
 * analogy는 --analogy의 기능 플래그 (fakeAnalogy.mjs createAnalogyFlag). 없으면 비슷한 개념 추천이 없다
 * @param {import('./fakeAnalysis.mjs').AnalysisOptions} [analysisOptions]
 * @param {ReturnType<typeof createAnalogyFlag> | null} [analogy]
 * @param {import('./fakeConnections.mjs').ConnectionsConfig} [connectionsConfig] 연결한 노트(docs #63)의 옵션. 없으면 모두 꺼져 있다
 */
export function createStore(
  analysisOptions,
  analogy = null,
  connectionsConfig = emptyConnectionsConfig(),
) {
  /** @type {Map<string, Topic>} */
  const topics = new Map()
  /** @type {Map<string, Note>} */
  const notes = new Map()
  const analysis = createAnalysisQueue(
    {
      registry: createConceptRegistry(),
      getNote: (id) => notes.get(id),
      topicOf: (note) => {
        const topic = note.topicId ? topics.get(note.topicId) : undefined
        return topic ? { id: topic.id, name: topic.name } : { id: null, name: '미분류' }
      },
      now,
    },
    analysisOptions,
  )
  /** 노트가 지금 속한 최상위 주제 (미분류는 none) @param {string} noteId */
  const rootTopicOf = (noteId) => {
    const note = notes.get(noteId)
    let topic = note?.topicId ? topics.get(note.topicId) : undefined
    const seen = new Set()
    while (topic && topic.parentId && topics.has(topic.parentId) && !seen.has(topic.id)) {
      seen.add(topic.id)
      topic = topics.get(topic.parentId)
    }
    return topic ? { id: topic.id, name: topic.name } : { id: 'none', name: '미분류' }
  }
  /** 연결한 노트 (아래 store를 만든 뒤 채운다. 요청이 올 때만 쓰인다) */
  let conn = /** @type {ReturnType<typeof createConnections>} */ (
    /** @type {unknown} */ (undefined)
  )
  const recommendations = createRecommendationQueue(
    {
      getNote: (id) => notes.get(id),
      allNotes: () => [...notes.values()],
      now,
      topicOf: rootTopicOf,
      analogy,
      connections: { cardLimit: () => conn.cardLimit() },
    },
    {
      runMs: analysisOptions?.runMs,
      fail: analysisOptions?.fail,
      external: analysisOptions?.externalKnowledge,
    },
  )

  /** @param {string} id */
  const topicOr404 = (id) => {
    const t = topics.get(id)
    if (!t) throw notFound()
    return t
  }
  /** @param {string} id */
  const noteOr404 = (id) => {
    const n = notes.get(id)
    if (!n) throw notFound()
    return n
  }
  /** @param {string | null} topicId */
  const notesIn = (topicId) => [...notes.values()].filter((n) => n.topicId === topicId)

  /** 같은 주제(또는 미분류)에 같은 제목이 있으면 409 @param {string | null} topicId @param {string} title @param {string} [exceptId] */
  function assertTitleFree(topicId, title, exceptId) {
    if (notesIn(topicId).some((n) => n.title === title && n.id !== exceptId)) {
      const where = topicId === null ? '미분류' : '같은 주제'
      throw new HttpError(409, 'NOTE_TITLE_TAKEN', `${where}에 같은 제목의 노트가 있습니다.`, {
        titles: [title],
      })
    }
  }

  /** 그 부모 바로 아래 주제 (sortOrder 순, 같으면 이름순) @param {string | null} parentId */
  const childrenOf = (parentId) =>
    [...topics.values()]
      .filter((t) => t.parentId === parentId)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'ko'))

  /** 그 부모의 마지막 다음 순서 @param {string | null} parentId */
  const nextOrder = (parentId) => {
    const orders = childrenOf(parentId).map((t) => t.sortOrder)
    return orders.length ? Math.max(...orders) + 1 : 0
  }

  /** 같은 부모 안의 순서를 0부터 다시 매긴다 @param {string | null} parentId */
  const renumber = (parentId) => childrenOf(parentId).forEach((t, i) => void (t.sortOrder = i))

  /** 이름 중복은 같은 부모 안에서만 본다 @param {string | null} parentId @param {string} name @param {string} [exceptId] */
  function assertTopicNameFree(parentId, name, exceptId) {
    if (childrenOf(parentId).some((t) => t.name === name && t.id !== exceptId)) {
      throw new HttpError(409, 'TOPIC_NAME_TAKEN', '같은 이름의 주제가 있습니다.')
    }
  }

  /** 부모 주제 id. null·생략이면 최상위, 없는 주제면 404 @param {unknown} value */
  function checkParentId(value) {
    if (value === null || value === undefined) return null
    if (typeof value !== 'string')
      throw invalid('parentId', 'invalid', 'parentId가 올바르지 않습니다.')
    topicOr404(value)
    return value
  }

  /** @param {unknown} value */
  function checkTopicId(value) {
    if (value === null || value === undefined) return null
    if (typeof value !== 'string')
      throw invalid('topicId', 'invalid', 'topicId가 올바르지 않습니다.')
    topicOr404(value)
    return value
  }

  /** @param {Topic} t */
  const topicView = (t) => ({ ...t, noteCount: notesIn(t.id).length })

  /**
   * 최상위 주제가 쓰지 않는 가장 작은 색 칸. 없으면 null (docs api/rules.md "주제 색").
   * except는 지우거나 옮기는 주제라 그 주제의 칸은 빈 칸으로 센다 (다른 최상위 주제도 같은 칸이면 쓰는 중)
   * @param {string} [except]
   */
  function freeColorSlot(except) {
    const used = childrenOf(null)
      .filter((t) => t.id !== except)
      .map((t) => t.colorSlot)
    for (let slot = 1; slot <= COLOR_SLOTS; slot++) if (!used.includes(slot)) return slot
    return null
  }

  /**
   * 요청 본문의 수강 학기(termYear·term)를 검사한다 (docs api/rules.md "수강 학기"). 둘 다 안 보내면 undefined(그대로 둔다).
   * 둘 다 null이면 { clear: true }, 값이면 { termYear, term }. 하나만 보냈거나 한쪽만 null이면 400 (field는 빠졌거나 null인 쪽, reason invalid),
   * 학기가 허용 값이 아니면 invalid, 연도가 2000~2100 밖이거나 정수가 아니면 out_of_range. 하위 주제에 값을 보내는 not_root는 부르는 쪽이 본다.
   * 오류가 겹치면 형식 → 범위 → 주제 소유(404) → 최상위 여부 순이라 부르는 쪽은 주제를 찾기 전에 이것을 부른다
   * @param {Record<string, unknown>} body
   * @returns {{ clear: true } | { clear: false, termYear: number, term: TermName } | undefined}
   */
  function checkTerm(body) {
    const { termYear, term } = body
    if (termYear === undefined && term === undefined) return undefined
    if (termYear === null && term === null) return { clear: true }
    // field는 빠졌거나 null인 쪽이다. 한쪽이 빠지고 다른 쪽이 null이면 빠진 쪽을 가리킨다
    const missing = termYear === undefined ? 'termYear' : term === undefined ? 'term' : null
    if (missing) throw invalid(missing, 'invalid', '수강 학기는 연도와 학기를 함께 보내세요.')
    if (termYear === null || term === null)
      throw invalid(
        termYear === null ? 'termYear' : 'term',
        'invalid',
        '수강 학기는 연도와 학기를 함께 보내세요.',
      )
    // 형식(invalid)이 범위(out_of_range)보다 먼저다
    if (typeof term !== 'string' || !TERM_NAMES.includes(term))
      throw invalid('term', 'invalid', '학기는 1학기, 여름, 2학기, 겨울 가운데 고르세요.')
    if (
      !Number.isInteger(termYear) ||
      Number(termYear) < TERM_YEAR_MIN ||
      Number(termYear) > TERM_YEAR_MAX
    )
      throw invalid(
        'termYear',
        'out_of_range',
        `연도는 ${TERM_YEAR_MIN}년부터 ${TERM_YEAR_MAX}년 사이로 입력하세요.`,
      )
    return { clear: false, termYear: Number(termYear), term: /** @type {TermName} */ (term) }
  }

  /** 하위 주제에는 값이 있는 수강 학기를 받지 않는다. 둘 다 null은 받되 바꾸는 것이 없다 @param {ReturnType<typeof checkTerm>} t @param {string | null} parentId */
  function assertTermAllowed(t, parentId) {
    if (t && !t.clear && parentId !== null)
      throw invalid('termYear', 'not_root', '수강 학기는 최상위 주제에만 적을 수 있습니다.')
  }

  /** @param {Topic} topic @param {ReturnType<typeof checkTerm>} t */
  function applyTerm(topic, t) {
    if (!t) return
    if (t.clear) {
      delete topic.termYear
      delete topic.term
    } else {
      topic.termYear = t.termYear
      topic.term = t.term
    }
  }

  const store = {
    /** 연결한 노트 (fakeConnections.mjs) */
    get connections() {
      return conn
    },
    /** Galaxy 데모의 피드백 표시. @param {string} label */
    isKeywordConfused: (label) => recommendations.isKeywordConfused(label),
    /** Galaxy 데모의 지식 노드 (fakeRecommend answeredKnowledge·register) */
    answeredKnowledge: () => recommendations.answeredKnowledge(),
    /** @param {any} card @param {string | null} [action] */
    registerRecommendation: (card, action) => recommendations.register(card, action),
    /** 그래프 v2 데모의 연결: 답한 추천 (fakeRecommend answered) */
    answeredRecommendations: () => recommendations.answered(),
    /** GET /recommendations: 답할 수 있는 추천 전체 (docs api/rules.md "추천 노출과 답") */
    listRecommendations: () => {
      // noteCardLimit은 connections_home이 켜진 계정에만 온다 (꺼져 있으면 필드가 없다)
      const limit = conn.cardLimit()
      return {
        recommendations: recommendations.open(),
        ...(limit !== null && { noteCardLimit: limit }),
      }
    },

    /** 모든 깊이의 주제를 한 배열로. 앱이 parentId로 트리를 만든다 (docs Topic, BE #141) */
    listTopics() {
      /** @type {Topic[]} */
      const list = []
      /** @param {string | null} parentId */
      const walk = (parentId) =>
        childrenOf(parentId).forEach((t) => {
          list.push(t)
          walk(t.id)
        })
      walk(null)
      return { topics: list.map(topicView), unassignedNoteCount: notesIn(null).length }
    },

    /** @param {unknown} input */
    createTopic(input) {
      const body = asObject(input)
      const name = checkName(body.name, 'name', '주제 이름', NAME_MAX)
      const term = checkTerm(body)
      const parentId = checkParentId(body.parentId)
      assertTermAllowed(term, parentId)
      assertTopicNameFree(parentId, name)
      /** @type {Topic} */
      const topic = {
        id: randomUUID(),
        parentId,
        name,
        sortOrder: nextOrder(parentId),
        colorSlot: parentId === null ? freeColorSlot() : null,
        createdAt: now(),
      }
      applyTerm(topic, term)
      topics.set(topic.id, topic)
      return topicView(topic)
    },

    /**
     * 이름이나 색 칸, 수강 학기를 바꾼다. 보낸 값만 바꾸고 모두 없으면 400 (body empty).
     * 색은 1~24(out_of_range), 최상위 주제만(not_root). 다른 주제가 쓰는 칸도 고를 수 있다. 순서는 reorderTopics.
     * 수강 학기는 둘을 함께 보낸다(checkTerm). 둘 다 null이면 비우고 둘 다 안 보내면 그대로 둔다
     * @param {string} id @param {unknown} input
     */
    updateTopic(id, input) {
      const body = asObject(input)
      const hasName = body.name !== undefined && body.name !== null
      const hasColor = body.colorSlot !== undefined && body.colorSlot !== null
      const term = checkTerm(body)
      if (!hasName && !hasColor && !term) throw invalid('body', 'empty', '바꿀 내용을 보내세요.')
      const name = hasName ? checkName(body.name, 'name', '주제 이름', NAME_MAX) : null
      const slot = body.colorSlot
      if (hasColor && (!Number.isInteger(slot) || Number(slot) < 1 || Number(slot) > COLOR_SLOTS))
        throw invalid('colorSlot', 'out_of_range', '색은 1번부터 24번 사이에서 고르세요.')
      const topic = topicOr404(id)
      if (hasColor && topic.parentId !== null)
        throw invalid('colorSlot', 'not_root', '색은 최상위 주제만 바꿀 수 있습니다.')
      assertTermAllowed(term, topic.parentId)
      if (name !== null) {
        assertTopicNameFree(topic.parentId, name, id)
        topic.name = name
      }
      if (hasColor) topic.colorSlot = Number(slot)
      applyTerm(topic, term)
      return topicView(topic)
    },

    /** 이 필드가 생기기 전에 만든 주제처럼 색 칸을 모두 비운다 (--legacy-topic-colors, 브라우저 기록 올려 보내기 확인용) */
    forgetTopicColors() {
      for (const t of topics.values()) t.colorSlot = null
    },

    /**
     * 다른 주제 아래로(null이면 최상위로) 옮긴다. 하위 주제·노트는 따라간다. 새 부모의 마지막 순서로 들어간다.
     * 자기 자신·하위 주제 아래면 400 (reason cycle), 새 부모에 같은 이름이 있으면 409
     * @param {string} id @param {unknown} input
     */
    moveTopic(id, input) {
      const topic = topicOr404(id)
      const body = asObject(input)
      if (!('parentId' in body)) throw invalid('parentId', 'required', 'parentId가 필요합니다.')
      const parentId = checkParentId(body.parentId)
      for (let at = parentId; at !== null; at = topicOr404(at).parentId) {
        if (at === id)
          throw invalid('parentId', 'cycle', '자기 자신이나 하위 주제 아래로 옮길 수 없습니다.')
      }
      if (parentId === topic.parentId) return topicView(topic)
      assertTopicNameFree(parentId, topic.name, id)
      const from = topic.parentId
      // 하위 주제는 색을 갖지 않고, 최상위로 올라오면 그때 빈 칸을 받는다
      topic.colorSlot = parentId === null ? freeColorSlot(id) : null
      // 수강 학기는 아래로 옮기면 비우고, 다시 최상위가 되어도 채우지 않는다 (색 칸과 다르다)
      if (parentId !== null) applyTerm(topic, { clear: true })
      topic.sortOrder = nextOrder(parentId)
      topic.parentId = parentId
      renumber(from)
      renumber(parentId)
      return topicView(topic)
    },

    /**
     * 한 부모(parentId, 생략·null이면 최상위) 바로 아래 주제 id 전부를 원하는 순서대로 받는다.
     * 집합이 다르거나 부모가 없으면 409 TOPIC_ORDER_CONFLICT (details.current) @param {unknown} input
     */
    reorderTopics(input) {
      const body = asObject(input)
      const ids = body.topicIds
      const raw = body.parentId ?? null
      if (raw !== null && typeof raw !== 'string')
        throw invalid('parentId', 'invalid', 'parentId가 올바르지 않습니다.')
      /** @type {string | null} */
      const parentId = raw
      if (
        !Array.isArray(ids) ||
        ids.some((id) => typeof id !== 'string') ||
        new Set(ids).size !== ids.length
      ) {
        throw invalid('topicIds', 'invalid', '주제 순서가 올바르지 않습니다.')
      }
      const parentGone = parentId !== null && !topics.has(parentId)
      const siblings = new Set(childrenOf(parentId).map((t) => t.id))
      if (parentGone || ids.length !== siblings.size || ids.some((id) => !siblings.has(id))) {
        throw new HttpError(
          409,
          'TOPIC_ORDER_CONFLICT',
          '다른 곳에서 주제 목록이 바뀌었습니다. 목록을 새로 불러왔으니 다시 시도하세요.',
          { current: this.listTopics() },
        )
      }
      ids.forEach((id, i) => {
        ;/** @type {Topic} */ (topics.get(id)).sortOrder = i
      })
      return this.listTopics()
    },

    /**
     * 주제만 지운다. 바로 아래 하위 주제와 노트는 지운 주제의 부모로 한 단계 올린다 (최상위면 하위 주제는 최상위, 노트는 미분류).
     * 올라갈 곳에 같은 제목·이름이 있으면 아무것도 바꾸지 않고 409 (NOTE_TITLE_TAKEN details.titles · TOPIC_NAME_TAKEN details.names)
     * @param {string} id
     */
    deleteTopic(id) {
      const topic = topicOr404(id)
      const up = topic.parentId
      const where = up === null ? '미분류' : '상위 주제'
      const titles = new Set(notesIn(up).map((n) => n.title))
      const clashes = notesIn(id)
        .map((n) => n.title)
        .filter((title) => titles.has(title))
      if (clashes.length) {
        throw new HttpError(
          409,
          'NOTE_TITLE_TAKEN',
          `${where}에 같은 제목의 노트가 있어 주제를 삭제할 수 없습니다.`,
          { titles: clashes },
        )
      }
      const names = new Set(
        childrenOf(up)
          .filter((t) => t.id !== id)
          .map((t) => t.name),
      )
      const nameClashes = childrenOf(id)
        .map((t) => t.name)
        .filter((name) => names.has(name))
      if (nameClashes.length) {
        throw new HttpError(
          409,
          'TOPIC_NAME_TAKEN',
          '상위에 같은 이름의 주제가 있어 주제를 삭제할 수 없습니다.',
          { names: nameClashes },
        )
      }
      for (const n of notesIn(id)) n.topicId = up
      topics.delete(id)
      // 올라간 하위 주제는 부모의 마지막 순서로 붙는다. 최상위가 되면 차례로 빈 색 칸을 받는다
      let order = nextOrder(up)
      for (const child of childrenOf(id)) {
        child.parentId = up
        child.sortOrder = order++
        if (up === null) child.colorSlot = freeColorSlot(child.id)
      }
      renumber(up)
    },

    /** @param {URLSearchParams} params */
    listNotes(params) {
      const topicId = params.get('topicId')
      const q = params.get('q') ?? ''
      const sort = params.get('sort') ?? 'title'
      if ([...q].length > Q_MAX)
        throw invalid('q', 'too_long', `검색어는 ${Q_MAX}자까지 쓸 수 있습니다.`)
      if (sort !== 'title' && sort !== 'updated')
        throw invalid('sort', 'invalid', 'sort가 올바르지 않습니다.')

      let list = [...notes.values()]
      if (topicId === 'none') list = list.filter((n) => n.topicId === null)
      else if (topicId) list = list.filter((n) => n.topicId === topicId)
      const needle = q.normalize('NFC').trim().toLowerCase()
      if (needle) {
        list = list.filter(
          (n) => n.title.toLowerCase().includes(needle) || n.body.toLowerCase().includes(needle),
        )
      }
      list.sort((a, b) =>
        sort === 'updated'
          ? b.updatedAt.localeCompare(a.updatedAt)
          : a.title.localeCompare(b.title, 'ko'),
      )
      return {
        notes: list.map((n) => ({
          id: n.id,
          topicId: n.topicId,
          title: n.title,
          snippet: snippet(n.body, needle),
          version: n.version,
          updatedAt: n.updatedAt,
          ...conn.summaryExtras(n.id),
        })),
      }
    },

    /** @param {unknown} input */
    createNote(input) {
      const body = asObject(input)
      const title = checkName(body.title, 'title', '제목', TITLE_MAX)
      const text = body.body === undefined ? '' : checkBody(body.body)
      const topicId = checkTopicId(body.topicId)
      assertTitleFree(topicId, title)
      const at = now()
      /** @type {Note} */
      const note = {
        id: randomUUID(),
        topicId,
        title,
        body: text,
        version: 0,
        createdAt: at,
        updatedAt: at,
      }
      notes.set(note.id, note)
      if (text) analysis.inputChanged(note)
      return conn.noteView(note)
    },

    /** @param {string} id */
    getNote(id) {
      return conn.noteView(noteOr404(id))
    },

    /** @param {string} id @param {unknown} input */
    updateNote(id, input) {
      if (analysisOptions?.failNoteSave)
        throw new HttpError(500, 'INTERNAL', '노트를 저장하지 못했습니다. (--fail-note-save)')
      const body = asObject(input)
      const title = checkName(body.title, 'title', '제목', TITLE_MAX)
      const text = checkBody(body.body)
      if (!Number.isInteger(body.version) || /** @type {number} */ (body.version) < 0) {
        throw invalid('version', 'invalid', 'version이 필요합니다.')
      }
      const note = noteOr404(id)
      // 연결된 노트는 읽기 전용이다. 노트 소유를 확인한 바로 뒤, version 비교와 제목 중복 검사보다 먼저 본다
      const readOnly = conn.readOnlyError(id)
      if (readOnly) throw readOnly
      if (body.version !== note.version) {
        throw new HttpError(409, 'NOTE_CONFLICT', '다른 곳에서 이 노트가 먼저 수정되었습니다.', {
          current: conn.noteView(note),
        })
      }
      assertTitleFree(note.topicId, title, id)
      Object.assign(note, { title, body: text, version: note.version + 1, updatedAt: now() })
      analysis.inputChanged(note)
      return conn.noteView(note)
    },

    /** 근거로 쓰인 노트도 지울 수 있다 (docs #63: 더는 409 NOTE_DELETE_BLOCKED가 아니다). 추천은 근거를 잃으면 목록에서 빠진다 @param {string} id */
    deleteNote(id) {
      noteOr404(id)
      notes.delete(id)
      analysis.forget(id)
      conn.noteDeleted(id)
    },

    /** --cut-export: 내보내기를 보내는 도중 끊는다 */
    cutExport: () => analysisOptions?.cutExport === true,

    /** --fail-export·--fail-account-delete: 내보내기·탈퇴를 서버 오류로 끝낸다 @param {'export' | 'delete'} kind */
    failAccount(kind) {
      if (kind === 'export' && analysisOptions?.failExport)
        throw new HttpError(500, 'INTERNAL', '노트를 묶지 못했습니다. (--fail-export)')
      if (kind === 'delete' && analysisOptions?.failAccountDelete)
        throw new HttpError(500, 'INTERNAL', '계정을 지우지 못했습니다. (--fail-account-delete)')
    },

    /** 탈퇴: 이 사용자의 노트·주제·분석·추천 답·연결을 모두 지운다 (사용자는 한 명이다) */
    reset() {
      for (const id of [...notes.keys()]) analysis.forget(id)
      notes.clear()
      topics.clear()
      recommendations.reset()
      conn.reset()
    },

    /** @param {string} id @param {unknown} input */
    moveNote(id, input) {
      const body = asObject(input)
      if (!('topicId' in body)) throw invalid('topicId', 'invalid', 'topicId가 필요합니다.')
      const note = noteOr404(id)
      const readOnly = conn.readOnlyError(id)
      if (readOnly) throw readOnly
      const topicId = checkTopicId(body.topicId)
      assertTitleFree(topicId, note.title, id)
      if (note.topicId !== topicId) {
        note.topicId = topicId
        // version은 그대로지만 근거의 주제가 바뀌므로 다시 분석한다 (입력 revision)
        if (note.version > 0 || note.body) analysis.inputChanged(note)
      }
      return conn.noteView(note)
    },

    /** 가장 최근 분석 작업 (draft). 분석한 적이 없으면 null @param {string} id */
    getNoteAnalysis(id) {
      noteOr404(id)
      return { job: analysis.latestJob(id) }
    },

    /** 명시적 분석 요청 (draft) @param {string} id */
    requestNoteAnalysis(id) {
      const note = noteOr404(id)
      // 기다리던 일괄 작업의 노트를 직접 요청하면 그 작업을 단건으로 올린다
      conn.promote(id)
      return analysis.request(note)
    },

    /**
     * 페이지 그래프 (v0.4.0-draft, Figma W3-13). 노드 = 페이지, 두 페이지가 같은 개념(키워드)을 쓰면 선 1개.
     * 공유 키워드는 마지막으로 성공한 분석의 개념 이름이다. 분석 전 페이지도 노드로 준다 (고립 노드).
     * @param {URLSearchParams} params
     */
    getGraph(params) {
      const scope = params.get('scope') ?? 'all'
      if (!['all', 'topic'].includes(scope))
        throw invalid('scope', 'invalid', 'scope가 올바르지 않습니다.')
      /** @type {(note: Note) => boolean} */
      let inScope = () => true
      if (scope === 'topic') {
        const topicId = params.get('topicId')
        if (!topicId) throw invalid('topicId', 'invalid', 'topicId가 필요합니다.')
        if (topicId !== 'none') topicOr404(topicId)
        inScope = (n) => n.topicId === (topicId === 'none' ? null : topicId)
      }
      const pages = [...notes.values()].filter(inScope)
      /** @type {Map<string, Map<string, string>>} 페이지 → 개념 id → 이름 */
      const conceptsOf = new Map(
        pages.map((n) => [
          n.id,
          new Map(analysis.result(n.id).concepts.map((c) => [c.id, c.label])),
        ]),
      )
      const edges = []
      for (let i = 0; i < pages.length; i++) {
        for (let j = i + 1; j < pages.length; j++) {
          const a = /** @type {Map<string, string>} */ (conceptsOf.get(pages[i].id))
          const b = /** @type {Map<string, string>} */ (conceptsOf.get(pages[j].id))
          const shared = [...a.keys()].filter((id) => b.has(id)).map((id) => a.get(id))
          if (shared.length === 0) continue
          edges.push({
            sourceId: pages[i].id,
            targetId: pages[j].id,
            sharedKeywords: /** @type {string[]} */ (shared).sort(),
          })
        }
      }
      return {
        scope,
        nodes: pages.map((n) => ({ id: n.id, title: n.title, topicId: n.topicId })),
        edges,
      }
    },

    /** 추천 작업 요청 (v0.4.0-draft) @param {string} id */
    requestRecommendationJob(id) {
      return recommendations.request(noteOr404(id))
    },

    /** 추천 카드의 답 (v0.4.0-draft). action은 understood·known·confused @param {string} id @param {unknown} input */
    sendRecommendationFeedback(id, input) {
      const action = asObject(input).action
      if (typeof action !== 'string' || !['understood', 'known', 'confused'].includes(action))
        throw invalid('action', 'invalid', '응답을 다시 선택하세요.')
      if (analysisOptions?.failFeedback)
        throw new HttpError(500, 'INTERNAL', '답을 기록하지 못했습니다. (--fail-feedback)')
      const result = recommendations.feedback(id, action)
      if (result === 'missing') throw new HttpError(404, 'NOT_FOUND', '추천을 찾을 수 없습니다.')
      // 근거 문장이 지금 본문에 없는 추천. 답을 기록하지 않는다
      if (result === 'stale')
        throw new HttpError(
          409,
          'RECOMMENDATION_STALE',
          '근거 문장이 노트에서 사라져 답할 수 없습니다.',
          {
            freshness: 'evidence_lost',
          },
        )
      // 최종 답(understood·known) 뒤 다른 답 (docs PR #22)
      if (result === 'conflict')
        throw new HttpError(409, 'REVIEW_CONFLICT', '이미 답한 추천입니다.')
    },

    /**
     * 추천 챗봇 (docs PR #22). 요청을 검사하고 보낼 SSE 이벤트를 준다. --chat-off면 503 AI_UNAVAILABLE.
     * @param {string} id @param {unknown} input @returns {{ event: string, data: unknown }[]}
     */
    chatAboutRecommendation(id, input) {
      const invalidField = invalidChatRequest(input)
      if (invalidField)
        throw new HttpError(400, 'VALIDATION_FAILED', '대화 형식이 올바르지 않습니다.', {
          fields: [invalidField],
        })
      const card = recommendations.find(id)
      if (!card) throw new HttpError(404, 'NOT_FOUND', '추천을 찾을 수 없습니다.')
      if (analysisOptions?.chatOff)
        throw new HttpError(503, 'AI_UNAVAILABLE', '챗봇을 지금 사용할 수 없습니다.', {
          reason: 'CHAT_DISABLED',
        })
      const body =
        /** @type {{ conversationId?: string, messages: { role: string, content: string }[] }} */ (
          input
        )
      const size =
        JSON.stringify(card).length + body.messages.reduce((n, m) => n + m.content.length, 0)
      if (size > CHAT_INPUT_MAX_CHARS)
        throw new HttpError(
          413,
          'CHAT_INPUT_TOO_LARGE',
          '대화가 너무 깁니다. 새 대화로 다시 시작해 주세요.',
        )
      return chatEvents(body, card.conclusion, card.analogy)
    },

    /** @param {string} jobId */
    getRecommendationJob(jobId) {
      const job = recommendations.get(jobId)
      if (!job) throw new HttpError(404, 'NOT_FOUND', '추천 작업을 찾을 수 없습니다.')
      return job
    },

    /** 노트별 개념·관계 (draft). 개념·관계는 마지막으로 성공한 분석의 결과다. @param {string} id */
    getNoteGraph(id) {
      noteOr404(id)
      return { noteId: id, analysis: analysis.latestJob(id), ...analysis.result(id) }
    },
  }

  conn = createConnections(
    {
      notes,
      topics,
      notesIn,
      childrenOf,
      createTopic: (input) => store.createTopic(input),
      deleteTopic: (id) => store.deleteTopic(id),
      deleteNote: (id) => store.deleteNote(id),
      analysis,
      rootTopicId: (noteId) => rootTopicOf(noteId).id,
      now,
      aiOff: analysisOptions?.off === true,
    },
    connectionsConfig,
  )
  return store
}

/** @typedef {ReturnType<typeof createStore>} Store */

const REFRESH_COOKIE = 'CAPSTONE_REFRESH'
const ACCESS_TTL_S = 1800
const DEV_USER = {
  id: '00000000-0000-4000-8000-000000000001',
  email: 'dev@capstone.local',
  displayName: '개발자',
  providers: ['dev'],
}

const unauthenticated = () => new HttpError(401, 'UNAUTHENTICATED', '로그인이 필요합니다.')

/** 개발용 로그인만 있는 로그인 상태. 토큰은 무작위 문자열이고 서버를 끄면 사라진다. */
export function createAuth() {
  const accessTokens = new Set()
  const refreshTokens = new Set()

  /** @param {string} value @param {number} maxAge */
  const cookie = (value, maxAge) =>
    `${REFRESH_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}`

  function issue() {
    const accessToken = randomUUID()
    accessTokens.add(accessToken)
    return { accessToken, tokenType: 'Bearer', expiresIn: ACCESS_TTL_S, user: DEV_USER }
  }

  function newRefreshCookie() {
    const refresh = randomUUID()
    refreshTokens.add(refresh)
    return cookie(refresh, 14 * 24 * 3600)
  }

  return {
    /** @param {string | undefined} header */
    requireUser(header) {
      const token = header?.match(/^Bearer (.+)$/)?.[1]
      if (!token || !accessTokens.has(token)) throw unauthenticated()
      return DEV_USER
    },

    /** @param {unknown} input @returns {Reply} */
    devToken(input) {
      const body = input === undefined ? {} : asObject(input)
      const reply = { status: 200, body: issue() }
      return body.issueRefreshCookie === true ? { ...reply, cookie: newRefreshCookie() } : reply
    },

    /** 쓸 때마다 새 refresh 토큰으로 바꾼다 @param {string | undefined} refresh @returns {Reply} */
    refresh(refresh) {
      if (!refresh || !refreshTokens.delete(refresh)) {
        const e = unauthenticated()
        throw Object.assign(e, { cookie: cookie('', 0) })
      }
      return { status: 200, body: issue(), cookie: newRefreshCookie() }
    },

    /** 탈퇴: 발급한 액세스·refresh 토큰을 모두 무효로 하고 만료시킨 refresh 쿠키를 돌려준다 */
    revokeAll() {
      accessTokens.clear()
      refreshTokens.clear()
      return cookie('', 0)
    },

    /** @param {string | undefined} refresh @returns {Reply} */
    logout(refresh) {
      if (refresh) refreshTokens.delete(refresh)
      return { status: 204, cookie: cookie('', 0) }
    },
  }
}

/** @typedef {ReturnType<typeof createAuth>} Auth */

/** @param {string | undefined} header @param {string} name */
function readCookie(header, name) {
  for (const part of (header ?? '').split(';')) {
    const [key, ...value] = part.trim().split('=')
    if (key === name) return value.join('=')
  }
  return undefined
}

/**
 * 원격 MCP 연결 동의 (BE #163, 계약 반영 전 가정). 요청 id가 expired로 시작하면 만료된 요청(404),
 * readonly로 시작하면 읽기 권한만 요청한다. 한 번 허용·거부한 요청은 다시 쓸 수 없다(404).
 * 허용·거부 뒤 돌아갈 주소는 Claude 대신 앱 첫 화면이다(?mockOAuth=approved|denied).
 */
/** @type {Set<string>} */
const decidedConsents = new Set()
/**
 * @param {Auth} auth @param {import('node:http').IncomingMessage} req @param {string[]} parts
 * @param {unknown} body
 * @returns {Reply}
 */
function consentRoute(auth, req, parts, body) {
  const decision = /** @type {{ approve?: unknown, allowWrite?: unknown } | undefined} */ (body)
  const method = req.method ?? 'GET'
  const [, requests, requestId, action, ...rest] = parts
  auth.requireUser(req.headers.authorization)
  if (requests !== 'requests' || !requestId || rest.length) throw notFound()
  if (requestId.startsWith('expired') || decidedConsents.has(requestId)) {
    throw new HttpError(
      404,
      'NOT_FOUND',
      '연결 요청이 만료되었거나 이미 처리되었습니다. Claude에서 다시 연결하세요.',
    )
  }
  if (!action && method === 'GET') {
    const readOnly = requestId.startsWith('readonly')
    return {
      status: 200,
      body: {
        clientName: requestId.startsWith('local') ? 'Claude Code' : 'Claude',
        redirectHost: requestId.startsWith('local') ? 'localhost' : 'claude.ai',
        localClient: requestId.startsWith('local'),
        scopes: readOnly ? ['capstone:read'] : ['capstone:read', 'capstone:write'],
        expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
      },
    }
  }
  if (action === 'decision' && method === 'POST') {
    decidedConsents.add(requestId)
    const result =
      decision?.approve === true ? `approved&write=${decision?.allowWrite === true}` : 'denied'
    return { status: 200, body: { redirectUrl: `/?mockOAuth=${result}` } }
  }
  throw notFound()
}

/**
 * @param {Store} store @param {Auth} auth @param {import('node:http').IncomingMessage} req
 * @param {string[]} parts @param {URLSearchParams} params @param {unknown} body @param {boolean} aiOff
 * @param {ReturnType<typeof seedGalaxyDemo> | null} [galaxy] --galaxy-demo일 때만 있다
 * @param {ReturnType<typeof createDeveloperDemo> | null} [developer] 개발자 조회 합성 데이터
 * @param {ReturnType<typeof seedBridgesDemo> | null} [bridges] --graph-v2-demo일 때만 있다
 * @param {ReturnType<typeof createAnalogyFlag> | null} [analogy] --analogy일 때만 있다
 * @param {{ flag: ReturnType<typeof createReminderFlag>, demo: ReturnType<typeof seedReminderDemo> } | null} [reminder] --reminder일 때만 있다
 * @param {ReturnType<typeof createConversions> | null} [conversions] --conversion일 때만 있다
 * @param {ReturnType<typeof createAnalogyFlag> | null} [loginTutorial] --login-tutorial일 때만 있다
 * @param {ReturnType<typeof createAnalogyFlag> | null} [inNoteFind] --in-note-find일 때만 있다
 * @param {ReturnType<typeof createAnalogyFlag> | null} [convertHandwriting] --convert-handwriting일 때만 있다
 * @returns {Reply}
 */
function route(
  store,
  auth,
  req,
  parts,
  params,
  body,
  aiOff,
  galaxy = null,
  developer = null,
  bridges = null,
  analogy = null,
  reminder = null,
  conversions = null,
  loginTutorial = null,
  inNoteFind = null,
  convertHandwriting = null,
) {
  const method = req.method ?? 'GET'
  if (parts[0] === 'oauth') return consentRoute(auth, req, parts, body)
  const [resource, id, sub, ...rest] = parts
  // 동기화의 files·finish만 경로가 더 길다 (/note-links/{linkId}/syncs/{syncId}/files)
  if (rest.length && resource !== 'note-links') throw notFound()
  const connections = store.connections.config

  if (resource === 'auth') {
    const refresh = readCookie(req.headers.cookie, REFRESH_COOKIE)
    const path = parts.slice(1).join('/')
    if (path === 'providers' && method === 'GET')
      return { status: 200, body: { providers: [], devTokenEnabled: true } }
    if (path === 'dev/token' && method === 'POST') return auth.devToken(body)
    if (path === 'refresh' && method === 'POST') return auth.refresh(refresh)
    if (path === 'logout' && method === 'POST') return auth.logout(refresh)
    if (path === 'me' && method === 'GET')
      return { status: 200, body: auth.requireUser(req.headers.authorization) }
    throw new HttpError(404, 'NOT_FOUND', `없는 경로입니다: ${method} /${parts.join('/')}`)
  }

  // AI 기능 여부는 로그인 없이 준다 (AI-off 계약)
  if (resource === 'capabilities' && !id && method === 'GET') {
    const on = !aiOff
    return {
      status: 200,
      body: { analysisEnabled: on, graphEnabled: on, discoveriesEnabled: on },
    }
  }

  // 그 밖의 경로는 모두 로그인이 필요하다.
  const user = auth.requireUser(req.headers.authorization)

  // 기능 플래그 (계약 GET /features). --graph-v2-demo가 아니면 v2는 꺼져 있다
  if (resource === 'features' && !id && method === 'GET') {
    const features = bridges
      ? bridges.features()
      : { graphV2Enabled: false, graphV2StarfieldEnabled: false, graphV2SandEnabled: false }
    // analogyEnabled·reminderEnabled는 그 기능이 켜져 있을 때만 온다 (꺼져 있으면 필드가 없다)
    return {
      status: 200,
      body: {
        ...features,
        ...(analogy?.on() && { analogyEnabled: true }),
        ...(reminder?.flag.on() && { reminderEnabled: true }),
        ...(loginTutorial?.on() && { loginTutorialEnabled: true }),
        // 연결한 노트(docs #63): 켜져 있을 때만 온다 (conversionEnabled는 계정이 아니라 서버를 따른다)
        ...(connections.home?.on() && { connectionsHomeEnabled: true }),
        ...(connections.folder?.on() && { folderLinkEnabled: true }),
        ...(connections.conversion && { conversionEnabled: true }),
        // 노트 안에서 찾기(FE #171, docs #73)와 필기 변환(docs #73): 켜져 있을 때만 온다
        ...(inNoteFind?.on() && { inNoteFindEnabled: true }),
        ...(convertHandwriting?.on() && { convertHandwritingEnabled: true }),
      },
    }
  }

  // 개발자 기능 플래그 (계약 GET /developer/features, PUT /developer/features/{key}). --graph-v2-demo일 때만 있고,
  // 그때는 --developer-demo 없이도 개발 사용자를 개발자로 본다 (플래그를 켜 보려고 다른 옵션을 함께 줄 필요가 없게)
  // --analogy만 줘도 있다: 이때 목록은 analogy 행뿐이다 (다른 플래그의 상태는 --graph-v2-demo가 가진다)
  // --reminder만 줘도 있다 (analogy와 같다). 세 단계 플래그의 행은 analogy, reminder, 나머지 순서다
  // --connections-home·--folder-link·--login-tutorial·--in-note-find·--convert-handwriting도 같다.
  // 세 단계 플래그의 행은 analogy, reminder, connections_home, folder_link, login_tutorial, in_note_find, convert_handwriting, 나머지 순서다
  /** @type {[string, ReturnType<typeof createAnalogyFlag>][]} */
  const audienceFlags = []
  /** @type {[string, ReturnType<typeof createAnalogyFlag> | null | undefined][]} */
  const audienceEntries = [
    ['analogy', analogy],
    ['reminder', reminder?.flag],
    ['connections_home', connections.home],
    ['folder_link', connections.folder],
    ['login_tutorial', loginTutorial],
    ['in_note_find', inNoteFind],
    ['convert_handwriting', convertHandwriting],
  ]
  for (const [key, flag] of audienceEntries) if (flag) audienceFlags.push([key, flag])
  if (resource === 'developer' && id === 'features' && (bridges || audienceFlags.length)) {
    if (!sub && method === 'GET') {
      const rows = audienceFlags.map(([, flag]) => flag.row())
      return {
        status: 200,
        body: rows.length
          ? { features: [...rows, ...(bridges?.developerFeatures().features ?? [])] }
          : bridges?.developerFeatures(),
      }
    }
    const audienceFlag = audienceFlags.find(([key]) => key === sub)?.[1] ?? null
    if (audienceFlag && method === 'PUT') {
      const result = audienceFlag.update(body, user)
      if (result.row) return { status: 200, body: result.row }
      throw invalid(
        result.field ?? 'enabled',
        'invalid',
        result.message ?? '요청이 올바르지 않습니다.',
      )
    }
    if (sub && method === 'PUT') {
      // audience는 analogy·reminder·connections_home·folder_link·login_tutorial·in_note_find·convert_handwriting에만 보낼 수 있다 (다른 key는 400. 없는 key는 404가 먼저)
      const hasAudience =
        typeof body === 'object' &&
        body !== null &&
        'audience' in body &&
        body.audience !== undefined
      if (
        audienceFlags.length > 0 &&
        hasAudience &&
        bridges?.developerFeatures().features.some((f) => f.key === sub)
      )
        throw invalid('audience', 'invalid', '이 기능 플래그에는 audience를 보낼 수 없습니다.')
      const result = bridges?.setDeveloperFeature(sub, body, user) ?? null
      if (result === null) throw new HttpError(404, 'NOT_FOUND', '없는 기능 플래그입니다.')
      if (result === 'invalid')
        throw invalid('enabled', 'invalid', 'enabled는 true 또는 false입니다.')
      return { status: 200, body: result }
    }
    throw notFound()
  }

  if (resource === 'developer') {
    if (!developer) throw new HttpError(403, 'FORBIDDEN', '개발자 계정만 사용할 수 있습니다.')
    if (id === 'analysis-jobs' && method === 'GET') {
      if (!sub) {
        const result = developer.list(params)
        if ('field' in result)
          throw invalid(
            /** @type {string} */ (result.field),
            'invalid',
            '요청 값이 올바르지 않습니다.',
          )
        return { status: 200, body: result }
      }
      if (!UUID_RE.test(sub)) throw invalid('jobId', 'invalid', '작업 id가 올바르지 않습니다.')
      const job = developer.get(sub)
      if (!job) throw new HttpError(404, 'NOT_FOUND', '분석 작업을 찾을 수 없습니다.')
      return { status: 200, body: job }
    }
    throw notFound()
  }

  // 전에 배운 내용 알림의 그만 보기·열람 기록 (계약 POST /reminders/dismissals·events). --reminder가 아니면 경로가 없다(404).
  // 확인 순서는 인증 → 플래그 → 입력 검증 → (열람 기록만) 노트 소유다. 꺼져 있으면 본문이 틀려도 404다
  if (
    reminder &&
    resource === 'reminders' &&
    (id === 'dismissals' || id === 'events') &&
    !sub &&
    method === 'POST'
  ) {
    if (!reminder.flag.on()) throw notFound()
    const result = id === 'dismissals' ? reminder.demo.dismiss(body) : reminder.demo.record(body)
    if (result.field)
      throw invalid(result.field, 'invalid', result.message ?? '요청이 올바르지 않습니다.')
    return { status: 204 }
  }

  // 탈퇴 (계약 POST /account/delete). 플래그가 없다. 확인 문구가 맞으면 계정과 모든 자료를 지우고 토큰을 모두 무효로 한다.
  // 이 가짜 서버는 사용자가 한 명이라 다시 로그인하면 빈 계정이다
  if (resource === 'account' && id === 'delete' && !sub && method === 'POST') {
    store.failAccount('delete')
    store.connections.checkDeleteConfirm(body)
    store.reset()
    conversions?.reset()
    return { status: 204, cookie: auth.revokeAll() }
  }

  // 연결한 노트 (docs #63): 분석 진행 현황·일괄 접수, 예시 노트, 폴더 연결과 동기화, 내보내기.
  // 만드는 요청은 플래그가 꺼져 있으면 404, 치우는 요청(연결 목록·끊기, 예시 노트 지우기)과 내보내기는 플래그를 보지 않는다
  if (resource === 'account' && id === 'export' && !sub && method === 'GET')
    store.failAccount('export')
  const connected =
    store.connections.route({ method, parts, params, body }) ??
    store.connections.routeSync({ method, parts, body })
  // --cut-export: zip을 쓰는 도중 실패한 것처럼 앞부분만 보내고 연결을 끊는다 (오류 본문 없음, docs "내보내기")
  if (connected?.raw && resource === 'account' && store.cutExport())
    return { ...connected, raw: { ...connected.raw, cut: true } }
  if (connected) return connected

  // 가져오기 변환 (계약 /source-files, /conversions). --conversion이 아니면 경로가 없다(404)
  if (conversions) {
    if (resource === 'source-files' && !id && method === 'POST')
      return {
        status: 201,
        body: conversions.upload(
          /** @type {{ upload?: { filename: string, data: Buffer } | null } | undefined} */ (body)
            ?.upload ?? null,
        ),
      }
    if (resource === 'source-files' && id && !sub && method === 'GET') {
      const file = conversions.download(id)
      return {
        status: 200,
        raw: {
          contentType: 'application/octet-stream',
          body: file.data,
          headers: {
            'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`,
            'Cache-Control': 'no-store',
          },
        },
      }
    }
    if (resource === 'source-files' && id && !sub && method === 'DELETE')
      return (conversions.removeFile(id), { status: 204 })
    if (resource === 'conversion-usage' && !id && method === 'GET')
      return { status: 200, body: conversions.usage() }
    if (resource === 'conversions' && !id && method === 'POST')
      return { status: 202, body: conversions.start(body) }
    if (resource === 'conversions' && id && !sub && method === 'GET')
      return { status: 200, body: conversions.get(id) }
    if (resource === 'conversions' && id && !sub && method === 'DELETE')
      return (conversions.cancel(id), { status: 204 })
    if (resource === 'conversions' && id && sub === 'result' && method === 'GET')
      return { status: 200, body: conversions.result(id) }
    if (resource === 'conversions' && id && sub === 'confirm' && method === 'POST')
      return { status: 201, body: conversions.confirm(id, body) }
  }

  if (aiOff) {
    // 지금 BE(AI-off)처럼: 분석 요청은 503, 그래프 경로는 없다(404). 노트가 없으면 먼저 404.
    if (resource === 'notes' && id && sub === 'analysis' && method === 'POST') {
      store.getNote(id)
      throw new HttpError(503, 'AI_UNAVAILABLE', 'AI 분석은 아직 사용할 수 없습니다.', {
        reason: 'NOT_DEPLOYED',
      })
    }
    if (
      resource === 'graph' ||
      resource === 'recommendation-jobs' ||
      resource === 'recommendations' ||
      (resource === 'notes' && (sub === 'graph' || sub === 'recommendation-jobs'))
    ) {
      throw new HttpError(404, 'NOT_FOUND', '요청한 대상을 찾을 수 없습니다.')
    }
  }

  if (resource === 'topics' && id === 'order' && !sub && method === 'PUT')
    return { status: 200, body: store.reorderTopics(body) }
  if (resource === 'topics' && id && sub === 'parent' && method === 'PUT')
    return { status: 200, body: store.moveTopic(id, body) }
  if (resource === 'topics' && !sub) {
    if (!id && method === 'GET') return { status: 200, body: store.listTopics() }
    if (!id && method === 'POST') return { status: 201, body: store.createTopic(body) }
    if (id && method === 'PATCH') return { status: 200, body: store.updateTopic(id, body) }
    if (id && method === 'DELETE') {
      // Galaxy 데모의 키워드도 지운 주제의 부모로 올린다 (지우기 전에 부모를 읽는다)
      const parentId = store.listTopics().topics.find((t) => t.id === id)?.parentId ?? null
      store.deleteTopic(id)
      galaxy?.topicDeleted(id, parentId)
      return { status: 204 }
    }
  }
  if (resource === 'graph' && !id && method === 'GET')
    return { status: 200, body: store.getGraph(params) }
  // Galaxy 그래프 (계약 GET /graph/topics, BE #143). --galaxy-demo가 아니면 경로가 없다(404)
  if (resource === 'graph' && id === 'topics' && method === 'GET') {
    if (!galaxy) throw notFound()
    // UUID도 none도 아니면 400 (계약)
    if (sub && sub !== 'none' && !UUID_RE.test(sub))
      throw invalid('topicId', 'invalid', '주제 id가 올바르지 않습니다.')
    const level = galaxy.get(sub ?? null)
    if (!level) throw new HttpError(404, 'NOT_FOUND', '삭제된 주제입니다.')
    return { status: 200, body: level }
  }
  // 전체 그래프 v2 (계약 GET /graph/bridges). --graph-v2-demo가 아니거나 플래그 graph_v2가 꺼져 있으면 404
  if (resource === 'graph' && id === 'bridges' && !sub && method === 'GET') {
    const graph = bridges?.bridges()
    if (!graph) throw notFound()
    return { status: 200, body: graph }
  }
  // Galaxy 검색 (계약 GET /graph/search, BE #144). --galaxy-demo가 아니면 404
  if (resource === 'graph' && id === 'search' && !sub && method === 'GET') {
    if (!galaxy) throw notFound()
    const q = params.get('q') ?? ''
    if (!q.trim()) throw invalid('q', 'empty', '검색어를 입력하세요.')
    const limit = Number(params.get('limit') ?? 20)
    // limit은 1~50 정수 (계약)
    if (!Number.isInteger(limit) || limit < 1 || limit > 50)
      throw invalid('limit', 'invalid', 'limit은 1~50입니다.')
    return { status: 200, body: galaxy.search(q, limit) }
  }
  if (resource === 'recommendation-jobs' && id && !sub && method === 'GET')
    return { status: 200, body: store.getRecommendationJob(id) }
  if (resource === 'recommendations' && !id && method === 'GET')
    return { status: 200, body: store.listRecommendations() }
  if (resource === 'recommendations' && id && sub === 'feedback' && method === 'POST')
    return (store.sendRecommendationFeedback(id, body), { status: 204 })
  if (resource === 'recommendations' && id && sub === 'chat' && method === 'POST')
    return { status: 200, stream: store.chatAboutRecommendation(id, body) }
  if (resource === 'notes') {
    if (!id && method === 'GET') return { status: 200, body: store.listNotes(params) }
    if (!id && method === 'POST') return { status: 201, body: store.createNote(body) }
    if (id && !sub && method === 'GET') return { status: 200, body: store.getNote(id) }
    if (id && !sub && method === 'PUT') return { status: 200, body: store.updateNote(id, body) }
    if (id && !sub && method === 'DELETE') return (store.deleteNote(id), { status: 204 })
    if (id && sub === 'topic' && method === 'PUT')
      return { status: 200, body: store.moveNote(id, body) }
    if (id && sub === 'analysis' && method === 'GET')
      return { status: 200, body: store.getNoteAnalysis(id) }
    if (id && sub === 'analysis' && method === 'POST')
      return { status: 202, body: store.requestNoteAnalysis(id) }
    if (id && sub === 'graph' && method === 'GET')
      return { status: 200, body: store.getNoteGraph(id) }
    // 전에 배운 내용 알림 (계약 GET /notes/{noteId}/reminders). 확인 순서는 인증 → 노트 소유 → 플래그다. --reminder가 아니면 404
    if (id && sub === 'reminders' && method === 'GET' && reminder) {
      store.getNote(id)
      return {
        status: 200,
        body: reminder.flag.on()
          ? reminder.demo.list(id)
          : { noteId: id, noteVersion: null, items: [] },
      }
    }
    if (id && sub === 'recommendation-jobs' && method === 'POST')
      return { status: 202, body: store.requestRecommendationJob(id) }
  }
  throw new HttpError(404, 'NOT_FOUND', `없는 경로입니다: ${method} /${parts.join('/')}`)
}

/**
 * multipart는 파일 올리기(POST /source-files)만 받는다 (--conversion일 때). 그때 본문은 { upload: { filename, data } | null }이다
 * @param {import('node:http').IncomingMessage} req @param {boolean} multipart
 */
async function readBody(req, multipart = false) {
  // 조각(Buffer)을 모은 뒤 한 번에 읽는다. 조각마다 문자열로 바꾸면 경계에서 한글이 깨진다
  /** @type {Buffer[]} */
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  const raw = Buffer.concat(chunks)
  const contentType = req.headers['content-type'] ?? ''
  if (multipart && /^multipart\/form-data/i.test(contentType))
    return { upload: parseMultipartFile(raw, contentType) }
  const text = raw.toString('utf8')
  if (!text) return undefined
  try {
    return JSON.parse(text)
  } catch {
    throw new HttpError(400, 'VALIDATION_FAILED', '요청 본문이 올바른 JSON이 아닙니다.')
  }
}

/**
 * graphV2: --graph-v2-demo의 변형 (fakeBridges.mjs). 없으면 전체 그래프 v2와 기능 플래그 API가 없다
 * analogy: --analogy (비슷한 개념 추천, fakeAnalogy.mjs). 없으면 이 기능이 생기기 전과 응답이 같다
 * reminder: --reminder (전에 배운 내용 알림, fakeReminder.mjs). 없으면 이 기능이 생기기 전과 응답이 같다. 있으면 돌려 주는 서버에 reminderEvents()(쌓인 열람 기록)가 붙는다
 * convertHandwriting·conversionPageLimit·conversionUsedPages·conversionNoProvider: 필기 변환 (docs #73, fakeConversion.mjs). convertHandwriting은 conversion도 함께 켠다. 없으면 이 기능이 생기기 전과 응답이 같다
 * connectionsHome·folderLink·noteCardLimit·conversion·syncLimits: 연결한 노트 (docs #63, fakeConnections.mjs·fakeConversion.mjs). 없으면 만드는 경로가 404라 이 기능이 생기기 전과 응답이 같다.
 *   syncLimits는 동기화 한도(NoteLinkSyncLimits)를 줄여 쓸 때다 (테스트). accountLinkedNotes는 계정의 연결된 노트 수 한도,
 *   batchMaxWaiting은 계정의 일괄 분석 대기 상한이다 (docs #65)
 * @param {{ delayMs?: number, log?: boolean, analysis?: import('./fakeAnalysis.mjs').AnalysisOptions, developer?: 'demo' | 'empty', graphV2?: import('./fakeBridges.mjs').GraphV2Variant, legacyTopicColors?: boolean, analogy?: boolean, reminder?: boolean, connectionsHome?: boolean, folderLink?: boolean, loginTutorial?: boolean, inNoteFind?: boolean, noteCardLimit?: number, conversion?: boolean, convertHandwriting?: boolean, conversionPageLimit?: number, conversionUsedPages?: number, conversionNoProvider?: boolean, syncLimits?: Partial<typeof DEFAULT_SYNC_LIMITS>, accountLinkedNotes?: number, batchMaxWaiting?: number }} [options]
 */
export function createMockServer({
  delayMs = 0,
  log = false,
  analysis,
  developer: developerMode,
  graphV2,
  legacyTopicColors = false,
  analogy: analogyOn = false,
  reminder: reminderOn = false,
  connectionsHome = false,
  folderLink = false,
  loginTutorial: loginTutorialOn = false,
  inNoteFind = false,
  noteCardLimit = 1,
  conversion: conversionOnly = false,
  convertHandwriting: convertHandwritingOn = false,
  conversionPageLimit = 0,
  conversionUsedPages = 0,
  conversionNoProvider = false,
  syncLimits,
  accountLinkedNotes = DEFAULT_ACCOUNT_LINKED_NOTES,
  batchMaxWaiting = DEFAULT_BATCH_MAX_WAITING,
} = {}) {
  /** 챗봇 SSE 조각 사이 간격 (ms). 테스트(runMs가 짧음)에서는 줄인다 */
  const chatChunkMs = (analysis?.runMs ?? 1500) < 100 ? 1 : 60
  const analogy = analogyOn ? createAnalogyFlag(now) : null
  const loginTutorial = loginTutorialOn ? createAnalogyFlag(now, 'login_tutorial') : null
  const inNoteFindFlag = inNoteFind ? createAnalogyFlag(now, 'in_note_find') : null
  const convertHandwritingFlag = convertHandwritingOn
    ? createAnalogyFlag(now, 'convert_handwriting')
    : null
  // 필기 변환은 파일 변환 위에서 돈다 (--convert-handwriting은 --conversion을 함께 켠 것으로 본다)
  const conversionOn = conversionOnly || convertHandwritingOn
  const connections = {
    ...emptyConnectionsConfig(),
    ...createConnectionFlags(now, { home: connectionsHome, folder: folderLink }),
    noteCardLimit,
    syncLimits: { ...DEFAULT_SYNC_LIMITS, ...syncLimits },
    accountLinkedNotes,
    batchMaxWaiting,
    conversion: conversionOn,
  }
  const store = createStore(analysis, analogy, connections)
  const auth = createAuth()
  // 가져오기 변환 (--conversion): 변환은 분석과 같은 시간(runMs)이 걸린다
  const conversions = conversionOn
    ? createConversions({
        now,
        runMs: analysis?.runMs ?? 1500,
        createNote: (input) => store.createNote(input),
        handwriting: convertHandwritingFlag && {
          flag: convertHandwritingFlag,
          pageLimit: conversionPageLimit,
          usedPages: conversionUsedPages,
          provider: conversionNoProvider ? null : 'google',
        },
      })
    : null
  const developer = developerMode
    ? createDeveloperDemo(developerMode === 'empty', analogy !== null)
    : null
  // Galaxy 데모: 주제·노트를 저장소에 넣고, 주제 계층은 저장소에서, 키워드는 고정 데이터로 답한다 (fakeGalaxy.mjs)
  const galaxy = analysis?.galaxyDemo ? seedGalaxyDemo(store) : null
  // 전체 그래프 v2 데모: 주제·노트를 저장소에 넣고(Galaxy 데모와 이름이 같으면 그것을 쓴다), 연결은 요청마다 저장소에서 만든다
  const bridges = graphV2 ? seedBridgesDemo(store, graphV2, now, analogy) : null
  // 비슷한 개념 추천 데모: 가짜 노트와 카드 3장 (위의 데모와 같은 이름의 주제·노트가 있으면 그것을 쓴다)
  if (analogy) seedAnalogyDemo(store)
  // 전에 배운 내용 알림 데모: 가짜 노트 6개와 조회·그만 보기·열람 기록 (같은 주제의 같은 제목 노트가 있으면 그것을 쓴다)
  const reminder = reminderOn
    ? { flag: createReminderFlag(now), demo: seedReminderDemo(store) }
    : null
  // 데모 주제를 색 칸이 생기기 전 주제처럼 둔다 (앱이 브라우저에 기억한 칸을 한 번 올려 보내는지 본다)
  if (legacyTopicColors) store.forgetTopicColors()

  const server = createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', req.headers.origin ?? '*')
    res.setHeader('Access-Control-Allow-Credentials', 'true')
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept, Authorization')
    res.setHeader('Vary', 'Origin')
    if (req.method === 'OPTIONS') {
      res.writeHead(204).end()
      return
    }

    const url = new URL(req.url ?? '/', 'http://localhost')
    // 실제 BE 주소(/api)와 Prism 주소(/) 모두 받는다.
    const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent)
    if (parts[0] === 'api') parts.shift()
    if (
      parts[0] === 'developer' ||
      (parts[0] === 'graph' && parts[1] === 'bridges') ||
      (parts[0] === 'recommendations' && parts.length === 1) ||
      (reminderOn && parts[0] === 'notes' && parts[2] === 'reminders') ||
      parts[0] === 'conversion-usage' ||
      ((connectionsHome || folderLink) && parts[0] === 'analysis' && parts[1] === 'progress')
    )
      res.setHeader('Cache-Control', 'no-store')

    /** @type {Reply} */
    let reply
    try {
      const body = await readBody(
        req,
        conversionOn && req.method === 'POST' && parts[0] === 'source-files',
      )
      reply = route(
        store,
        auth,
        req,
        parts,
        url.searchParams,
        body,
        analysis?.off === true,
        galaxy,
        developer,
        bridges,
        analogy,
        reminder,
        conversions,
        loginTutorial,
        inNoteFindFlag,
        convertHandwritingFlag,
      )
    } catch (e) {
      if (e instanceof HttpError) {
        reply = {
          status: e.status,
          body: {
            error: { code: e.code, message: e.message, ...(e.details && { details: e.details }) },
          },
          cookie: /** @type {{ cookie?: string }} */ (e).cookie,
        }
      } else {
        console.error(e)
        reply = { status: 500, body: { error: { code: 'INTERNAL', message: '가짜 서버 오류' } } }
      }
    }

    if (delayMs) await new Promise((r) => setTimeout(r, delayMs))
    if (log) console.log(`${req.method} ${url.pathname}${url.search} → ${reply.status}`)
    if (reply.cookie) res.setHeader('Set-Cookie', reply.cookie)
    if (reply.stream) {
      // SSE: 조각마다 잠깐 쉬어 토큰 단위로 오는 것처럼 보낸다. 클라이언트가 끊으면 멈춘다.
      res.writeHead(reply.status, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
      })
      let closed = false
      res.on('close', () => (closed = true))
      for (const e of reply.stream) {
        if (closed) break
        res.write(`event:${e.event}\ndata:${JSON.stringify(e.data)}\n\n`)
        await new Promise((r) => setTimeout(r, chatChunkMs))
      }
      if (log && closed) console.log('  (챗봇 스트림을 클라이언트가 끊음)')
      res.end()
      return
    }
    if (reply.raw) {
      const { contentType, headers, body, cut } = reply.raw
      if (cut) {
        // 길이를 알린 뒤 절반만 보내고 끊는다. 받는 쪽은 본문을 끝까지 읽지 못한다
        res.writeHead(reply.status, {
          'Content-Type': contentType,
          'Content-Length': String(body.length + 1),
          ...headers,
        })
        res.write(body.subarray(0, Math.floor(body.length / 2)))
        setTimeout(() => res.destroy(), 10).unref?.()
        return
      }
      res.writeHead(reply.status, { 'Content-Type': contentType, ...headers })
      res.end(body)
      return
    }
    if (reply.body === undefined) {
      res.writeHead(reply.status).end()
    } else {
      res.writeHead(reply.status, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(reply.body))
    }
  })
  return Object.assign(server, {
    reminderEvents: () => reminder?.demo.events() ?? [],
    /** 일괄 분석이 고른 노트의 순서 (테스트용) */
    batchOrder: () => store.connections.pickedOrder(),
  })
}

/** @param {string[]} argv @param {string} name @param {number} fallback */
function numberArg(argv, name, fallback) {
  const i = argv.indexOf(`--${name}`)
  return i >= 0 ? Number(argv[i + 1]) : fallback
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const argv = process.argv.slice(2)
  const port = numberArg(argv, 'port', 4010)
  const delayMs = numberArg(argv, 'delay', 0)
  const analysis = {
    debounceMs: numberArg(argv, 'analysis-debounce', 5000),
    runMs: numberArg(argv, 'analysis-run', 1500),
    fail: argv.includes('--fail-analysis'),
    off: argv.includes('--ai-off'),
    externalKnowledge: argv.includes('--external-knowledge'),
    chatOff: argv.includes('--chat-off'),
    galaxyDemo: argv.includes('--galaxy-demo'),
    failFeedback: argv.includes('--fail-feedback'),
    failNoteSave: argv.includes('--fail-note-save'),
    failExport: argv.includes('--fail-export'),
    cutExport: argv.includes('--cut-export'),
    failAccountDelete: argv.includes('--fail-account-delete'),
  }
  const graphV2At = argv.indexOf('--graph-v2-demo')
  const graphV2Value = graphV2At >= 0 ? argv[graphV2At + 1] : undefined
  /** @type {import('./fakeBridges.mjs').GraphV2Variant | undefined} */
  let graphV2
  if (graphV2At >= 0) {
    if (!graphV2Value || graphV2Value.startsWith('--')) graphV2 = 'default'
    else if (/** @type {readonly string[]} */ (GRAPH_V2_VARIANTS).includes(graphV2Value))
      graphV2 = /** @type {import('./fakeBridges.mjs').GraphV2Variant} */ (graphV2Value)
    else {
      console.error(
        `--graph-v2-demo의 값은 ${GRAPH_V2_VARIANTS.join(', ')} 중 하나입니다: ${graphV2Value}`,
      )
      process.exit(1)
    }
  }
  const cardLimit = numberArg(argv, 'note-card-limit', 1)
  if (!Number.isInteger(cardLimit) || cardLimit < 1 || cardLimit > 5) {
    console.error(`--note-card-limit의 값은 1~5입니다: ${cardLimit}`)
    process.exit(1)
  }
  const conversionPageLimit = numberArg(argv, 'conversion-page-limit', 0)
  const conversionUsedPages = numberArg(argv, 'conversion-used-pages', 0)
  const badCount = [
    { name: 'conversion-page-limit', value: conversionPageLimit },
    { name: 'conversion-used-pages', value: conversionUsedPages },
  ].find(({ value }) => !Number.isInteger(value) || value < 0)
  if (badCount) {
    console.error(`--${badCount.name}의 값은 0 이상의 정수입니다: ${badCount.value}`)
    process.exit(1)
  }
  createMockServer({
    delayMs,
    log: true,
    analysis,
    graphV2,
    legacyTopicColors: argv.includes('--legacy-topic-colors'),
    analogy: argv.includes('--analogy'),
    reminder: argv.includes('--reminder'),
    connectionsHome: argv.includes('--connections-home'),
    folderLink: argv.includes('--folder-link'),
    loginTutorial: argv.includes('--login-tutorial'),
    inNoteFind: argv.includes('--in-note-find'),
    noteCardLimit: cardLimit,
    conversion: argv.includes('--conversion'),
    convertHandwriting: argv.includes('--convert-handwriting'),
    conversionPageLimit,
    conversionUsedPages,
    conversionNoProvider: argv.includes('--conversion-no-provider'),
    batchMaxWaiting: numberArg(argv, 'batch-max-waiting', DEFAULT_BATCH_MAX_WAITING),
    developer: argv.includes('--developer-empty')
      ? 'empty'
      : argv.includes('--developer-demo')
        ? 'demo'
        : // --graph-v2-demo·--analogy·--reminder·--connections-home·--folder-link·--login-tutorial·--in-note-find·--convert-handwriting만 주면 대시보드(/dev/logs)가 빈 작업 목록으로 열려 기능 설정 스위치를 쓸 수 있다
          graphV2 ||
            argv.includes('--analogy') ||
            argv.includes('--reminder') ||
            argv.includes('--connections-home') ||
            argv.includes('--folder-link') ||
            argv.includes('--login-tutorial') ||
            argv.includes('--in-note-find') ||
            argv.includes('--convert-handwriting')
          ? 'empty'
          : undefined,
  }).listen(port, '127.0.0.1', () => {
    console.log(`가짜 서버: http://localhost:${port}${delayMs ? ` (응답 지연 ${delayMs}ms)` : ''}`)
    if (analysis.fail) console.log('분석은 모두 실패한다 (--fail-analysis).')
    if (analysis.off) console.log('AI-off: 지금 BE처럼 분석·그래프를 쓸 수 없다 (--ai-off).')
    if (graphV2)
      console.log(
        `전체 그래프 v2 데모 (${graphV2}). 플래그 graph_v2는 꺼져 있다: PUT /developer/features/graph_v2 {"enabled":true}로 켠다.`,
      )
    if (argv.includes('--analogy'))
      console.log(
        '비슷한 개념 추천 데모. 플래그 analogy는 켜져 있다: PUT /developer/features/analogy {"enabled":false}로 끈다.',
      )
    if (argv.includes('--reminder'))
      console.log(
        '전에 배운 내용 알림 데모. 플래그 reminder는 켜져 있다: PUT /developer/features/reminder {"enabled":false}로 끈다.',
      )
    if (argv.includes('--connections-home') || argv.includes('--folder-link'))
      console.log(
        '연결한 노트 데모. 켜진 플래그는 PUT /developer/features/{connections_home|folder_link} {"enabled":false}로 끈다.',
      )
    if (argv.includes('--login-tutorial'))
      console.log(
        '로그인 튜토리얼 데모. 플래그 login_tutorial은 켜져 있다: PUT /developer/features/login_tutorial {"enabled":false}로 끈다.',
      )
    if (argv.includes('--conversion')) console.log('가져오기 변환(PDF 텍스트) 데모 (--conversion).')
    if (argv.includes('--convert-handwriting'))
      console.log(
        '필기 변환 데모. 플래그 convert_handwriting은 켜져 있다: PUT /developer/features/convert_handwriting {"enabled":false}로 끈다.',
      )
    console.log('데이터는 메모리에만 있다. 끄면 사라진다.')
  })
}
