// 전에 배운 내용 알림 (docs #59, 팀 확인 전 제안): 지금 노트의 키워드를 다른 주제의 예전 노트가 이미 설명했을 때 본문에 알린다.
//
// 계약: docs `api/openapi.yaml`의 `GET /notes/{noteId}/reminders`, `POST /reminders/dismissals`, `POST /reminders/events`,
// 고르는 기준은 `api/rules.md`의 "전에 배운 내용 알림". 기능 플래그 reminder가 이 계정에 꺼져 있으면 조회는 빈 목록,
// 나머지 둘은 404 NOT_FOUND다. 그래서 앱은 `Features.reminderEnabled`가 true일 때만 부른다 (data/queries.ts).
import { request } from './client'
import type { NoteReminders, ReminderEventRequest } from './types'

/**
 * 노트의 알림. 서버가 요청마다 계산하고(캐시하지 않는다) 최대 5개를 보여 줄 순서대로 준다.
 * 없거나 남의 노트는 404 NOT_FOUND다. 플래그가 꺼져 있거나 분석된 적이 없으면 noteVersion이 null인 빈 목록이다.
 */
export function listNoteReminders(noteId: string, signal?: AbortSignal): Promise<NoteReminders> {
  return request('GET', `/notes/${encodeURIComponent(noteId)}/reminders`, { signal })
}

/**
 * "이 키워드는 그만 보기". 사용자 단위라 그 뒤 모든 노트의 조회에서 빠진다. keywordKey는 Reminder.keywordKey 그대로 보낸다.
 * 같은 키워드를 다시 보내도 204다. 되돌리는 API는 없다. 플래그가 꺼져 있으면 404 NOT_FOUND다.
 */
export function dismissReminderKeyword(keywordKey: string): Promise<void> {
  return request('POST', '/reminders/dismissals', { body: { keywordKey } })
}

/**
 * 열람 기록. 알림을 눌러 작은 창을 열었을 때(opened)와 그 창의 "노트 열기"로 예전 노트로 갔을 때(navigated)다.
 * 어떤 응답에도 영향을 주지 않는 기록이라 같은 열람을 다시 보내면 한 건 더 쌓인다.
 * 플래그가 꺼져 있거나 noteId·sourceNoteId 가운데 내 노트가 아닌 것이 있으면 404 NOT_FOUND다.
 */
export function recordReminderEvent(event: ReminderEventRequest): Promise<void> {
  return request('POST', '/reminders/events', { body: event })
}
