// 폴더 연결 화면의 문구와 오류 문구 (docs #63, 팀 확인 전 제안)
import { isApiError, validationFields, type NoteLink } from '../../api'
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
  // 앱이 요청마다 파일 수·크기·새 주제 수를 나눠 보내므로, 남는 413은 연결의 노트 수, 계정의 주제 수, 계정의 연결된 노트 수 한도다.
  // 어느 한도인지는 details가 없어 서버 문구로 보인다. 그때까지 들어온 노트는 남고, 끝내지 않았으니 사라짐 표시는 붙지 않는다
  if (isApiError(e, 'UPLOAD_LIMIT_EXCEEDED'))
    return `노트나 주제 수가 한도에 닿아 동기화를 멈췄습니다. ${e.message} 그때까지 들어온 노트는 남아 있습니다. 폴더를 나눠 연결하거나 쓰지 않는 주제와 연결을 정리한 뒤 다시 연결해 주세요.`
  // 앱이 깊은 파일을 미리 거르므로 보통은 오지 않는다 (동기화 중에 서버 한도가 바뀐 경우)
  if (
    isApiError(e, 'VALIDATION_FAILED') &&
    validationFields(e).some((f) => f.reason === 'too_deep')
  )
    return '폴더가 너무 깊은 파일이 있어 동기화를 멈췄습니다. 그때까지 들어온 노트는 남아 있습니다. 다시 연결해 주세요.'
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

/** 끝난 뒤 일괄 분석 접수의 결과 */
export type AnalysisOutcome =
  | { kind: 'none' }
  /** requested는 맡기려 한 노트 수. 계정의 대기 상한에 닿으면 count가 더 작다 */
  | { kind: 'accepted'; count: number; requested: number }
  | { kind: 'unavailable' }
  | { kind: 'failed'; message: string }

/**
 * 나머지를 다시 맡긴 결과를 앞의 결과에 더한다. 같은 노트를 다시 보내므로 앞에서 맡긴 노트는 서버가 넘기고(accepted에 세지 않는다)
 * 이번에 새로 맡긴 수만 온다
 */
export function retriedAnalysis(before: AnalysisOutcome, again: AnalysisOutcome): AnalysisOutcome {
  if (before.kind !== 'accepted' || again.kind !== 'accepted') return again
  return {
    kind: 'accepted',
    count: Math.min(before.requested, before.count + again.count),
    requested: before.requested,
  }
}
