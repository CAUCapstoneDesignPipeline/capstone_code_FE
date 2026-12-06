// @ts-check
// 사용자가 모르는 지식 추천(v0.4.0-draft)을 흉내 낸다. 실제 BE·AI는 키워드 그래프와 LLM으로 만든다.
// 규칙: 본문에서 **굵게** 쓴 말을 키워드로 본다. 요청한 노트와 다른 노트가 같은 키워드를 쓰면,
// 그 키워드가 들어간 문장을 두 노트에서 하나씩 골라 근거 A·B로 삼는다. 외부 지식과 결론은 정해 둔 예시 문장이다.
// 같은 추천(같은 두 노트 + 같은 키워드)은 어느 노트에서 분석해도 같은 id다 (BE가 지문으로 묶는 것을 흉내 낸다).
// 같은 노트를 다시 분석하면(2회차부터) 패널의 합치기(11/04 회의)를 확인할 수 있게 일부러 결과를 흔든다:
// 같은 id 카드는 결론을 조금 바꾸고, 역할이 '그대로'인 카드 하나는 빼고, 새 id 카드 3개를 더하고, 순서를 섞는다.
// 같은 id 카드에는 회차마다 돌아가며 역할을 준다(statusRole). 'revised'면 새 revision으로 결론이 바뀐다.
// 추천은 작업이 아니라 지문 단위다(docs api/rules.md "추천 노출과 답"). 이번 회차에 빠진 카드도 근거 문장이 본문에 있으면
// 답 대기로 남는다. 근거 상태는 요청할 때마다 지금 본문과 대조한다(문장을 되돌리면 다시 나온다).
// 외부 지식은 지금 AI가 만들지 않아 기본은 null이다 (AI #19). external 옵션을 켜면 예시 외부 지식을 준다.

import { createHash, randomUUID } from 'node:crypto'
import { analogyEvidences, swapAnalogy } from './fakeAnalogy.mjs'

const BOLD = /\*\*(?=\S)(.+?)(?<=\S)\*\*/g
const SENTENCE = /[^\n.!?]+(?:[.!?]+|$)/gm
const keyOf = (/** @type {string} */ label) =>
  label.normalize('NFC').toLowerCase().replace(/\s+/g, '')

/** 한 작업이 내는 추천 수의 한도. 패널은 5장만 보이므로 넘는 경우도 만든다 (나머지는 대기) */
const MAX_RECOMMENDATIONS = 8
/** 다시 분석할 때마다 더하는 새 id 카드 수 */
const EXTRA_PER_ROUND = 3

/** 같은 id 카드의 역할 순서 (statusRole) */
const ROLES = /** @type {const} */ (['stale', 'evidence_lost', 'revised', 'current'])

/**
 * 다시 분석할 때(round > 1) 같은 id 카드 i번째의 역할. 회차마다 두 칸씩 돌아, stale이던 카드가 다음 회차에 revised가 된다.
 * @param {number} i @param {number} round
 */
export function statusRole(i, round) {
  return ROLES[(i + 2 * round) % ROLES.length]
}

/** 지문 → UUID 모양의 고정 id. 같은 지문이면 늘 같은 id다. 노트 쌍은 순서와 관계없이 같은 지문이 되게 정렬해 넣는다 */
function fingerprintId(/** @type {string} */ text) {
  const h = createHash('sha1').update(text).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`
}

const EXTERNAL = {
  summary: '가짜 서버의 예시 외부 지식입니다. 실제로는 AI가 인터넷에서 찾은 내용과 출처가 온다.',
  sourceUrl: 'https://www.rfc-editor.org/rfc/rfc9110',
}

/**
 * @typedef {{ id: string, title: string, body: string, version: number }} NoteLike
 * @typedef {{ noteId: string, noteTitle: string, noteVersion: number, startOffset: number, endOffset: number, quote: string }} Evidence
 */

/**
 * 노트의 키워드별 첫 문장 (원문 위치 포함). 문장 앞뒤 공백과 굵게 표시(**)는 원문 그대로 둔다.
 * @param {NoteLike} note
 * @returns {Map<string, { label: string, evidence: Evidence }>}
 */
export function keywordSentences(note) {
  /** @type {Map<string, { label: string, evidence: Evidence }>} */
  const out = new Map()
  for (const s of note.body.matchAll(SENTENCE)) {
    const raw = s[0]
    const lead = raw.length - raw.trimStart().length
    const start = /** @type {number} */ (s.index) + lead
    const end = /** @type {number} */ (s.index) + raw.trimEnd().length
    if (end <= start) continue
    const quote = note.body.slice(start, end)
    for (const m of quote.matchAll(BOLD)) {
      const key = keyOf(m[1])
      if (out.has(key)) continue
      out.set(key, {
        label: m[1],
        evidence: {
          noteId: note.id,
          noteTitle: note.title,
          noteVersion: note.version,
          startOffset: start,
          endOffset: end,
          quote,
        },
      })
    }
  }
  return out
}

/**
 * 요청한 노트(P)와 다른 노트(Q)가 같은 키워드를 쓰면 추천 하나. 다른 노트와 공유한 키워드마다 하나씩, 최대 8개.
 * round는 이 노트를 몇 번째로 분석하는지다 (1부터). 2회차부터는 위 머리말처럼 결과를 흔든다.
 * revisions는 추천 id → 마지막으로 준 revision이다 (처음은 1). 새 revision을 주면 여기에 적는다.
 * external이면 예시 외부 지식을, 아니면 null을 준다.
 * @param {NoteLike} note @param {NoteLike[]} others @param {number} [round]
 * @param {Map<string, number>} [revisions] @param {boolean} [external]
 */
export function buildRecommendations(
  note,
  others,
  round = 1,
  revisions = new Map(),
  external = false,
) {
  const mine = keywordSentences(note)
  /** @type {{ other: NoteLike, key: string, A: Evidence, B: Evidence, label: string, shared: string[] }[]} */
  const pairs = []
  for (const other of others) {
    if (other.id === note.id) continue
    const theirs = keywordSentences(other)
    const shared = [...mine.keys()].filter((k) => theirs.has(k))
    const labels = shared.map((k) => /** @type {{ label: string }} */ (mine.get(k)).label)
    for (const key of shared) {
      const m = /** @type {{ label: string, evidence: Evidence }} */ (mine.get(key))
      const t = /** @type {{ evidence: Evidence }} */ (theirs.get(key))
      pairs.push({ other, key, A: m.evidence, B: t.evidence, label: m.label, shared: labels })
    }
  }
  const again = round > 1 ? ` (${round}번째 분석)` : ''
  const card = (
    /** @type {(typeof pairs)[number]} */ p,
    /** @type {string} */ id,
    /** @type {string} */ conclusion,
  ) => ({
    id,
    revision: revisions.get(id) ?? 1,
    freshness: /** @type {const} */ ('current'),
    evidenceA: p.A,
    evidenceB: p.B,
    externalKnowledge: external ? EXTERNAL : null,
    conclusion,
    relatedKeywords: p.shared,
  })
  let out = pairs.map((p, i) => {
    const id = fingerprintId(`${[note.id, p.other.id].sort().join('|')}|${p.key}`)
    const conclusion = `'${note.title}'와 '${p.other.title}'는 '${p.label}'로 이어집니다. (가짜 서버의 예시 결론)${again}`
    if (round === 1) return card(p, id, conclusion)
    const role = statusRole(i, round)
    if (role === 'revised') {
      const revision = (revisions.get(id) ?? 1) + 1
      revisions.set(id, revision)
      return card(p, id, `${conclusion} [근거 갱신 rev ${revision}]`)
    }
    return card(p, id, conclusion)
  })
  if (round > 1 && pairs.length > 0) {
    // 역할이 '그대로'(current)인 카드 하나는 이번 결과에서 빠진다 (막힌 카드·갱신 카드는 늘 보이게)
    const drop = pairs.findIndex((_, i) => statusRole(i, round) === 'current')
    if (drop >= 0) out.splice(drop, 1)
    // 새 id 카드: 같은 근거를 다른 관점으로 본 예시. 회차마다 id가 새로 생긴다
    for (let i = 0; i < EXTRA_PER_ROUND; i++) {
      const p = pairs[(round + i) % pairs.length]
      out.push(
        card(
          p,
          fingerprintId(`${note.id}|${p.other.id}|${p.key}|round${round}|${i}`),
          `'${p.label}'를 다른 관점(${round}-${i + 1})에서 보면 '${p.other.title}'의 내용이 새롭게 읽힙니다. (가짜 서버의 예시 결론)`,
        ),
      )
    }
    // BE 순서(점수 순)가 회차마다 달라진다
    const score = (/** @type {{ id: string }} */ r) => fingerprintId(`${r.id}|${round}`)
    out = out.sort((a, b) => score(a).localeCompare(score(b)))
  }
  return out.slice(0, MAX_RECOMMENDATIONS)
}

/** 최종 답. 이 답 뒤 다른 답은 409 REVIEW_CONFLICT다 (docs PR #22) */
const FINAL = new Set(['understood', 'known'])

/** 노트별 추천 작업이 돌려주는 카드 수 (계약: 한 작업에 최대 5개) */
const JOB_CARD_LIMIT = 5
/** 비슷한 개념 추천은 따로 최대 3개 (계약: 새 결론 추천의 5개와 별개) */
const ANALOGY_CARD_LIMIT = 3

/**
 * 추천 작업. 같은 노트에 끝나지 않은 작업이 있으면 그 작업을 돌려준다. runMs 뒤에 끝난다.
 * 끝난 작업의 recommendations는 조회할 때 그 노트가 근거인 답할 수 있는 추천이다 (docs api/rules.md "추천 노출과 답").
 * outcome은 추천 있음 RECOMMENDED · 없음 NO_RECOMMENDATIONS. fail이면 RECOMMENDATION_FAILED + 빈 배열로 끝난다 (--fail-analysis).
 * @param {{ getNote: (id: string) => NoteLike | undefined, allNotes: () => NoteLike[], now: () => string,
 *   topicOf?: (noteId: string) => { id: string, name: string }, analogy?: { on: () => boolean } | null, connections?: { cardLimit: () => number | null } | null }} deps
 *   topicOf는 노트의 지금 최상위 주제 (미분류는 none). connections는 connections_home(docs #63)이 켜진 때 카드 장수를 주는 함수다: 켜져 있으면
 *   새 결론 카드에 checkRank를 주고 추천 작업 조회는 그 순서로 앞에서 장수만큼만 준다. 없거나 null이면 지금처럼 최신순 5장이다. analogy는 --analogy일 때만 있다: 켜져 있으면 모든 카드에 kind를 주고
 *   비슷한 개념 카드(kind=analogy)를 보인다. 없거나 꺼져 있으면 비슷한 개념 카드는 없는 추천과 같고 kind·analogy도 어디에도 없다
 * @param {{ runMs?: number, fail?: boolean, external?: boolean }} [options]
 */
export function createRecommendationQueue(deps, options = {}) {
  const runMs = options.runMs ?? 1500
  /** @type {Map<string, any>} */
  const jobs = new Map()
  /** @type {Map<string, string>} 노트 → 끝나지 않은 작업 */
  const active = new Map()
  /** @type {Map<string, string | null>} 추천 id → 받은 답 (아직 없으면 null) */
  const feedback = new Map()
  /** @type {Map<string, string>} 추천 id → 상태를 정한 답의 시각 (최종 답은 처음 것, 아니면 최근 것) */
  const answeredAt = new Map()
  /** @type {Map<string, number>} 노트 → 끝난 추천 작업 수 (다시 분석한 회차) */
  const rounds = new Map()
  /** @type {Map<string, number>} 추천 id → 마지막으로 준 revision */
  const revisions = new Map()
  /** @type {Map<string, any>} 추천 id → 가장 새 카드 (evidenceA는 그 카드를 낸 작업이 요청한 노트) */
  const cards = new Map()
  /** @type {Map<string, string>} 추천 id → 가장 새 카드가 나온 시각 */
  const createdAt = new Map()
  const unassigned = { id: 'none', name: '미분류' }

  /** 비슷한 개념 추천이 이 사용자에게 켜져 있다 */
  const analogyOn = () => deps.analogy?.on() === true
  /** 꺼져 있을 때의 비슷한 개념 카드: 없는 추천과 같다 (조회·답·챗봇 모두 404) @param {any} card */
  const hidden = (card) => card.kind === 'analogy' && !analogyOn()

  /** 근거 문장이 모두 지금 본문에 그대로 있는지 (노트가 지워졌으면 false). 비슷한 개념 카드는 대응 항목의 근거도 모두 본다 @param {any} card */
  function intact(card) {
    return [card.evidenceA, card.evidenceB, ...analogyEvidences(card)].every(
      (/** @type {Evidence} */ e) => {
        const note = deps.getNote(e.noteId)
        return note !== undefined && note.body.includes(e.quote)
      },
    )
  }

  /** 카드의 근거 offset·제목·version을 지금 노트에 맞춘다 @param {Evidence} e */
  function current(e) {
    const note = deps.getNote(e.noteId)
    if (!note) return e
    const start = note.body.indexOf(e.quote)
    return {
      ...e,
      noteTitle: note.title,
      noteVersion: note.version,
      startOffset: start < 0 ? e.startOffset : start,
      endOffset: start < 0 ? e.endOffset : start + e.quote.length,
    }
  }

  /** 비슷한 개념 카드의 근거를 지금 노트에 맞춘다 (카드 자체는 그대로) @param {any} card */
  const freshAnalogy = (card) => ({
    ...card.analogy,
    mappings: card.analogy.mappings.map((/** @type {any} */ m) => ({
      ...m,
      evidenceA: current(m.evidenceA),
      evidenceB: current(m.evidenceB),
    })),
  })

  /** 두 근거 노트 (순서 없이). 종류가 다르면 다른 추천이라 answeredSameNotes도 같은 종류끼리만 센다 @param {any} card */
  const pairOf = (card) =>
    [
      card.kind === 'analogy' ? 'analogy' : 'conclusion',
      card.evidenceA.noteId,
      card.evidenceB.noteId,
    ]
      .sort()
      .join('|')

  /** 답할 수 있는 추천: 최종 답이 없고 근거가 살아 있다. 새로 나온 순 */
  function open() {
    /** @type {Map<string, number>} 두 근거 노트 → 이미 최종 답을 받은 추천 수 (answeredSameNotes) */
    const answeredPairs = new Map()
    for (const [id, card] of cards) {
      if (!FINAL.has(feedback.get(id) ?? '')) continue
      answeredPairs.set(pairOf(card), (answeredPairs.get(pairOf(card)) ?? 0) + 1)
    }
    const out = []
    for (const [id, card] of cards) {
      const action = feedback.get(id) ?? null
      if (action !== null && action !== 'confused') continue
      if (hidden(card) || !intact(card)) continue
      const evidenceA = current(card.evidenceA)
      const evidenceB = current(card.evidenceB)
      out.push({
        ...card,
        freshness: 'current',
        evidenceA,
        evidenceB,
        ...(analogyOn() && { kind: card.kind ?? 'conclusion' }),
        ...(card.analogy && { analogy: freshAnalogy(card) }),
        status: action === 'confused' ? 'confused' : 'pending',
        topicA: deps.topicOf?.(evidenceA.noteId) ?? unassigned,
        topicB: deps.topicOf?.(evidenceB.noteId) ?? unassigned,
        createdAt: createdAt.get(id) ?? deps.now(),
        answeredSameNotes: answeredPairs.get(pairOf(card)) ?? 0,
      })
    }
    out.sort((x, y) => y.createdAt.localeCompare(x.createdAt) || x.id.localeCompare(y.id))
    // connections_home이 켜진 계정에만: 새 결론 추천을 검사 결과 순으로 줄 세운 자리. 목록 자체의 순서(최신순)는 그대로다.
    // 가짜 서버에는 검사 판정이 없어 카드 id에서 정한 값으로 순서를 만든다 (같은 카드는 늘 같은 자리, 자리는 겹치지 않는다)
    if (deps.connections?.cardLimit() == null) return out
    const ranked = out
      .filter((r) => r.kind !== 'analogy')
      .sort((x, y) => checkKey(x.id).localeCompare(checkKey(y.id)))
    return out.map((r) => {
      const at = ranked.indexOf(r)
      return at < 0 ? r : { ...r, checkRank: at }
    })
  }

  /** 검사 결과 순을 흉내 내는 키 @param {string} id */
  const checkKey = (id) => fingerprintId(`check|${id}`)

  /** 이 노트가 근거인 카드. evidenceA가 이 노트가 되게 돌린다 @param {string} noteId */
  function cardsFor(noteId) {
    return open()
      .filter((r) => r.evidenceA.noteId === noteId || r.evidenceB.noteId === noteId)
      .sort((x, y) => (x.checkRank ?? 0) - (y.checkRank ?? 0))
      .map(
        ({
          status: _s,
          topicA: _a,
          topicB: _b,
          createdAt: _c,
          answeredSameNotes: _n,
          checkRank: _r,
          ...card
        }) =>
          card.evidenceA.noteId === noteId
            ? card
            : {
                ...card,
                evidenceA: card.evidenceB,
                evidenceB: card.evidenceA,
                ...(card.analogy && { analogy: swapAnalogy(card.analogy) }),
              },
      )
  }

  /** @param {string} id @param {any} card */
  function remember(id, card) {
    cards.set(id, card)
    createdAt.set(id, deps.now())
    if (!feedback.has(id)) feedback.set(id, null)
  }

  return {
    /** 탈퇴: 추천 작업·카드·답을 모두 지운다 */
    reset() {
      for (const map of [jobs, active, feedback, answeredAt, rounds, revisions, cards, createdAt])
        map.clear()
    },

    /** @param {NoteLike} note */
    request(note) {
      const running = active.get(note.id)
      if (running) return { ...jobs.get(running), recommendations: [] }
      const job = {
        id: randomUUID(),
        noteId: note.id,
        status: 'pending',
        outcome: null,
        recommendations: [],
        createdAt: deps.now(),
        completedAt: null,
      }
      jobs.set(job.id, job)
      active.set(note.id, job.id)
      setTimeout(() => {
        active.delete(note.id)
        const now = deps.getNote(note.id)
        const round = (rounds.get(note.id) ?? 0) + 1
        rounds.set(note.id, round)
        const recommendations =
          now && !options.fail
            ? buildRecommendations(now, deps.allNotes(), round, revisions, options.external)
            : []
        // 같은 id로 다시 온 추천은 이미 받은 답을 지우지 않는다. 이번에 안 나온 추천도 지우지 않는다
        for (const r of recommendations) remember(r.id, r)
        jobs.set(job.id, {
          ...job,
          status: 'completed',
          outcome: options.fail ? 'RECOMMENDATION_FAILED' : null,
          completedAt: deps.now(),
        })
      }, runMs).unref?.()
      return { ...job }
    },

    /**
     * 추천 카드의 답. 없는 추천이면 'missing'.
     * 근거 문장이 지금 본문에 없으면 어떤 답이든 'stale'(409 RECOMMENDATION_STALE).
     * 같은 답 재전송·confused 뒤 최종 답은 'ok'(204). 최종 답(understood·known) 뒤 다른 답은 'conflict'(409 REVIEW_CONFLICT).
     * Galaxy 데모는 이 최신 답을 읽어 이해 안 됨 표시를 계산한다 (#49).
     * @param {string} recommendationId @param {string} action
     * @returns {'ok' | 'missing' | 'stale' | 'conflict'}
     */
    feedback(recommendationId, action) {
      const card = cards.get(recommendationId)
      if (!feedback.has(recommendationId) || !card || hidden(card)) return 'missing'
      if (!intact(card)) return 'stale'
      const before = feedback.get(recommendationId)
      if (before && FINAL.has(before)) return before === action ? 'ok' : 'conflict'
      feedback.set(recommendationId, action)
      answeredAt.set(recommendationId, deps.now())
      return 'ok'
    },

    /**
     * 유효한 confused 추천이 하나라도 남아 있는지. 답이 없으면 undefined로 고정 데모 예시를 유지한다.
     * @param {string} label
     * @returns {boolean | undefined}
     */
    isKeywordConfused(label) {
      const key = keyOf(label)
      let answered = false
      for (const [id, card] of cards) {
        if (!card.relatedKeywords.some((/** @type {string} */ word) => keyOf(word) === key))
          continue
        const action = feedback.get(id)
        if (!action) continue
        answered = true
        if (action !== 'confused' || !intact(card)) continue
        return true
      }
      return answered ? false : undefined
    },

    /**
     * 작업 없이 만든 추천 카드를 등록한다 (Galaxy·그래프 v2 데모의 추천).
     * 등록하면 답(feedback)·챗봇·목록이 다른 카드와 같이 동작한다. 이미 받은 답은 action으로 둔다
     * @param {any} card @param {string | null} [action]
     */
    register(card, action = null) {
      remember(card.id, card)
      revisions.set(card.id, card.revision)
      if (action !== null && feedback.get(card.id) === null) {
        feedback.set(card.id, action)
        answeredAt.set(card.id, deps.now())
      }
    },

    /**
     * "이해가 안 됨"·"이해함"으로 답한 추천 (그래프의 지식 노드, 계약 반영 전 가정 BE #170).
     * "알고 있던 내용"·답 없음·근거 소실은 뺀다 (노드가 없어진다)
     * @returns {{ card: any, understanding: 'confused' | 'understood' }[]}
     */
    answeredKnowledge() {
      /** @type {{ card: any, understanding: 'confused' | 'understood' }[]} */
      const out = []
      for (const [id, card] of cards) {
        const action = feedback.get(id)
        if (action !== 'confused' && action !== 'understood') continue
        // 비슷한 개념 추천은 경로 키워드가 없어 주제 그래프의 지식 노드에 넣지 않는다
        if (card.kind === 'analogy' || !intact(card)) continue
        out.push({ card, understanding: action })
      }
      return out
    },

    /** GET /recommendations의 목록 */
    open,

    /**
     * 답한 추천 (그래프 v2의 연결). 근거가 살아 있는지(intact)와 근거 노트가 남아 있는지(exists)를 함께 준다
     * @returns {{ card: any, action: string, answeredAt: string, intact: boolean, exists: boolean }[]}
     */
    answered() {
      const out = []
      for (const [id, card] of cards) {
        const action = feedback.get(id)
        if (!action || hidden(card)) continue
        const exists = [card.evidenceA, card.evidenceB].every(
          (/** @type {Evidence} */ e) => deps.getNote(e.noteId) !== undefined,
        )
        out.push({
          card: {
            ...card,
            evidenceA: current(card.evidenceA),
            evidenceB: current(card.evidenceB),
            ...(card.analogy && { analogy: freshAnalogy(card) }),
          },
          action,
          answeredAt: answeredAt.get(id) ?? deps.now(),
          intact: intact(card),
          exists,
        })
      }
      return out
    },

    /** 마지막으로 준 추천 카드 (챗봇이 카드 내용을 채울 때 쓴다) @param {string} recommendationId */
    find(recommendationId) {
      const card = cards.get(recommendationId)
      return card && hidden(card) ? undefined : card
    },

    /** @param {string} jobId */
    get(jobId) {
      const job = jobs.get(jobId)
      if (!job) return undefined
      if (job.status !== 'completed' || job.outcome === 'RECOMMENDATION_FAILED') return { ...job }
      const mine = cardsFor(job.noteId)
      // 켜져 있으면 새 결론 추천 최대 5개 뒤에 비슷한 개념 추천 최대 3개 (옵션이 없으면 비슷한 개념 카드가 없어 앞의 5개만 남는다).
      // connections_home이 켜진 계정은 검사 결과 순으로 앞에서 설정한 장수만큼이다 (여기서는 카드 수로 센다)
      const recommendations = [
        ...mine
          .filter((r) => r.kind !== 'analogy')
          .slice(0, deps.connections?.cardLimit() ?? JOB_CARD_LIMIT),
        ...mine.filter((r) => r.kind === 'analogy').slice(0, ANALOGY_CARD_LIMIT),
      ]
      return {
        ...job,
        outcome: recommendations.length > 0 ? 'RECOMMENDED' : 'NO_RECOMMENDATIONS',
        recommendations,
      }
    },
  }
}
