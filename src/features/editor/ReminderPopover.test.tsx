import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Reminder } from '../../api'
import {
  REMINDER_DISMISS_LABEL,
  REMINDER_HEADING_EARLIER,
  REMINDER_HEADING_UNKNOWN,
  REMINDER_OPEN_NOTE_LABEL,
  ReminderPopoverView,
} from './ReminderPopover'

const TOPIC_ID = '5b20c1d4-8f2a-4e61-9b3a-2d7f0c9e1a44'

/** 지어낸 알림 하나 */
function reminder(extra: Partial<Reminder> = {}, source: Partial<Reminder['source']> = {}) {
  return {
    keyword: '캐시 메모리',
    keywordKey: '캐시 메모리',
    startOffset: 8,
    endOffset: 14,
    surface: '캐시 메모리',
    timing: 'earlier',
    ...extra,
    source: {
      noteId: '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f',
      noteTitle: '기억 장치 정리',
      topicId: TOPIC_ID,
      topicName: '컴퓨터구조',
      noteVersion: 2,
      startOffset: 0,
      endOffset: 30,
      quote: '캐시 메모리는 자주 쓰는 데이터를 가까운 곳에 두는 장치이다.',
      ...source,
    },
  } satisfies Reminder
}

const render = (r: Reminder) =>
  renderToStaticMarkup(
    <ReminderPopoverView
      reminder={r}
      colors={new Map([[TOPIC_ID, 'topic-3']])}
      onOpenNote={() => {}}
      onDismiss={() => {}}
    />,
  )

const text = (html: string) => html.replace(/<[^>]+>/g, '')

describe('전에 배운 내용 창', () => {
  it('earlier면 "전에 배운 내용이에요"이고 주제·노트 제목·문장·버튼 둘 순서다', () => {
    const html = render(reminder())
    expect(html).toContain('role="dialog"')
    expect(html).toContain(`aria-label="${REMINDER_HEADING_EARLIER}"`)
    const t = text(html)
    const order = [
      '전에 배운 내용이에요',
      '컴퓨터구조',
      '기억 장치 정리',
      '캐시 메모리는 자주 쓰는 데이터를 가까운 곳에 두는 장치이다.',
      REMINDER_OPEN_NOTE_LABEL,
      REMINDER_DISMISS_LABEL,
    ].map((s) => t.indexOf(s))
    expect(order.every((at) => at >= 0)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    expect(t).not.toContain(REMINDER_HEADING_UNKNOWN)
    // 주제는 색 칩 표식이고, 버튼 문구는 지시와 같다
    expect(html).toContain('var(--color-topic-3)')
    expect(REMINDER_OPEN_NOTE_LABEL).toBe('노트 열기')
    expect(REMINDER_DISMISS_LABEL).toBe('이 키워드는 그만 보기')
  })

  it('unknown이면 "다른 주제에서 다룬 내용이에요"', () => {
    const t = text(render(reminder({ timing: 'unknown' })))
    expect(t).toContain('다른 주제에서 다룬 내용이에요')
    expect(t).not.toContain('전에 배운 내용이에요')
  })

  it('예전 노트가 미분류면 주제 자리에 미분류 표식과 "미분류"', () => {
    const html = render(reminder({}, { topicId: null, topicName: null }))
    expect(text(html)).toContain('미분류')
    expect(html).toContain('Icon/unassigned')
    expect(html).not.toContain('--color-topic-')
    expect(html).not.toContain('--mark-color')
  })

  it('주제 색을 아직 받지 못했으면 기타 색으로 그린다', () => {
    const html = renderToStaticMarkup(
      <ReminderPopoverView
        reminder={reminder()}
        colors={null}
        onOpenNote={() => {}}
        onDismiss={() => {}}
      />,
    )
    expect(html).toContain('var(--color-topic-other)')
  })

  it('버튼 둘은 text-link 버튼이다 (type="button")', () => {
    const html = render(reminder())
    expect(html.match(/<button type="button"/g)).toHaveLength(2)
  })
})
