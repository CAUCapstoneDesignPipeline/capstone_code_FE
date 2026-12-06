// 사이드바 검색 결과에서 노트 안 찾기로 잇는 요청 (FE #171, OCR 제안서 5.7절 "사이드바 검색과 잇기").
// "근거로 이동"(EvidenceRequest)처럼 App이 요청을 들고 있다가 해당 노트가 열려 본문이 로드된 뒤 노트 화면이 한 번 쓴다.
// 쓴 요청은 App이 버리므로 다시 그려져도, 그 노트를 나중에 다시 열어도 반복되지 않는다.
import { normalizeName } from '../../lib/names'

/** 사이드바 검색 결과를 눌러 연 노트와 그때의 검색어. seq는 같은 결과를 다시 눌렀을 때 구분한다 */
export interface FindRequest {
  noteId: string
  /** 사이드바 검색과 같은 검색어 (앞뒤 공백을 지운 NFC) */
  query: string
  seq: number
}

/** 요청을 만든다. 검색어가 비면 null (노트만 연다) */
export function makeFindRequest(noteId: string, query: string, seq: number): FindRequest | null {
  const q = normalizeName(query)
  return q === '' ? null : { noteId, query: q, seq }
}

/** 지금 열린 노트가 받을 요청. 다른 노트의 요청은 넘기지 않는다 */
export function requestForNote(
  request: FindRequest | null,
  noteId: string | null,
): FindRequest | null {
  return request !== null && request.noteId === noteId ? request : null
}

/** 화면을 옮길 때 남길 요청. 요청한 노트를 여는 이동만 남기고 나머지(다른 노트·그래프·주제 등)는 버린다 */
export function requestAfterShow(
  request: FindRequest | null,
  target: { kind: string; noteId?: string },
): FindRequest | null {
  return request !== null && target.kind === 'note' && target.noteId === request.noteId
    ? request
    : null
}

/** 노트 화면이 요청을 썼다고 알렸을 때 남길 요청. 같은 요청이면 버린다 (한 번만 쓴다) */
export function requestAfterUsed(request: FindRequest | null, seq: number): FindRequest | null {
  return request !== null && request.seq === seq ? null : request
}
