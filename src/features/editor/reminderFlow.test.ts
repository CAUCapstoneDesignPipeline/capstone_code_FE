import { describe, expect, it } from 'vitest'
import type { NoteReminders, Reminder } from '../../api'
import {
  analysisNewlySucceeded,
  reminderEvent,
  reminderItemsToDraw,
  reminderKeyAction,
  type ReminderKeyFocus,
} from './reminderFlow'

const key = (
  k: string,
  mods: Partial<Record<'shift' | 'alt' | 'ctrl' | 'meta', boolean>> = {},
) => ({
  key: k,
  shiftKey: mods.shift ?? false,
  altKey: mods.alt ?? false,
  ctrlKey: mods.ctrl ?? false,
  metaKey: mods.meta ?? false,
})

const IN_EDITOR: ReminderKeyFocus = { editor: true, inside: false, onFirstButton: false }
const ON_FIRST: ReminderKeyFocus = { editor: false, inside: true, onFirstButton: true }
const ON_SECOND: ReminderKeyFocus = { editor: false, inside: true, onFirstButton: false }
const ELSEWHERE: ReminderKeyFocus = { editor: false, inside: false, onFirstButton: false }

describe('작은 창이 떠 있을 때의 키', () => {
  it('편집기에서 Esc는 창만 닫는다 (포커스는 편집기에 그대로)', () => {
    expect(reminderKeyAction(key('Escape'), IN_EDITOR)).toBe('close')
  })

  it('창 안에서 Esc는 창을 닫고 편집기로 돌아간다', () => {
    expect(reminderKeyAction(key('Escape'), ON_FIRST)).toBe('closeToEditor')
    expect(reminderKeyAction(key('Escape'), ON_SECOND)).toBe('closeToEditor')
  })

  it('편집기에서 Tab은 창의 첫 버튼으로 간다', () => {
    expect(reminderKeyAction(key('Tab'), IN_EDITOR)).toBe('enterPopover')
  })

  it('첫 버튼에서 Shift+Tab은 편집기로 돌아간다', () => {
    expect(reminderKeyAction(key('Tab', { shift: true }), ON_FIRST)).toBe('backToEditor')
  })

  it('창 안의 Tab과 둘째 버튼의 Shift+Tab은 브라우저에 맡긴다 (버튼 사이를 오간다)', () => {
    expect(reminderKeyAction(key('Tab'), ON_FIRST)).toBeNull()
    expect(reminderKeyAction(key('Tab', { shift: true }), ON_SECOND)).toBeNull()
  })

  it('편집기에서 Shift+Tab, 다른 곳의 Tab은 건드리지 않는다', () => {
    expect(reminderKeyAction(key('Tab', { shift: true }), IN_EDITOR)).toBeNull()
    expect(reminderKeyAction(key('Tab'), ELSEWHERE)).toBeNull()
  })

  it.each(['alt', 'ctrl', 'meta'] as const)('%s와 함께 누른 Tab은 건드리지 않는다', (mod) => {
    expect(reminderKeyAction(key('Tab', { [mod]: true }), IN_EDITOR)).toBeNull()
    expect(reminderKeyAction(key('Tab', { [mod]: true, shift: true }), ON_FIRST)).toBeNull()
  })

  it('다른 키는 아무것도 하지 않는다 (본문 입력으로 닫는 것은 NoteEditor가 한다)', () => {
    expect(reminderKeyAction(key('a'), IN_EDITOR)).toBeNull()
    expect(reminderKeyAction(key('Enter'), ON_FIRST)).toBeNull()
  })
})

/** 지어낸 알림 */
function reminder(keywordKey: string): Reminder {
  return {
    keyword: keywordKey,
    keywordKey,
    startOffset: 0,
    endOffset: keywordKey.length,
    surface: keywordKey,
    timing: 'earlier',
    source: {
      noteId: `src-${keywordKey}`,
      noteTitle: '예전 노트',
      topicId: null,
      topicName: null,
      noteVersion: 1,
      startOffset: 0,
      endOffset: 5,
      quote: '예전 문장.',
    },
  }
}

describe('그릴 알림', () => {
  const data: NoteReminders = {
    noteId: 'n1',
    noteVersion: 2,
    items: [reminder('스택'), reminder('큐')],
  }

  it('받지 못했으면(꺼짐 포함) 그리지 않는다', () => {
    expect(reminderItemsToDraw(undefined, new Set())).toEqual([])
  })

  it('그만 보기를 누른 키워드는 빼고, 실패해 되돌리면 다시 그린다', () => {
    const dismissed = new Set(['스택'])
    expect(reminderItemsToDraw(data, dismissed).map((r) => r.keywordKey)).toEqual(['큐'])
    dismissed.delete('스택')
    expect(reminderItemsToDraw(data, dismissed).map((r) => r.keywordKey)).toEqual(['스택', '큐'])
  })
})

describe('열람 기록 본문', () => {
  it.each(['opened', 'navigated'] as const)(
    '%s는 지금 노트와 예전 노트, 키워드를 보낸다',
    (type) => {
      expect(reminderEvent('n1', reminder('스택'), type)).toEqual({
        noteId: 'n1',
        sourceNoteId: 'src-스택',
        keywordKey: '스택',
        type,
      })
    },
  )
})

describe('분석이 새로 성공했는지 (알림을 다시 조회)', () => {
  it('노트를 열 때 이미 있던 성공은 새 성공이 아니다', () => {
    expect(analysisNewlySucceeded(undefined, 'job-1')).toBe(false)
  })

  it('다른 작업이 성공하면 새 성공이다', () => {
    expect(analysisNewlySucceeded(null, 'job-1')).toBe(true)
    expect(analysisNewlySucceeded('job-1', 'job-2')).toBe(true)
  })

  it('같은 작업이거나 아직 성공하지 않았으면 다시 조회하지 않는다', () => {
    expect(analysisNewlySucceeded('job-1', 'job-1')).toBe(false)
    expect(analysisNewlySucceeded('job-1', null)).toBe(false)
  })
})
