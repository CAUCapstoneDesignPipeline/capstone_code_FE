// 폴더 연결과 동기화 (docs #63, 팀 확인 전 제안).
//
// 계약: docs `api/openapi.yaml`의 `/note-links` 경로들, 규칙은 `api/rules.md`의 "폴더 연결과 동기화".
// 브라우저가 폴더를 읽어 파일 목록(경로·수정 시각·내용 해시)과 바뀐 파일의 본문을 보낸다. 서버는 폴더를 직접 읽지 않는다.
// 만드는 요청(연결 만들기, 동기화 세 요청)은 기능 플래그 folder_link가 꺼진 계정에 404 NOT_FOUND다.
// 목록과 끊기는 플래그를 보지 않는다. 흐름: 연결 만들기(처음 한 번) → 동기화 시작 → 파일 보내기(여러 번) → 끝내기 → 일괄 분석 접수.
import { request } from './client'
import type {
  NoteLink,
  NoteLinkCreate,
  NoteLinkList,
  NoteLinkNotes,
  NoteLinkSync,
  NoteLinkSyncFile,
  NoteLinkSyncFileResults,
} from './types'

const linkPath = (linkId: string) => `/note-links/${encodeURIComponent(linkId)}`
const syncPath = (linkId: string, syncId: string) =>
  `${linkPath(linkId)}/syncs/${encodeURIComponent(syncId)}`

/** 만든 순서의 연결 목록. 연결이 없으면 빈 목록이다 */
export async function listNoteLinks(signal?: AbortSignal): Promise<NoteLink[]> {
  const res = await request<NoteLinkList>('GET', '/note-links', { signal })
  return res.links
}

/** 연결을 만든다 (201). 계정당 10개까지이고 넘으면 409 NOTE_LINK_LIMIT_EXCEEDED다 */
export function createNoteLink(input: NoteLinkCreate): Promise<NoteLink> {
  return request('POST', '/note-links', { body: input })
}

/**
 * 연결을 끊는다 (204). notes로 그 연결에서 온 노트를 남길지(keep, 읽기 전용으로 남고 연결만 끊긴 표시) 지울지(delete) 고른다.
 * notes가 없거나 허용 밖이면 400이다
 */
export function deleteNoteLink(linkId: string, notes: NoteLinkNotes): Promise<void> {
  return request('DELETE', linkPath(linkId), { query: { notes } })
}

/** 동기화를 시작한다 (201). 진행 중이던 동기화는 새것으로 바뀌고 앞의 syncId로 온 요청은 409 NOTE_LINK_SYNC_CONFLICT다 */
export function startNoteLinkSync(linkId: string): Promise<NoteLinkSync> {
  return request('POST', `${linkPath(linkId)}/syncs`)
}

/**
 * 파일 묶음을 보낸다. 처음에는 body 없이 경로·수정 시각·해시만 보내고, 서버가 needs_body로 답한 파일만 body를 넣어 다시 보낸다.
 * 결과는 요청의 files와 같은 순서·개수다. 형식 오류는 400(요청 전체 미반영), 한도를 넘으면 413 UPLOAD_LIMIT_EXCEEDED다
 */
export function sendNoteLinkSyncFiles(
  linkId: string,
  syncId: string,
  files: NoteLinkSyncFile[],
  signal?: AbortSignal,
): Promise<NoteLinkSyncFileResults> {
  return request('POST', `${syncPath(linkId, syncId)}/files`, { body: { files }, signal })
}

/** 동기화를 끝낸다. 이번에 한 번도 오지 않은 경로의 노트에 사라짐 표시가 붙는다. 갱신된 연결을 준다 */
export function finishNoteLinkSync(linkId: string, syncId: string): Promise<NoteLink> {
  return request('POST', `${syncPath(linkId, syncId)}/finish`)
}
