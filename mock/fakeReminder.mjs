// @ts-check
// 전에 배운 내용 알림(docs #59, 팀 확인 전 제안)의 가짜 데이터. `npm run mock -- --reminder`일 때만 쓴다.
// 응답 모양은 src/api/types.ts의 NoteReminders·Reminder, src/api/reminders.ts를 따른다.
//
// 이 옵션이 없으면 이 파일은 쓰이지 않고 모든 응답이 옵션이 생기기 전과 같다(새 경로 셋도 404다).
// 옵션이 있으면:
//   - 기능 플래그 reminder가 켜진 채로 시작한다(audience developers). PUT /developer/features/reminder로 끄고 켠다.
//     끄면 GET /features의 reminderEnabled가 없어지고, 조회는 noteVersion null·빈 items, 그만 보기·열람 기록은 404다.
//   - 시작할 때 가짜 노트 6개를 만든다(아래 NOTES). 알림은 요청마다 그 노트의 지금 본문에서 위치를 찾아 만든다. 계약처럼 저장하지 않는다.
//   - 실제 서버는 분석 결과로 고르지만 여기서는 고정 표(REMINDERS)를 쓴다. timing은 표가 아니라 조회할 때 두 노트의 최상위 주제(과목)에
//     적힌 수강 학기(docs #61)로 가린다: 예전 과목의 학기가 앞이면 earlier, 같으면 unknown, 뒤면 그 표시는 뺀다. 한쪽이라도 학기가 없으면 unknown이다.
//     학기의 순서는 연도, 그다음 first < summer < second < winter다. 주제의 학기를 PATCH로 고치면 다음 조회에 바로 반영된다. 노트의 작성 시각은 쓰지 않는다.
//   - 시작할 때 만드는 최상위 주제 가운데 컴퓨터구조(2025 1학기)·자료구조(2025 2학기)·운영체제(2026 1학기)·네트워크(2026 2학기)에 수강 학기를 넣는다.
//     데이터베이스는 학기가 없다. 이미 있는 같은 이름의 주제는 학기가 없을 때만 채운다.
//   - 그만 보기는 사용자 단위로 메모리에 쌓이고, 그 키워드는 모든 노트의 조회에서 빠진다. 되돌리는 API는 없다.
//   - 열람 기록은 메모리에 쌓이고 테스트가 볼 수 있다(createMockServer가 돌려 주는 서버의 reminderEvents()).
//
// 알림이 있는 노트 (주제 → 노트: 키워드 / 예전 노트):
//   운영체제 → 프로세스 스케줄러 메모: 캐시 메모리(본문에 세 번, 첫 곳에만 표시) earlier ← 컴퓨터구조 → 캐시 메모리 (2025 1학기 < 2026 1학기)
//                                        Round Robin unknown ← 미분류 → 스케줄링 정리 (미분류는 학기가 없다)
//   네트워크 → 웹 서버 구조: 해시 테이블(처음 나오는 곳이 코드 블록 안) earlier ← 자료구조 → 해시 테이블 (2025 2학기 < 2026 2학기)
//   그 밖의 노트는 noteVersion null·빈 items다(분석된 적이 없는 노트).

import { createAnalogyFlag } from './fakeAnalogy.mjs'

/**
 * @typedef {{ topic: string | null, title: string, body: string }} DemoNote
 * @typedef {{ note: string, keyword: string, surface: string, source: string, quote: string }} DemoReminder
 *   note·source는 DemoNote.title, surface는 note 본문에서 키워드가 처음 나오는 글자
 * @typedef {'first' | 'summer' | 'second' | 'winter'} TermName
 * @typedef {{ id: string, parentId: string | null, name: string, termYear?: number, term?: TermName }} StoreTopic
 * @typedef {{
 *   listTopics: () => { topics: StoreTopic[] },
 *   createTopic: (input: unknown) => { id: string },
 *   updateTopic: (id: string, input: unknown) => unknown,
 *   listNotes: (params: URLSearchParams) => { notes: { id: string, topicId: string | null, title: string }[] },
 *   createNote: (input: unknown) => { id: string },
 *   getNote: (id: string) => { id: string, title: string, topicId: string | null, body: string, version: number },
 * }} ReminderStore server.mjs createStore 중 여기서 쓰는 것
 */

/** 데모 최상위 주제의 수강 학기. 여기 없는 주제(데이터베이스)는 학기가 없다 @type {Record<string, { termYear: number, term: TermName }>} */
const TERMS = {
  컴퓨터구조: { termYear: 2025, term: 'first' },
  자료구조: { termYear: 2025, term: 'second' },
  운영체제: { termYear: 2026, term: 'first' },
  네트워크: { termYear: 2026, term: 'second' },
}

/** 학기 순서: 연도, 같은 연도 안에서는 first < summer < second < winter (docs api/rules.md "수강 학기") */
const TERM_ORDER = ['first', 'summer', 'second', 'winter']

/**
 * 두 학기를 견준다. 앞이면 음수, 같으면 0, 뒤면 양수 @param {{ termYear: number, term: TermName }} a @param {{ termYear: number, term: TermName }} b
 */
const compareTerm = (a, b) =>
  a.termYear - b.termYear || TERM_ORDER.indexOf(a.term) - TERM_ORDER.indexOf(b.term)

/** @type {DemoNote[]} */
const NOTES = [
  {
    topic: '컴퓨터구조',
    title: '캐시 메모리',
    body: [
      '# 캐시 메모리',
      '캐시 메모리는 자주 쓰는 데이터를 빠른 저장소에 두어 평균 접근 시간을 줄이는 장치이다.',
      '요청한 데이터가 캐시에 있으면 적중이고, 없으면 주 메모리에서 읽어 와 캐시에 채운다.',
    ].join('\n\n'),
  },
  {
    topic: '자료구조',
    title: '해시 테이블',
    body: [
      '# 해시 테이블',
      '해시 테이블은 키를 해시 함수로 배열의 위치에 대응시켜 평균 O(1)에 찾는 자료구조이다.',
      '서로 다른 키가 같은 위치로 가면 충돌이 나고, 체이닝이나 개방 주소법으로 푼다.',
    ].join('\n\n'),
  },
  {
    topic: null,
    title: '스케줄링 정리',
    body: [
      '# 스케줄링 정리',
      'FCFS: 먼저 온 프로세스부터 처리한다.',
      'Round Robin: 프로세스마다 같은 시간 조각을 돌아가며 준다.',
    ].join('\n\n'),
  },
  {
    topic: '운영체제',
    title: '프로세스 스케줄러 메모',
    body: [
      '# 프로세스 스케줄러 메모',
      '프로세스를 다른 코어로 옮기면 그 코어의 캐시 메모리가 비어 있어서 다시 채울 때까지 느려진다. 그래서 스케줄러는 가능하면 같은 코어에 계속 둔다.',
      '시간 조각을 돌려 가며 주는 Round Robin에서는 조각이 짧을수록 문맥 전환이 잦아지고 캐시 메모리를 잃는 일도 잦아진다.',
      '정리하면 캐시 메모리를 살리려면 조각을 너무 짧게 잡지 않는 것이 좋다.',
    ].join('\n\n'),
  },
  {
    topic: '네트워크',
    title: '웹 서버 구조',
    body: [
      '# 웹 서버 구조',
      '요청 경로로 처리기를 찾는 부분은 이렇게 짠다.',
      '```python\n# 해시 테이블로 경로를 찾는다\nroutes = {"/": index, "/about": about}\n```',
      '경로가 많아져도 해시 테이블을 쓰면 찾는 시간이 거의 늘지 않는다. 대신 접두 경로 검사는 따로 해야 한다.',
    ].join('\n\n'),
  },
  {
    topic: '데이터베이스',
    title: '인덱스 개요',
    body: [
      '# 인덱스 개요',
      '인덱스는 테이블의 특정 열을 빨리 찾도록 따로 만들어 둔 구조이다. 이 노트는 아직 분석되지 않았다.',
    ].join('\n\n'),
  },
]

/** @type {DemoReminder[]} 보여 줄 순서대로. 조회마다 지금 본문에서 위치를 찾는다 */
const REMINDERS = [
  {
    note: '프로세스 스케줄러 메모',
    keyword: '캐시 메모리',
    surface: '캐시 메모리',
    source: '캐시 메모리',
    quote: '캐시 메모리는 자주 쓰는 데이터를 빠른 저장소에 두어 평균 접근 시간을 줄이는 장치이다.',
  },
  {
    note: '프로세스 스케줄러 메모',
    keyword: 'Round Robin',
    surface: 'Round Robin',
    source: '스케줄링 정리',
    quote: 'Round Robin: 프로세스마다 같은 시간 조각을 돌아가며 준다.',
  },
  {
    note: '웹 서버 구조',
    keyword: '해시 테이블',
    surface: '해시 테이블',
    source: '해시 테이블',
    quote: '해시 테이블은 키를 해시 함수로 배열의 위치에 대응시켜 평균 O(1)에 찾는 자료구조이다.',
  },
]

/** 기능 플래그 reminder 하나 (GET·PUT /developer/features/reminder). analogy와 같은 세 단계다 @param {() => string} now */
export const createReminderFlag = (now) => createAnalogyFlag(now, 'reminder')

/** 계약의 keywordKey 규칙: NFC, 양끝 공백 제거, 연속 공백 한 칸, 소문자 @param {string} text */
export function keywordKeyOf(text) {
  return text.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase()
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * 가짜 노트를 저장소에 만들고(같은 주제의 같은 제목 노트가 있으면 그것을 쓴다) 알림 조회·그만 보기·열람 기록을 돌려 준다.
 * @param {ReminderStore} store
 */
export function seedReminderDemo(store) {
  /** @param {string} name */
  const rootId = (name) => {
    const found = store.listTopics().topics.find((t) => t.parentId === null && t.name === name)
    const term = TERMS[name]
    if (found) {
      if (term && found.term === undefined) store.updateTopic(found.id, term)
      return found.id
    }
    return store.createTopic({ name, parentId: null, ...term }).id
  }
  /** @type {Map<string, string>} 노트 제목 → 저장소 노트 id */
  const noteIds = new Map()
  for (const n of NOTES) {
    const topicId = n.topic === null ? null : rootId(n.topic)
    const existing = store
      .listNotes(new URLSearchParams({ topicId: topicId ?? 'none' }))
      .notes.find((x) => x.title === n.title)
    noteIds.set(
      n.title,
      existing?.id ?? store.createNote({ title: n.title, topicId, body: n.body }).id,
    )
  }

  /** 노트의 최상위 주제 @param {string | null} topicId */
  const rootOf = (topicId) => {
    const topics = store.listTopics().topics
    let cur = topics.find((t) => t.id === topicId)
    while (cur?.parentId) cur = topics.find((t) => t.id === cur?.parentId)
    return cur ?? null
  }

  /** @type {Set<string>} 그만 보기로 고른 keywordKey (사용자 한 명) */
  const dismissed = new Set()
  /** @type {{ noteId: string, sourceNoteId: string, keywordKey: string, type: 'opened' | 'navigated' }[]} */
  const events = []

  return {
    /**
     * 노트의 알림 (계약 NoteReminders). 표에 없는 노트는 분석된 적이 없는 노트다.
     * 위치는 지금 본문에서 찾고, 본문에 글자가 없거나 예전 노트에서 quote가 사라졌으면 그 키워드는 뺀다.
     * @param {string} noteId
     */
    list(noteId) {
      const note = store.getNote(noteId)
      const mine = REMINDERS.filter((r) => noteIds.get(r.note) === noteId)
      if (!mine.length) return { noteId, noteVersion: null, items: [] }
      const items = []
      for (const r of mine) {
        const keywordKey = keywordKeyOf(r.keyword)
        if (dismissed.has(keywordKey)) continue
        const start = note.body.indexOf(r.surface)
        const sourceId = noteIds.get(r.source)
        if (start < 0 || !sourceId) continue
        const source = store.getNote(sourceId)
        const quoteStart = source.body.indexOf(r.quote)
        if (quoteStart < 0) continue
        const topic = rootOf(source.topicId)
        // 선후는 두 노트의 최상위 주제(과목)에 적힌 수강 학기로 가린다. 한쪽이라도 없으면 unknown, 예전 과목이 뒤면 뺀다
        const mineTopic = rootOf(note.topicId)
        const cmp =
          mineTopic?.term && topic?.term
            ? compareTerm(
                { termYear: /** @type {number} */ (topic.termYear), term: topic.term },
                { termYear: /** @type {number} */ (mineTopic.termYear), term: mineTopic.term },
              )
            : 0
        if (cmp > 0) continue
        items.push({
          keyword: r.keyword,
          keywordKey,
          startOffset: start,
          endOffset: start + r.surface.length,
          surface: r.surface,
          timing: mineTopic?.term && topic?.term && cmp < 0 ? 'earlier' : 'unknown',
          source: {
            noteId: source.id,
            noteTitle: source.title,
            topicId: topic?.id ?? null,
            topicName: topic?.name ?? null,
            noteVersion: source.version,
            startOffset: quoteStart,
            endOffset: quoteStart + r.quote.length,
            quote: r.quote,
          },
        })
      }
      return { noteId, noteVersion: note.version, items }
    },

    /**
     * 그만 보기. 틀리면 { field, message }
     * @param {unknown} body
     * @returns {{ field?: string, message?: string }}
     */
    dismiss(body) {
      const keywordKey = checkKeywordKey(body)
      if (typeof keywordKey !== 'string') return keywordKey
      dismissed.add(keywordKeyOf(keywordKey))
      return {}
    },

    /**
     * 열람 기록. 본문이 틀리면 { field, message }, 두 노트 가운데 없는 것이 있으면 { missingNote: true } (store.getNote가 404를 던진다)
     * @param {unknown} body
     * @returns {{ field?: string, message?: string }}
     */
    record(body) {
      const input = asObject(body)
      for (const field of ['noteId', 'sourceNoteId']) {
        const v = input[field]
        if (typeof v !== 'string' || !UUID_RE.test(v))
          return { field, message: `${field}는 노트 id(UUID)입니다.` }
      }
      const keywordKey = checkKeywordKey(body)
      if (typeof keywordKey !== 'string') return keywordKey
      if (input.type !== 'opened' && input.type !== 'navigated')
        return { field: 'type', message: 'type은 opened 또는 navigated입니다.' }
      const noteId = /** @type {string} */ (input.noteId)
      const sourceNoteId = /** @type {string} */ (input.sourceNoteId)
      store.getNote(noteId)
      store.getNote(sourceNoteId)
      events.push({ noteId, sourceNoteId, keywordKey: keywordKeyOf(keywordKey), type: input.type })
      return {}
    },

    /** 쌓인 열람 기록 (테스트용 복사본) */
    events: () => events.map((e) => ({ ...e })),
  }
}

/** @param {unknown} body */
function asObject(body) {
  return typeof body === 'object' && body !== null && !Array.isArray(body)
    ? /** @type {Record<string, unknown>} */ (body)
    : {}
}

/** keywordKey는 1~200자 문자열 (계약). 아니면 { field, message } @param {unknown} body */
function checkKeywordKey(body) {
  const v = asObject(body).keywordKey
  if (typeof v !== 'string' || v.length < 1 || v.length > 200)
    return { field: 'keywordKey', message: 'keywordKey는 1~200자입니다.' }
  return v
}
