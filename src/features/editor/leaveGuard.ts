import type { NoteSaver, SaveStatus } from './noteSaver'

/** 떠나면 사라질 내용이 있으면 그 이유, 없으면 null */
export type LeaveReason = string | null

/**
 * 떠나기 전에 부른다. 서버에 아직 보내지 않은 입력이 있으면 먼저 저장을 기다린 뒤(Promise) 답하고,
 * 기다릴 것이 없으면 바로 답한다.
 */
export type LeaveGuard = () => LeaveReason | Promise<LeaveReason>

const STUCK_REASON: Partial<Record<SaveStatus, string>> = {
  invalid: '제목 문제로 저장이 멈춰 있습니다.',
  error: '저장에 실패했습니다.',
  conflict: '다른 곳에서 먼저 수정되어 저장이 멈춰 있습니다.',
  deleted: '다른 곳에서 삭제된 노트입니다.',
}

/** 저장이 멈춰 있어 지금 떠나면 사라질 내용이 있는지 */
function stuckReason(saver: NoteSaver): LeaveReason {
  if (!saver.hasStuckChanges()) return null
  if (saver.isWaitingForLogin()) return '로그인이 만료되어 저장이 멈춰 있습니다.'
  return STUCK_REASON[saver.getState().status] ?? null
}

/**
 * 노트를 떠나도 되는지 (다른 노트로 이동, 로그아웃).
 * 보낼 수 있는 입력이 남아 있으면 바로 저장하고 결과를 기다린다. 저장이 실패하면 그 이유를 돌려줘 확인 창을 띄우게 한다.
 * 화면이 사라질 때의 flush()는 결과를 볼 수 없어서, 실패하면 입력이 경고 없이 사라진다 (QA Q-01).
 */
export function leaveReason(saver: NoteSaver): LeaveReason | Promise<LeaveReason> {
  if (!saver.hasUnsavedChanges() || !saver.canSave()) return stuckReason(saver)
  return saver.saveNow().then(() => stuckReason(saver))
}
