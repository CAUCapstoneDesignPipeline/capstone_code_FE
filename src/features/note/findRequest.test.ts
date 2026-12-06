import { describe, expect, it } from 'vitest'
import {
  makeFindRequest,
  requestAfterShow,
  requestAfterUsed,
  requestForNote,
  type FindRequest,
} from './findRequest'

describe('사이드바 검색 결과의 찾기 요청', () => {
  it('검색어는 앞뒤 공백을 지운 NFC로 담고, 비면 요청을 만들지 않는다 (노트만 연다)', () => {
    expect(makeFindRequest('n1', '  간한 ', 1)).toEqual({ noteId: 'n1', query: '간한', seq: 1 })
    expect(makeFindRequest('n1', '간한'.normalize('NFD'), 1)?.query).toBe('간한')
    expect(makeFindRequest('n1', '   ', 1)).toBeNull()
    expect(makeFindRequest('n1', '', 1)).toBeNull()
  })

  it('요청한 노트의 화면만 받는다', () => {
    const request = makeFindRequest('n1', '재시도', 1)
    expect(requestForNote(request, 'n1')).toBe(request)
    expect(requestForNote(request, 'n2')).toBeNull()
    expect(requestForNote(request, null)).toBeNull()
    expect(requestForNote(null, 'n1')).toBeNull()
  })

  it('다른 노트나 다른 화면으로 가면 요청을 버리고, 요청한 노트를 여는 이동은 남긴다', () => {
    const request = makeFindRequest('n1', '재시도', 1)
    expect(requestAfterShow(request, { kind: 'note', noteId: 'n1' })).toBe(request)
    expect(requestAfterShow(request, { kind: 'note', noteId: 'n2' })).toBeNull()
    expect(requestAfterShow(request, { kind: 'graph' })).toBeNull()
    expect(requestAfterShow(request, { kind: 'discover' })).toBeNull()
    expect(requestAfterShow(null, { kind: 'note', noteId: 'n1' })).toBeNull()
  })

  it('쓴 요청은 버리고, 그 사이 새로 만든 요청은 지우지 않는다', () => {
    const first = makeFindRequest('n1', '재시도', 1)
    const second = makeFindRequest('n1', '재시도', 2)
    expect(requestAfterUsed(first, 1)).toBeNull()
    expect(requestAfterUsed(second, 1)).toBe(second)
    expect(requestAfterUsed(null, 1)).toBeNull()
  })

  it('한 번만 쓰인다: 쓴 뒤에는 다시 그려도, 그 노트를 나중에 다시 열어도 반복되지 않는다', () => {
    // App의 상태와 노트 화면의 효과를 그대로 옮긴 것: 효과는 본문이 로드되고 요청이 있을 때 한 번 쓰고 알린다
    let app: FindRequest | null = makeFindRequest('n1', '재시도', 1)
    const used: string[] = []
    const noteScreen = (noteId: string, loaded: boolean) => {
      const request = requestForNote(app, noteId)
      if (!loaded || !request) return
      used.push(request.query)
      app = requestAfterUsed(app, request.seq)
    }
    // 로딩 중에는 쓰지 않고 요청이 남아 있다
    noteScreen('n1', false)
    expect(used).toEqual([])
    expect(app).not.toBeNull()
    // 로드되면 한 번 쓴다
    noteScreen('n1', true)
    expect(used).toEqual(['재시도'])
    // 다시 그려도, 다른 노트를 열었다가 돌아와도 쓰지 않는다
    noteScreen('n1', true)
    noteScreen('n2', true)
    noteScreen('n1', true)
    expect(used).toEqual(['재시도'])
    // 같은 결과를 다시 누르면 새 요청이라 다시 쓴다 (이미 열려 있는 노트)
    app = makeFindRequest('n1', '재시도', 2)
    noteScreen('n1', true)
    expect(used).toEqual(['재시도', '재시도'])
  })
})
