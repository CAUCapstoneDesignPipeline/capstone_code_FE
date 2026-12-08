import { describe, expect, it } from 'vitest'
import { historyIndex, parseRoute, routePath, type Route } from './route'

describe('가운데 화면의 주소 (FE #187)', () => {
  const routes: [string, Route][] = [
    ['/', { kind: 'home' }],
    ['/notes/note-1', { kind: 'note', noteId: 'note-1' }],
    ['/topics/topic-1', { kind: 'topic', topicId: 'topic-1' }],
    ['/discover', { kind: 'discover' }],
    ['/connections', { kind: 'connections' }],
    ['/graph', { kind: 'graph' }],
    ['/graph?topic=topic-1', { kind: 'graph', topicId: 'topic-1' }],
  ]

  it.each(routes)('%s 는 화면과 서로 바뀐다', (path, route) => {
    const [pathname, search = ''] = path.split('?')
    expect(parseRoute(pathname, search && `?${search}`)).toEqual(route)
    expect(routePath(route)).toBe(path)
  })

  it('끝의 빗금은 무시한다', () => {
    expect(parseRoute('/notes/note-1/')).toEqual({ kind: 'note', noteId: 'note-1' })
    expect(parseRoute('/graph/')).toEqual({ kind: 'graph' })
  })

  it('id에 든 특수 문자는 인코딩해 싣고 그대로 읽는다', () => {
    const route: Route = { kind: 'note', noteId: 'a/b c' }
    expect(routePath(route)).toBe('/notes/a%2Fb%20c')
    expect(parseRoute(routePath(route))).toEqual(route)
  })

  it.each(['/notes', '/topics/', '/notes/a/b', '/discover/x', '/unknown', '/notes/%E0%A4%A'])(
    '모르는 경로 %s 는 첫 화면이다',
    (pathname) => {
      expect(parseRoute(pathname)).toEqual({ kind: 'home' })
    },
  )

  it('history 항목의 순번은 정수일 때만 읽는다', () => {
    expect(historyIndex({ idx: 3 })).toBe(3)
    expect(historyIndex(null)).toBeNull()
    expect(historyIndex({ idx: '3' })).toBeNull()
  })
})
