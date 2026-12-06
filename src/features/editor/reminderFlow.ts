// 전에 배운 내용 표시와 작은 창(ReminderPopover)의 판정 (docs #59, 팀 확인 전 제안).
// NoteEditor·ReminderPopover가 DOM 이벤트와 쿼리 상태를 받아 여기서 무엇을 할지 정한다. DOM 없이 테스트하려고 따로 둔다.
import type { NoteReminders, Reminder, ReminderEventRequest } from '../../api'

/** 작은 창이 떠 있는 동안 누른 키 */
export interface ReminderKey {
  key: string
  shiftKey: boolean
  altKey: boolean
  ctrlKey: boolean
  metaKey: boolean
}

/** 키를 누른 때의 포커스 */
export interface ReminderKeyFocus {
  /** 본문 편집기에 포커스가 있다 */
  editor: boolean
  /** 작은 창 안에 포커스가 있다 */
  inside: boolean
  /** 그 포커스가 창의 첫 버튼이다 */
  onFirstButton: boolean
}

/**
 * 작은 창이 떠 있을 때 키 하나에 할 일.
 * - close: 창을 닫는다 (편집기에서 Esc)
 * - closeToEditor: 창을 닫고 편집기로 포커스를 돌린다 (창 안에서 Esc)
 * - enterPopover: 창의 첫 버튼으로 간다 (편집기에서 Tab)
 * - backToEditor: 편집기로 돌아간다 (첫 버튼에서 Shift+Tab)
 * - null: 아무것도 하지 않는다 (브라우저 기본 동작. Alt·Ctrl·⌘와 함께 누른 Tab 포함)
 */
export function reminderKeyAction(
  e: ReminderKey,
  focus: ReminderKeyFocus,
): 'close' | 'closeToEditor' | 'enterPopover' | 'backToEditor' | null {
  if (e.key === 'Escape') return focus.inside ? 'closeToEditor' : 'close'
  if (e.key !== 'Tab' || e.altKey || e.ctrlKey || e.metaKey) return null
  if (!e.shiftKey && focus.editor) return 'enterPopover'
  if (e.shiftKey && focus.inside && focus.onFirstButton) return 'backToEditor'
  return null
}

/** 그릴 알림: 받은 목록에서 이 화면에서 그만 보기를 누른 키워드를 뺀다. 그만 보기가 실패해 키워드를 되돌리면 다시 들어온다 */
export function reminderItemsToDraw(
  data: NoteReminders | undefined,
  dismissed: ReadonlySet<string>,
): Reminder[] {
  return data?.items.filter((r) => !dismissed.has(r.keywordKey)) ?? []
}

/** 열람 기록 본문. 작은 창을 열었을 때 opened, 창의 "노트 열기"로 예전 노트로 갔을 때 navigated */
export function reminderEvent(
  noteId: string,
  reminder: Reminder,
  type: ReminderEventRequest['type'],
): ReminderEventRequest {
  return { noteId, sourceNoteId: reminder.source.noteId, keywordKey: reminder.keywordKey, type }
}

/**
 * 가장 최근 분석 작업이 새로 성공했는지 (그러면 알림을 다시 조회한다).
 * previous는 지난번에 본 성공한 작업 id(처음이면 undefined, 성공한 작업이 없었으면 null), next는 지금 것이다.
 * 노트를 처음 열 때 이미 성공해 있던 작업은 새 성공이 아니다 (그때는 쿼리가 받는다)
 */
export function analysisNewlySucceeded(
  previous: string | null | undefined,
  next: string | null,
): boolean {
  return previous !== undefined && next !== null && next !== previous
}
