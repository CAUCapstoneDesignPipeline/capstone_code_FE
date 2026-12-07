/**
 * 주제 쌍 묶음의 접고 펴기 ("발견"·"찾은 연결", 주제색·라벨 설계서 8장).
 * 처음에는 모두 펼친다. "간단히 보기"(compact)면 모두 접은 상태가 기본이다. toggled는 그 기본과 다르게 둔 묶음 id다
 * (펼친 상태에서는 사용자가 접은 묶음, 간단히 보기에서는 사용자가 편 묶음).
 * 사용자별로 브라우저에 기억하고, 저장소를 못 쓰면 이번 화면에서만 유지한다. "N개 더 보기"는 기억하지 않는다.
 */
export interface FoldState {
  compact: boolean
  toggled: readonly string[]
}

export const INITIAL_FOLD: FoldState = { compact: false, toggled: [] }

/** 어느 화면의 묶음인지. 화면마다 따로 기억한다 */
export type FoldScope = 'discover' | 'connections'

const storageKey = (userId: string, scope: FoldScope) => `capstone.${scope}.fold.${userId}`

export function isGroupOpen(state: FoldState, groupId: string): boolean {
  return state.compact === state.toggled.includes(groupId)
}

export function toggleGroup(state: FoldState, groupId: string): FoldState {
  const toggled = state.toggled.includes(groupId)
    ? state.toggled.filter((id) => id !== groupId)
    : [...state.toggled, groupId]
  return { ...state, toggled }
}

/** "간단히 보기"(true)·"모두 펼치기"(false): 하나씩 바꾼 것은 지운다 */
export function setCompact(compact: boolean): FoldState {
  return { compact, toggled: [] }
}

/** 지금 없는 묶음 id는 버린다 (답해서 사라진 묶음이 저장소에 쌓이지 않게) */
export function pruneFold(state: FoldState, groupIds: readonly string[]): FoldState {
  const live = new Set(groupIds)
  const toggled = state.toggled.filter((id) => live.has(id))
  return toggled.length === state.toggled.length ? state : { ...state, toggled }
}

export function readFold(userId: string, scope: FoldScope = 'discover'): FoldState {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(storageKey(userId, scope)) ?? 'null')
    if (value && typeof value === 'object') {
      const { compact, toggled } = value as Partial<FoldState>
      return {
        compact: compact === true,
        toggled: Array.isArray(toggled) ? toggled.filter((id) => typeof id === 'string') : [],
      }
    }
  } catch {
    // 저장소를 못 쓰면 처음 상태
  }
  return INITIAL_FOLD
}

export function writeFold(userId: string, state: FoldState, scope: FoldScope = 'discover') {
  try {
    localStorage.setItem(storageKey(userId, scope), JSON.stringify(state))
  } catch {
    // 저장하지 못해도 이번 화면에서는 유지한다
  }
}
