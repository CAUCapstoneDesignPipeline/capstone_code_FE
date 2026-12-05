import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  INITIAL_FOLD,
  isGroupOpen,
  pruneFold,
  readFold,
  setCompact,
  toggleGroup,
  writeFold,
} from './discoverFold'

afterEach(() => vi.unstubAllGlobals())

/** 메모리 저장소 */
function memoryStorage() {
  const data = new Map<string, string>()
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  }
}

describe('"발견" 묶음 접고 펴기', () => {
  it('처음에는 모두 펼치고, 누른 묶음만 접는다', () => {
    const s = toggleGroup(INITIAL_FOLD, 'a')
    expect([isGroupOpen(INITIAL_FOLD, 'a'), isGroupOpen(s, 'a'), isGroupOpen(s, 'b')]).toEqual([
      true,
      false,
      true,
    ])
    expect(isGroupOpen(toggleGroup(s, 'a'), 'a')).toBe(true)
  })

  it('간단히 보기는 모두 접고 그 안에서 누른 묶음만 편다. 모두 펼치기는 하나씩 바꾼 것을 지운다', () => {
    const compact = toggleGroup(setCompact(true), 'b')
    expect([isGroupOpen(compact, 'a'), isGroupOpen(compact, 'b')]).toEqual([false, true])
    expect(setCompact(false)).toEqual(INITIAL_FOLD)
  })

  it('사용자별로 기억하고, 없는 묶음은 버리며, 깨진 값은 처음 상태로 읽는다', () => {
    vi.stubGlobal('localStorage', memoryStorage())
    writeFold('u1', { compact: true, toggled: ['a'] })
    expect(readFold('u1')).toEqual({ compact: true, toggled: ['a'] })
    expect(readFold('u2')).toEqual(INITIAL_FOLD)
    localStorage.setItem('capstone.discover.fold.u3', '{')
    expect(readFold('u3')).toEqual(INITIAL_FOLD)
    const s = { compact: false, toggled: ['a', 'gone'] }
    expect(pruneFold(s, ['a', 'b'])).toEqual({ compact: false, toggled: ['a'] })
    expect(pruneFold(INITIAL_FOLD, ['a'])).toBe(INITIAL_FOLD)
  })

  it('저장소를 못 쓰면 던지지 않고 처음 상태로 읽는다', () => {
    const throwing = () => {
      throw new Error('blocked')
    }
    vi.stubGlobal('localStorage', { getItem: throwing, setItem: throwing })
    expect(() => writeFold('u1', setCompact(true))).not.toThrow()
    expect(readFold('u1')).toEqual(INITIAL_FOLD)
  })
})
