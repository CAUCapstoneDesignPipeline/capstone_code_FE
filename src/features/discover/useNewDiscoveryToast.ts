import { useEffect, useRef } from 'react'
import { useToast } from '../../components/toastContext'
import { useOpenRecommendations, useRecommendationAnswers } from '../../data/queries'
import { newDiscoveriesSince } from '../../lib/discoverySeen'
import { waitingRecommendations } from '../../lib/openRecommendations'

/** 새 연결 알림의 글과 단추 (Figma 35 시안 NA-02) */
export function newDiscoveryToastText(count: number): string {
  return `다른 노트와 이어지는 새 연결 ${count}개를 찾았습니다.`
}
export const NEW_DISCOVERY_TOAST_ACTION = '보기'

/**
 * 답 대기 연결 목록을 다시 받았을 때 새 연결이 늘었으면 아래 가운데 알림으로 알린다 (Figma 35 시안 NA-02).
 * 목록은 분석이 끝날 때와 60초마다 다시 받는다(useOpenRecommendations). 처음 받은 목록은 알리지 않는다.
 * - quiet: "발견"·"찾은 연결"을 보는 중이면 알리지 않는다(그 화면에 바로 보인다)
 * - noteId: 열린 노트가 근거인 연결은 오른쪽 패널에 바로 보이므로 세지 않는다. 그것뿐이면 알리지 않는다
 * - onOpen: "보기"를 누르면 연다
 * 비교 기준(이번 접속에서 본 가장 새 연결)은 화면 사이를 옮겨도 이어지고, 사용자가 바뀌면 처음부터 다시 잡는다
 */
export function useNewDiscoveryToast({
  userId,
  enabled,
  quiet,
  noteId,
  onOpen,
}: {
  userId: string
  enabled: boolean
  quiet: boolean
  noteId: string | null
  onOpen: () => void
}) {
  const open = useOpenRecommendations(enabled)
  const { answers } = useRecommendationAnswers()
  const toast = useToast()
  const latest = useRef({ quiet, noteId, onOpen })
  useEffect(() => {
    latest.current = { quiet, noteId, onOpen }
  })
  const seen = useRef<{ userId: string; at: string | null } | null>(null)

  useEffect(() => {
    if (!open.data) return
    const waiting = waitingRecommendations(open.data.recommendations, answers)
    const before = seen.current?.userId === userId ? seen.current.at : undefined
    const { quiet, noteId } = latest.current
    const { seenAt, count } = newDiscoveriesSince(waiting, before, noteId)
    seen.current = { userId, at: seenAt }
    if (quiet || count === 0) return
    toast('info', newDiscoveryToastText(count), {
      label: NEW_DISCOVERY_TOAST_ACTION,
      onClick: () => latest.current.onOpen(),
    })
  }, [open.data, answers, userId, toast])
}
