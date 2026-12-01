// 전체 그래프 v2: 움직임을 줄여 달라는 설정(prefers-reduced-motion)을 읽는다 (설계서 4.6 "반응형과 성능").
import { useSyncExternalStore } from 'react'

const query =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null
const listeners = new Set<() => void>()
let override: boolean | null = null

query?.addEventListener('change', () => {
  for (const l of listeners) l()
})

function subscribe(l: () => void) {
  listeners.add(l)
  return () => listeners.delete(l)
}

function read(): boolean {
  return override ?? query?.matches ?? false
}

/** 움직임을 줄여야 하면 true. 설정이 바뀌면 바로 따른다 */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, read, () => false)
}

/** 개발용 데모와 테스트에서 OS 설정 대신 값을 정한다. null이면 OS 설정을 따른다 */
export function overrideReducedMotion(value: boolean | null) {
  override = value
  for (const l of listeners) l()
}
