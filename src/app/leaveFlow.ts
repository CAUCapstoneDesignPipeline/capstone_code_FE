import type { LeaveGuard, LeaveReason } from '../features/editor/leaveGuard'

/**
 * 열린 노트의 떠나기 확인을 거친다 (노트 이동, 뒤로 가기, 로그아웃).
 * 답을 바로 알 수 있으면 decide를 바로 부르고 false를 돌려준다.
 * 남은 입력의 저장을 기다려야 하면 true를 돌려주고, 저장이 끝난 뒤 그사이 더 새 확인이 시작되지 않았을 때만(isLatest) decide를 부른다.
 */
export function checkLeave(
  guard: LeaveGuard | null,
  isLatest: () => boolean,
  decide: (reason: LeaveReason) => void,
): boolean {
  const result = guard?.() ?? null
  if (!(result instanceof Promise)) {
    decide(result)
    return false
  }
  void result.then((reason) => {
    if (isLatest()) decide(reason)
  })
  return true
}

/**
 * 로그아웃 (QA Q-03). 로그아웃은 토큰부터 지우므로 화면이 사라질 때의 저장은 토큰 없이 나가 실패한다.
 * 그래서 떠나기 확인을 먼저 거쳐 남은 입력을 저장하고, 저장하지 못했으면 ask로 묻는다 (로그아웃하지 않는다).
 * 묻거나 로그아웃을 마치면, 또는 그사이 더 새 확인이 시작되면 끝난다.
 */
export async function logoutAfterLeave(
  guard: LeaveGuard | null,
  isLatest: () => boolean,
  logout: () => Promise<void>,
  ask: (reason: string) => void,
): Promise<void> {
  const reason = await (guard?.() ?? null)
  if (!isLatest()) return
  if (reason) ask(reason)
  else await logout()
}
