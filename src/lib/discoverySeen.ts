// "발견"·"찾은 연결"에서 지난번에 본 뒤 새로 생긴 연결을 가른다 (Figma 35 시안 · 새 발견 알림 NA-03).
// 기준은 본 화면에 있던 가장 새 연결의 createdAt이다. 사용자별로 브라우저에 기억하고, 두 화면이 같은 기준을 쓴다.
// 저장소를 못 쓰면 기준이 없는 것으로 본다(새로 찾음 묶음 없이 지금처럼 보인다).
import type { DiscoveryGroup } from './openRecommendations'

/** 가르는 데 쓰는 추천의 필드만 (OpenRecommendation의 일부) */
type Dated = { createdAt: string }
type Between = { evidenceA: { noteId: string }; evidenceB: { noteId: string } }

const storageKey = (userId: string) => `capstone.discovery.seen.${userId}`

/** "새로 찾음" 묶음의 id 앞부분. 아래 구역의 같은 주제 쌍 묶음과 접고 편 상태·key가 겹치지 않게 한다 */
export const FRESH_GROUP_PREFIX = 'new:'

/** 상단 막대의 새 연결 수 안내 ("발견"·"찾은 연결") */
export function discoverFreshNote(count: number): string {
  return `지난번 이후 새 연결 ${count}개`
}

/** "새로 찾음" 구역의 묶음으로 바꾼다 (id에 FRESH_GROUP_PREFIX를 붙인다) */
export function asFreshGroups(groups: readonly DiscoveryGroup[]): DiscoveryGroup[] {
  return groups.map((g) => ({ ...g, id: `${FRESH_GROUP_PREFIX}${g.id}` }))
}

/** 목록에서 가장 새 연결의 createdAt. 비었으면 null */
export function newestCreatedAt(list: readonly Dated[]): string | null {
  let newest: string | null = null
  for (const r of list) if (newest === null || r.createdAt > newest) newest = r.createdAt
  return newest
}

/**
 * seenAt보다 뒤에 생긴 연결(fresh)과 나머지(rest). 순서는 목록 그대로다.
 * seenAt이 없으면(처음 여는 사용자·저장소를 못 씀) 모두 나머지다. 처음부터 전부를 새것으로 보이지 않는다
 */
export function splitBySeen<T extends Dated>(
  list: readonly T[],
  seenAt: string | null,
): { fresh: T[]; rest: T[] } {
  if (seenAt === null) return { fresh: [], rest: [...list] }
  const fresh: T[] = []
  const rest: T[] = []
  for (const r of list) (r.createdAt > seenAt ? fresh : rest).push(r)
  return { fresh, rest }
}

/** 지금 열린 노트가 근거가 아닌 연결. 열린 노트의 연결은 오른쪽 패널에 바로 보이므로 따로 알리지 않는다 */
export function outsideNote<T extends Between>(list: readonly T[], noteId: string | null): T[] {
  if (noteId === null) return [...list]
  return list.filter((r) => r.evidenceA.noteId !== noteId && r.evidenceB.noteId !== noteId)
}

/**
 * 다시 받은 답 대기 목록에서 알릴 새 연결 수와 다음 비교 기준 (새 연결 알림, Figma 35 시안 NA-02).
 * before는 지난번 목록의 가장 새 연결이다. undefined면 처음 받은 목록이라 알리지 않고 기준만 잡는다.
 * 열린 노트(noteId)가 근거인 연결은 세지 않는다(오른쪽 패널에 바로 보인다). 기준은 뒤로 가지 않는다
 */
export function newDiscoveriesSince(
  waiting: readonly (Dated & Between)[],
  before: string | null | undefined,
  noteId: string | null,
): { seenAt: string | null; count: number } {
  const newest = newestCreatedAt(waiting)
  if (before === undefined) return { seenAt: newest, count: 0 }
  const seenAt = before !== null && (newest === null || before > newest) ? before : newest
  const fresh = waiting.filter((r) => before === null || r.createdAt > before)
  return { seenAt, count: outsideNote(fresh, noteId).length }
}

export function readSeen(userId: string): string | null {
  try {
    const value = localStorage.getItem(storageKey(userId))
    return value === null || value === '' ? null : value
  } catch {
    return null
  }
}

/** 기준을 앞으로만 옮긴다. 저장된 값보다 오래된 at은 무시한다 */
export function writeSeen(userId: string, at: string) {
  try {
    const stored = localStorage.getItem(storageKey(userId))
    if (stored !== null && stored >= at) return
    localStorage.setItem(storageKey(userId), at)
  } catch {
    // 저장소를 못 쓰면 이번 화면에서만 새것을 가른다
  }
}
