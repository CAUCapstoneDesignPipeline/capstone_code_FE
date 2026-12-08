/**
 * 가운데 화면의 주소 (FE #187). 라우터 없이 App이 history API로 주소와 화면을 맞춘다.
 * home은 '/'로, 아직 어디로도 옮기지 않은 첫 화면이다 (찾은 연결 또는 빈 편집기).
 */
export type Route =
  | { kind: 'home' }
  | { kind: 'note'; noteId: string }
  | { kind: 'topic'; topicId: string }
  | { kind: 'discover' }
  | { kind: 'connections' }
  /** topicId: 주제 화면의 "그래프에서 보기"로 열 때 처음 고를 주제 */
  | { kind: 'graph'; topicId?: string }

const HOME: Route = { kind: 'home' }

function decode(segment: string): string | null {
  try {
    return decodeURIComponent(segment) || null
  } catch {
    return null
  }
}

/** 주소를 화면으로 읽는다. 모르는 경로는 home이다 */
export function parseRoute(pathname: string, search = ''): Route {
  const [head, id, ...rest] = pathname.split('/').filter(Boolean)
  if (rest.length > 0) return HOME
  if (head === 'notes' || head === 'topics') {
    const value = id === undefined ? null : decode(id)
    if (value === null) return HOME
    return head === 'notes' ? { kind: 'note', noteId: value } : { kind: 'topic', topicId: value }
  }
  if (id !== undefined) return HOME
  if (head === 'discover') return { kind: 'discover' }
  if (head === 'connections') return { kind: 'connections' }
  if (head === 'graph') {
    const topicId = new URLSearchParams(search).get('topic')
    return topicId ? { kind: 'graph', topicId } : { kind: 'graph' }
  }
  return HOME
}

/** 화면의 주소 (경로와 쿼리) */
export function routePath(route: Route): string {
  switch (route.kind) {
    case 'home':
      return '/'
    case 'note':
      return `/notes/${encodeURIComponent(route.noteId)}`
    case 'topic':
      return `/topics/${encodeURIComponent(route.topicId)}`
    case 'discover':
      return '/discover'
    case 'connections':
      return '/connections'
    case 'graph':
      return route.topicId ? `/graph?topic=${encodeURIComponent(route.topicId)}` : '/graph'
  }
}

/** history 항목에 적어 두는 순번. 뒤로·앞으로 가기가 몇 칸 움직였는지 알아낸다 */
export function historyIndex(state: unknown): number | null {
  const idx = (state as { idx?: unknown } | null)?.idx
  return typeof idx === 'number' && Number.isInteger(idx) ? idx : null
}
