// 내보내기와 탈퇴 (docs #63, 팀 확인 전 제안). 둘 다 기능 플래그가 없고 늘 열려 있다.
//
// 계약: docs `api/openapi.yaml`의 `GET /account/export`, `POST /account/delete`, 규칙은 `api/rules.md`의 "내보내기", "삭제와 탈퇴".
import { request, type BlobResponse } from './client'

/** 확인 창에 사용자가 직접 입력해야 하는 문구 (서버는 앞뒤 공백을 지우고 NFC로 맞춘 뒤 이 글자와 견준다) */
export const ACCOUNT_DELETE_CONFIRM = '계정 삭제'

/**
 * 내 노트를 주제 폴더 구조의 Markdown zip으로 받는다. 직접 쓴 노트만 들어 있고, includeLinked가 true면 연결된 노트도 들어 있다.
 * 노트가 없으면 빈 zip이다. 파일 이름은 응답의 Content-Disposition에서 읽는다(없으면 filename이 비어 있다)
 */
export function exportAccountNotes(
  includeLinked = false,
  signal?: AbortSignal,
): Promise<BlobResponse> {
  return request('GET', '/account/export', {
    query: { includeLinked: includeLinked ? 'true' : 'false' },
    blob: true,
    timeoutMs: 120_000,
    signal,
  })
}

/**
 * 계정과 모든 자료를 지운다 (204, 되돌릴 수 없다). confirm은 사용자가 확인 창에 직접 입력한 값 그대로 보내고
 * "계정 삭제"가 아니면 400이다. 성공하면 서버가 refresh 쿠키를 만료시키고, 앱은 메모리의 토큰을 지우고 로그인 화면으로 간다
 */
export function deleteAccount(confirm: string): Promise<void> {
  return request('POST', '/account/delete', { body: { confirm } })
}
