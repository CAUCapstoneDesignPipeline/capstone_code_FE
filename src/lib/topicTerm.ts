import type { Features, Topic } from '../api'
import { isReminderEnabled } from '../api/features'

/** 수강 학기 (docs #61 Topic.term). first 1학기, summer 여름, second 2학기, winter 겨울 */
export type Term = NonNullable<Topic['term']>

/** 학기 순서(같은 연도 안의 선후)대로. 화면 문구도 이 순서다 */
export const TERMS: readonly { value: Term; label: string }[] = [
  { value: 'first', label: '1학기' },
  { value: 'summer', label: '여름' },
  { value: 'second', label: '2학기' },
  { value: 'winter', label: '겨울' },
]

/**
 * 겨울을 골랐을 때 함께 보일 기간 (api/rules.md "수강 학기": 겨울 학기의 연도는 시작한 해다).
 * 연도도 골랐으면 그 해 12월부터 이듬해 2월까지, 연도가 없으면 어느 해를 고를지 알린다. 겨울이 아니면 null
 */
export function winterPeriod(value: TermValue): string | null {
  if (value.term !== 'winter') return null
  if (value.year === null) return '12월 ~ 이듬해 2월 · 연도는 시작한 해를 고르세요'
  return `${value.year}년 12월 ~ ${value.year + 1}년 2월`
}

/** 계약의 연도 범위 (api/rules.md "수강 학기") */
export const TERM_YEAR_MIN = 2000
export const TERM_YEAR_MAX = 2100
/** 고르기 쉽게 보일 연도: 올해 다음 해부터 이만큼 앞선 해까지 */
const YEARS_BACK = 10

/** 입력 칸의 값. 하나만 고른 상태도 담는다 (저장하지 않는다) */
export interface TermValue {
  year: number | null
  term: Term | null
}

/** 보낼 수 있는 수강 학기: 둘 다 값이거나(적기) 둘 다 null(비우기). 하나만 보내면 400이다 */
export type TermUpdate = { termYear: number; term: Term } | { termYear: null; term: null }

export const EMPTY_TERM: TermValue = { year: null, term: null }

/** 주제에 적힌 수강 학기. 적지 않은 주제는 응답에 두 필드가 없다 */
export function termOf(topic: Topic): TermValue {
  return { year: topic.termYear ?? null, term: topic.term ?? null }
}

/**
 * 이 주제에 수강 학기 입력을 보이는지. 최상위 주제이고 이 계정에 알림이 켜져 있을 때만이다
 * (api/rules.md "수강 학기": 앱은 알림이 켜진 계정에만 입력을 보인다). 받는 중이거나 실패하면 꺼진 것으로 본다
 */
export function canEditTopicTerm(topic: Topic | undefined, features: Features | undefined) {
  return topic !== undefined && topic.parentId === null && isReminderEnabled(features)
}

/**
 * 연도 고르기의 목록 (최근 해가 위). 올해 다음 해부터 YEARS_BACK년 전까지이고 계약 범위(2000~2100) 밖은 뺀다.
 * 적어 둔 연도가 목록 밖이면 그 해도 넣는다
 */
export function termYearOptions(thisYear: number, saved: number | null = null): number[] {
  const years = new Set<number>()
  for (let y = thisYear + 1; y >= thisYear - YEARS_BACK; y--) years.add(y)
  if (saved !== null) years.add(saved)
  return [...years].filter((y) => y >= TERM_YEAR_MIN && y <= TERM_YEAR_MAX).sort((a, b) => b - a)
}

/**
 * 입력값으로 보낼 본문. 둘 다 있으면 적고, 둘 다 없으면 비운다. 하나만 있으면 보내지 않는다(null)
 */
export function termUpdate(value: TermValue): TermUpdate | null {
  if (value.year !== null && value.term !== null) return { termYear: value.year, term: value.term }
  if (value.year === null && value.term === null) return { termYear: null, term: null }
  return null
}

/**
 * 입력 하나를 바꾼 뒤의 입력값과 보낼 본문. 저장된 값(saved)과 같거나 하나만 고른 상태면 보내지 않는다(update null).
 * 'clear'는 비우기다
 */
export function changeTerm(
  saved: TermValue,
  draft: TermValue,
  change: Partial<TermValue> | 'clear',
): { draft: TermValue; update: TermUpdate | null } {
  const next = change === 'clear' ? EMPTY_TERM : { ...draft, ...change }
  const update = termUpdate(next)
  const same = next.year === saved.year && next.term === saved.term
  return { draft: next, update: same ? null : update }
}

/** 보낸 본문을 주제에 미리 반영한다 (목록 캐시의 낙관적 갱신). 비우면 두 필드를 뺀다(응답과 같은 모양) */
export function withTerm(topic: Topic, update: TermUpdate): Topic {
  const next = { ...topic }
  if (update.termYear === null) {
    delete next.termYear
    delete next.term
  } else {
    next.termYear = update.termYear
    next.term = update.term
  }
  return next
}
