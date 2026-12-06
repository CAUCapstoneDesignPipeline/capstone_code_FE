import { describe, expect, it } from 'vitest'
import type { Features, Topic } from '../api'
import {
  canEditTopicTerm,
  changeTerm,
  EMPTY_TERM,
  termOf,
  termUpdate,
  termYearOptions,
  winterPeriod,
  withTerm,
} from './topicTerm'

const topic = (id: string, parentId: string | null = null, extra: Partial<Topic> = {}): Topic => ({
  id,
  parentId,
  name: id,
  sortOrder: 0,
  noteCount: 0,
  colorSlot: null,
  createdAt: '2026-03-02T00:00:00Z',
  ...extra,
})

const OFF: Features = {
  graphV2Enabled: false,
  graphV2StarfieldEnabled: false,
  graphV2SandEnabled: false,
}
const ON: Features = { ...OFF, reminderEnabled: true }

describe('수강 학기 입력을 보이는 곳 (docs #61)', () => {
  it('알림이 켜진 계정의 최상위 주제에만 보인다', () => {
    expect(canEditTopicTerm(topic('os'), ON)).toBe(true)
  })

  it.each([
    ['알림이 꺼진 계정', topic('os'), OFF],
    ['reminderEnabled가 false인 계정', topic('os'), { ...OFF, reminderEnabled: false }],
    ['기능 플래그를 아직 받지 못한 때', topic('os'), undefined],
    ['하위 주제', topic('vm', 'os'), ON],
    ['주제가 없을 때(미분류)', undefined, ON],
  ])('%s에는 보이지 않는다', (_, t, features) => {
    expect(canEditTopicTerm(t, features)).toBe(false)
  })
})

describe('연도 목록', () => {
  it('올해 다음 해부터 10년 전까지, 최근 해가 위다', () => {
    const years = termYearOptions(2026)
    expect(years[0]).toBe(2027)
    expect(years.at(-1)).toBe(2016)
    expect(years).toHaveLength(12)
  })

  it('계약 범위(2000~2100)를 넘지 않는다', () => {
    expect(termYearOptions(2005).at(-1)).toBe(2000)
    expect(termYearOptions(2100)[0]).toBe(2100)
  })

  it('적어 둔 연도가 목록 밖이면 그 해도 넣는다', () => {
    expect(termYearOptions(2026, 2009)).toContain(2009)
    expect(termYearOptions(2026, 2020)).toHaveLength(12)
  })
})

describe('보낼 본문', () => {
  it('둘 다 고르면 termYear·term을 함께 보낸다', () => {
    expect(termUpdate({ year: 2025, term: 'second' })).toEqual({ termYear: 2025, term: 'second' })
  })

  it('하나만 고른 상태는 보내지 않는다', () => {
    expect(termUpdate({ year: 2025, term: null })).toBeNull()
    expect(termUpdate({ year: null, term: 'winter' })).toBeNull()
  })

  it('둘 다 없으면 둘 다 null을 보낸다 (비우기)', () => {
    expect(termUpdate(EMPTY_TERM)).toEqual({ termYear: null, term: null })
  })
})

describe('입력을 바꿀 때', () => {
  it('비어 있던 주제에 연도만 고르면 저장하지 않고, 학기까지 고르면 저장한다', () => {
    const first = changeTerm(EMPTY_TERM, EMPTY_TERM, { year: 2026 })
    expect(first).toEqual({ draft: { year: 2026, term: null }, update: null })
    const second = changeTerm(EMPTY_TERM, first.draft, { term: 'first' })
    expect(second.update).toEqual({ termYear: 2026, term: 'first' })
  })

  it('적어 둔 학기의 연도를 "연도"로 돌리면 하나만 남아 저장하지 않는다', () => {
    const saved = { year: 2025, term: 'summer' as const }
    expect(changeTerm(saved, saved, { year: null })).toEqual({
      draft: { year: null, term: 'summer' },
      update: null,
    })
  })

  it('비우기는 둘 다 null을 보낸다', () => {
    const saved = { year: 2025, term: 'summer' as const }
    expect(changeTerm(saved, saved, 'clear')).toEqual({
      draft: EMPTY_TERM,
      update: { termYear: null, term: null },
    })
  })

  it('저장된 값과 같아지면 보내지 않는다', () => {
    const saved = { year: 2025, term: 'second' as const }
    expect(changeTerm(saved, saved, { term: 'second' }).update).toBeNull()
    // 적지 않은 주제에서 하나만 고른 뒤 비우기: 보낼 것이 없다
    expect(changeTerm(EMPTY_TERM, { year: 2026, term: null }, 'clear').update).toBeNull()
  })

  it('학기를 바꾸면 연도와 함께 보낸다 (한쪽만 보내면 400이다)', () => {
    const saved = { year: 2025, term: 'first' as const }
    expect(changeTerm(saved, saved, { term: 'winter' }).update).toEqual({
      termYear: 2025,
      term: 'winter',
    })
  })
})

describe('주제의 수강 학기', () => {
  it('적지 않은 주제는 두 값이 null이다 (응답에 필드가 없다)', () => {
    expect(termOf(topic('os'))).toEqual(EMPTY_TERM)
    expect(termOf(topic('os', null, { termYear: 2024, term: 'winter' }))).toEqual({
      year: 2024,
      term: 'winter',
    })
  })

  it('미리 반영할 때 비우면 두 필드를 빼서 학기를 적기 전의 모양과 같다', () => {
    const before = topic('os')
    const written = withTerm(before, { termYear: 2026, term: 'first' })
    expect(written).toEqual({ ...before, termYear: 2026, term: 'first' })
    const cleared = withTerm(written, { termYear: null, term: null })
    expect(cleared).toEqual(before)
    expect(cleared).not.toHaveProperty('termYear')
    expect(cleared).not.toHaveProperty('term')
  })
})

describe('겨울 학기의 기간 (연도는 시작한 해)', () => {
  it('연도와 겨울을 고르면 그 해 12월부터 이듬해 2월까지다', () => {
    expect(winterPeriod({ year: 2025, term: 'winter' })).toBe('2025년 12월 ~ 2026년 2월')
  })

  it('겨울만 골랐으면 시작한 해를 고르라고 알린다', () => {
    expect(winterPeriod({ year: null, term: 'winter' })).toBe(
      '12월 ~ 이듬해 2월 · 연도는 시작한 해를 고르세요',
    )
  })

  it('겨울이 아니면 보이지 않는다', () => {
    expect(winterPeriod({ year: 2025, term: 'second' })).toBeNull()
    expect(winterPeriod({ year: 2025, term: null })).toBeNull()
    expect(winterPeriod(EMPTY_TERM)).toBeNull()
  })
})
