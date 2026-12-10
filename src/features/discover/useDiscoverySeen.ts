import { useEffect, useState } from 'react'
import type { OpenRecommendation } from '../../api'
import { newestCreatedAt, readSeen, writeSeen } from '../../lib/discoverySeen'

/**
 * "발견"·"찾은 연결"을 여는 동안 쓸 "지난번에 본 때" (Figma 35 시안 NA-03).
 * 화면을 열 때 읽은 값을 이번 방문 내내 그대로 돌려준다. 그래서 열어 둔 동안 "새로 찾음" 묶음이 남고, 그 사이에 온 연결도 그 묶음에 든다.
 * 목록을 받을 때마다 저장된 기준은 보이는 가장 새 연결까지 앞으로 옮긴다. 다음에 다시 열면 이번에 본 것은 새것이 아니다.
 * waiting은 답 대기 연결이다. 받기 전이면 undefined를 준다(기준을 옮기지 않는다)
 */
export function useDiscoverySeen(
  userId: string,
  waiting: readonly OpenRecommendation[] | undefined,
): string | null {
  const [visit, setVisit] = useState(() => ({ userId, seenAt: readSeen(userId) }))
  // 사용자가 바뀌면 그 사용자의 기준으로 새 방문을 시작한다
  if (visit.userId !== userId) setVisit({ userId, seenAt: readSeen(userId) })

  const newest = waiting ? newestCreatedAt(waiting) : null
  useEffect(() => {
    if (newest !== null) writeSeen(userId, newest)
  }, [userId, newest])

  return visit.userId === userId ? visit.seenAt : readSeen(userId)
}
