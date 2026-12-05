import { describe, expect, it } from 'vitest'
import { relativeDay } from './relativeDate'

const now = new Date(2026, 11, 5, 9, 0)
const daysAgo = (n: number, hour = 12) => new Date(2026, 11, 5 - n, hour).toISOString()

describe('마지막으로 고친 때', () => {
  it('오늘·어제·N일 전·지난주·N주 전', () => {
    expect(relativeDay(daysAgo(0, 8), now)).toBe('오늘')
    // 어제 밤 늦게 고쳤어도 달력으로 하루 전이면 어제
    expect(relativeDay(daysAgo(1, 23), now)).toBe('어제')
    expect(relativeDay(daysAgo(2), now)).toBe('2일 전')
    expect(relativeDay(daysAgo(6), now)).toBe('6일 전')
    expect(relativeDay(daysAgo(7), now)).toBe('지난주')
    expect(relativeDay(daysAgo(13), now)).toBe('지난주')
    expect(relativeDay(daysAgo(14), now)).toBe('2주 전')
    expect(relativeDay(daysAgo(27), now)).toBe('3주 전')
  })

  it('그보다 오래되면 날짜, 올해가 아니면 연도까지. 깨진 값은 빈 글자', () => {
    expect(relativeDay(new Date(2026, 9, 3, 12).toISOString(), now)).toBe('10월 3일')
    expect(relativeDay(new Date(2025, 9, 3, 12).toISOString(), now)).toBe('2025년 10월 3일')
    expect(relativeDay('garbage', now)).toBe('')
  })
})
