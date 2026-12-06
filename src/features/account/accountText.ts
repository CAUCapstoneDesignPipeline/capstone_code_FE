// 내보내기·탈퇴·연결 끊기 화면의 문구와 오류 문구 (docs #63, 팀 확인 전 제안)
import { ACCOUNT_DELETE_CONFIRM, isApiError, type NoteLink, type NoteLinkNotes } from '../../api'

export const EXPORT_FALLBACK_NAME = 'capstone-notes.zip'

/** 계정 메뉴 항목 */
export const MENU_EXPORT = '노트 내보내기'
export const MENU_LINKS = '연결한 폴더'
export const MENU_DELETE_ACCOUNT = '탈퇴'
/** 로그인 튜토리얼(login_tutorial)이 켜진 계정에만 있다 (FE #168) */
export const MENU_TUTORIAL = '튜토리얼 다시 보기'

/** 내보내기 창 */
export const EXPORT_TITLE = '노트를 내보낼까요?'
export const EXPORT_DESCRIPTION =
  '직접 쓴 노트를 주제 폴더 구조의 Markdown 파일로 묶어 zip으로 내려받습니다.'
export const EXPORT_LINKED_LABEL = '연결한 폴더에서 읽어 온 노트도 넣기'
export const EXPORT_LINKED_HINT =
  '읽어 온 노트의 원본은 연결한 폴더에 있어 기본으로는 넣지 않습니다.'
export const EXPORT_PENDING = '노트를 묶는 중입니다. 노트가 많으면 시간이 걸립니다.'

export function exportDoneText(filename: string): string {
  return `노트를 내려받았습니다. (${filename})`
}

export function exportErrorMessage(e: unknown): string {
  if (isApiError(e, 'UNAUTHENTICATED')) return '로그인이 만료되었습니다. 다시 로그인해 주세요.'
  // 받는 도중에 끊겼다: 서버가 zip을 쓰다 실패하면 오류 본문 없이 연결을 끊는다. 상태가 있으면 응답은 받기 시작했었다
  if (isApiError(e, 'NETWORK_ERROR') && e.status > 0)
    return '내려받는 도중 연결이 끊겨 파일을 저장하지 않았습니다. 다시 내려받아 주세요.'
  if (isApiError(e, 'NETWORK_ERROR'))
    return '서버에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.'
  return `노트를 내보내지 못했습니다. ${e instanceof Error ? e.message : ''}`.trim()
}

/** 탈퇴 확인 창 (functional-spec 앱이 정하는 문구) */
export const DELETE_ACCOUNT_TITLE = '계정과 모든 노트를 삭제할까요?'
export const DELETE_ACCOUNT_DESCRIPTION = `되돌릴 수 없습니다. 계속하려면 "${ACCOUNT_DELETE_CONFIRM}"를 입력하세요.`
export const DELETE_ACCOUNT_DETAIL =
  '노트, 주제, 분석 결과와 추천 기록이 모두 지워지고, 다른 기기와 MCP 연결의 로그인도 함께 끊깁니다. 지우기 전에 노트를 내보내 두세요.'
export const DELETE_ACCOUNT_INPUT_LABEL = '확인 문구'
export const DELETE_ACCOUNT_BUTTON = '탈퇴'

/** 확인 문구가 맞는지. 서버와 같이 앞뒤 공백을 지우고 NFC로 맞춘 뒤 견준다 */
export function isDeleteConfirmation(typed: string): boolean {
  return typed.trim().normalize('NFC') === ACCOUNT_DELETE_CONFIRM
}

export function deleteAccountErrorMessage(e: unknown): string {
  if (isApiError(e, 'VALIDATION_FAILED')) return '확인 문구가 맞지 않습니다. 다시 입력해 주세요.'
  if (isApiError(e, 'UNAUTHENTICATED')) return '로그인이 만료되었습니다. 다시 로그인해 주세요.'
  return `탈퇴하지 못했습니다. 계정은 그대로입니다. ${e instanceof Error ? e.message : ''}`.trim()
}

/** 연결 끊기 확인 창 */
export function disconnectTitle(link: NoteLink): string {
  return `'${link.name}' 연결을 끊을까요?`
}

export function disconnectDescription(link: NoteLink): string {
  return `폴더의 파일은 그대로입니다. 이 연결에서 온 노트 ${link.noteCount}개와 분석 결과를 어떻게 할지 고르세요.`
}

export const DISCONNECT_CHOICES: {
  value: NoteLinkNotes
  label: string
  detail: (link: NoteLink) => string
}[] = [
  {
    value: 'keep',
    label: '노트와 분석 결과 남기기',
    detail: () => '노트는 읽기 전용으로 남고, 연결만 끊긴 노트로 표시됩니다.',
  },
  {
    value: 'delete',
    label: '노트와 분석 결과 지우기',
    detail: (link) =>
      `노트 ${link.noteCount}개와 분석 결과를 지웁니다. 되돌릴 수 없고, 같은 폴더를 다시 연결하면 새 노트로 들어옵니다.`,
  },
]

export function disconnectButton(notes: NoteLinkNotes): string {
  return notes === 'delete' ? '연결 끊고 지우기' : '연결 끊기'
}

export function disconnectDoneText(link: NoteLink, notes: NoteLinkNotes): string {
  return notes === 'delete'
    ? `'${link.name}' 연결을 끊고 노트 ${link.noteCount}개와 분석 결과를 지웠습니다.`
    : `'${link.name}' 연결을 끊었습니다. 노트 ${link.noteCount}개는 읽기 전용으로 남겼습니다.`
}

export function disconnectErrorMessage(e: unknown): string {
  if (isApiError(e, 'NOT_FOUND'))
    return '이미 끊어졌거나 없는 연결입니다. 목록을 새로 불러왔습니다.'
  return `연결을 끊지 못했습니다. ${e instanceof Error ? e.message : ''}`.trim()
}
