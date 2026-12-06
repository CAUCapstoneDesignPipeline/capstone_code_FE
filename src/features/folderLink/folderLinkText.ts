// 폴더 연결 화면의 문구와 오류 문구 (docs #63, 팀 확인 전 제안)
import { isApiError, type NoteLink } from '../../api'
import { relativeDay } from '../../lib/relativeDate'

/** 연결은 계정당 10개까지다 (409 NOTE_LINK_LIMIT_EXCEEDED) */
export const NOTE_LINK_LIMIT = 10
export const LINK_NAME_MAX = 100

/** 연결하기 전에 먼저 보이는 안내 (docs #63: 회사·모델 이름은 적지 않는다) */
export const FOLDER_LINK_NOTICE = [
  '연결한 폴더의 노트는 이 서비스의 서버에 저장됩니다.',
  '분석할 때 노트의 문장이 외부 AI 모델 제공 회사로 전송됩니다.',
  '연결한 노트는 여기서 고칠 수 없습니다. 원래 쓰던 앱에서 고친 뒤 다시 연결하면 반영됩니다.',
]

/** 동기화 중 오류를 화면 문구로 (error.code로 가른다) */
export function syncErrorMessage(e: unknown): string {
  if (isApiError(e, 'NOTE_LINK_SYNC_CONFLICT'))
    return '다른 곳에서 이 연결을 다시 동기화하기 시작해 멈췄습니다. 잠시 뒤 다시 연결해 주세요.'
  if (isApiError(e, 'UPLOAD_LIMIT_EXCEEDED'))
    return '연결 하나에 둘 수 있는 노트 수를 넘었습니다. 폴더를 나눠 연결해 주세요.'
  if (isApiError(e, 'NOTE_LINK_LIMIT_EXCEEDED'))
    return `폴더는 ${NOTE_LINK_LIMIT}개까지 연결할 수 있습니다.`
  if (isApiError(e, 'NOT_FOUND')) return '폴더 연결을 지금 쓸 수 없습니다.'
  return `폴더를 연결하지 못했습니다. ${e instanceof Error ? e.message : ''}`.trim()
}

/** 연결 목록 줄의 설명: 노트 수, 사라진 노트 수, 마지막 동기화 */
export function linkMeta(link: NoteLink): string {
  const parts = [`노트 ${link.noteCount}개`]
  if (link.missingCount > 0) parts.push(`사라짐 ${link.missingCount}개`)
  parts.push(
    link.lastSyncedAt ? `${relativeDay(link.lastSyncedAt)} 동기화` : '동기화를 끝내지 못함',
  )
  return parts.join(' · ')
}
