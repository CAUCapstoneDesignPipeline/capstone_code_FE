import { request } from './client'

// 원격 MCP 연결 동의 (BE CAUCapstoneDesignPipeline/capstone_code_BE#163).
// 계약 반영 전 가정: docs api/openapi.yaml에 아직 없다. BE PR #165의 응답 모양을 따른다 (TODO.md C "MCP 연결 동의").

/** Claude 같은 MCP 클라이언트가 보낸 연결 요청 */
export interface ConsentRequest {
  /** 클라이언트가 등록할 때 보낸 이름 (예: "Claude", "Claude Code") */
  clientName: string
  /** 허용한 뒤 돌아갈 주소의 호스트 (예: claude.ai, localhost) */
  redirectHost: string
  /** 이 컴퓨터에서 실행 중인 프로그램(루프백 주소)으로 돌아가는지 */
  localClient: boolean
  /** 요청한 권한. capstone:read는 항상 있고 capstone:write는 있을 수도 있다 */
  scopes: string[]
  /** 이 요청이 만료되는 시각 (RFC 3339 UTC) */
  expiresAt: string
}

export const MCP_SCOPE_WRITE = 'capstone:write'

/** 연결 요청을 읽는다. 만료·이미 처리된 요청은 404 NOT_FOUND */
export function getConsentRequest(
  requestId: string,
  signal?: AbortSignal,
): Promise<ConsentRequest> {
  return request('GET', `/oauth/requests/${encodeURIComponent(requestId)}`, { signal })
}

/** 허용·거부를 보낸다. 응답의 redirectUrl로 브라우저를 옮긴다. allowWrite가 false면 읽기 권한만 준다 */
export function decideConsent(
  requestId: string,
  decision: { approve: boolean; allowWrite: boolean },
): Promise<{ redirectUrl: string }> {
  return request('POST', `/oauth/requests/${encodeURIComponent(requestId)}/decision`, {
    body: decision,
  })
}
