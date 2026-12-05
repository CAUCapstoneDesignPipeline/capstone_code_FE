/** 하루 (ms) */
const DAY = 24 * 60 * 60 * 1000

/** 그 시각이 속한 현지 날짜의 0시 */
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()

/**
 * 주제 화면 노트 줄의 "마지막으로 고친 때" (주제색·라벨 설계서 9장, Figma TC-11).
 * 오늘 · 어제 · N일 전(2~6) · 지난주(7~13) · N주 전(2~3주) · 그보다 오래되면 날짜(올해면 월·일, 아니면 연도까지).
 * 날짜는 현지 달력으로 센다 (어제 밤 11시에 고친 노트는 오늘 아침에 "어제").
 */
export function relativeDay(value: string, now: Date = new Date()): string {
  const at = new Date(value)
  if (Number.isNaN(at.getTime())) return ''
  const days = Math.round((startOfDay(now) - startOfDay(at)) / DAY)
  if (days <= 0) return '오늘'
  if (days === 1) return '어제'
  if (days < 7) return `${days}일 전`
  if (days < 14) return '지난주'
  if (days < 28) return `${Math.floor(days / 7)}주 전`
  return at.toLocaleDateString(
    'ko-KR',
    at.getFullYear() === now.getFullYear()
      ? { month: 'long', day: 'numeric' }
      : { year: 'numeric', month: 'long', day: 'numeric' },
  )
}
