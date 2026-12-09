import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  asFreshGroups,
  newDiscoveriesSince,
  newestCreatedAt,
  outsideNote,
  readSeen,
  splitBySeen,
  writeSeen,
} from './discoverySeen'
import type { DiscoveryGroup } from './openRecommendations'

const ev = (noteId: string) => ({ noteId })
const rec = (id: string, createdAt: string, a = 'a', b = 'b') => ({
  id,
  createdAt,
  evidenceA: ev(a),
  evidenceB: ev(b),
})

afterEach(() => vi.unstubAllGlobals())

function stubStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial))
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  })
  return data
}

describe('새로 찾음 가르기 (Figma 35 시안 NA-03)', () => {
  it('본 때보다 뒤에 생긴 연결만 새것이다. 순서는 그대로다', () => {
    const list = [rec('r3', '2026-12-03'), rec('r2', '2026-12-02'), rec('r1', '2026-12-01')]
    const { fresh, rest } = splitBySeen(list, '2026-12-01')
    expect(fresh.map((r) => r.id)).toEqual(['r3', 'r2'])
    expect(rest.map((r) => r.id)).toEqual(['r1'])
  })

  it('본 때가 없으면(처음 여는 사용자) 모두 새것이 아니다', () => {
    expect(splitBySeen([rec('r1', '2026-12-01')], null).fresh).toEqual([])
  })

  it('가장 새 연결의 시각. 비었으면 null', () => {
    expect(newestCreatedAt([rec('r1', '2026-12-01'), rec('r2', '2026-12-05')])).toBe('2026-12-05')
    expect(newestCreatedAt([])).toBeNull()
  })

  it('새로 찾음 묶음은 id 앞에 표시를 붙여 아래 구역의 같은 주제 쌍과 겹치지 않는다', () => {
    const group = { id: 'db~os', items: [] } as unknown as DiscoveryGroup
    expect(asFreshGroups([group])[0].id).toBe('new:db~os')
  })

  it('본 때는 사용자별로 기억하고 앞으로만 옮긴다', () => {
    const data = stubStorage()
    expect(readSeen('u1')).toBeNull()
    writeSeen('u1', '2026-12-05')
    writeSeen('u1', '2026-12-01')
    expect(readSeen('u1')).toBe('2026-12-05')
    expect(readSeen('u2')).toBeNull()
    expect(data.get('capstone.discovery.seen.u1')).toBe('2026-12-05')
  })

  it('저장소를 못 쓰면 본 때가 없는 것으로 본다', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    })
    expect(readSeen('u1')).toBeNull()
    expect(() => writeSeen('u1', '2026-12-05')).not.toThrow()
  })
})

describe('새 연결 알림 (Figma 35 시안 NA-02)', () => {
  it('처음 받은 목록은 알리지 않고 기준만 잡는다', () => {
    expect(newDiscoveriesSince([rec('r1', '2026-12-01')], undefined, null)).toEqual({
      seenAt: '2026-12-01',
      count: 0,
    })
  })

  it('지난 목록 뒤에 생긴 연결 수를 알린다', () => {
    const list = [rec('r3', '2026-12-03'), rec('r2', '2026-12-02'), rec('r1', '2026-12-01')]
    expect(newDiscoveriesSince(list, '2026-12-01', null)).toEqual({
      seenAt: '2026-12-03',
      count: 2,
    })
  })

  it('지난 목록이 비어 있었으면 지금 연결이 모두 새것이다', () => {
    expect(newDiscoveriesSince([rec('r1', '2026-12-01')], null, null).count).toBe(1)
  })

  it('열린 노트가 근거인 연결은 세지 않는다', () => {
    const list = [rec('r2', '2026-12-02', 'open', 'x'), rec('r3', '2026-12-03', 'y', 'z')]
    expect(newDiscoveriesSince(list, '2026-12-01', 'open').count).toBe(1)
    expect(outsideNote(list, 'open').map((r) => r.id)).toEqual(['r3'])
  })

  it('답해서 목록이 줄어도 기준은 뒤로 가지 않는다', () => {
    expect(newDiscoveriesSince([rec('r1', '2026-12-01')], '2026-12-03', null)).toEqual({
      seenAt: '2026-12-03',
      count: 0,
    })
    expect(newDiscoveriesSince([], '2026-12-03', null).seenAt).toBe('2026-12-03')
  })
})
