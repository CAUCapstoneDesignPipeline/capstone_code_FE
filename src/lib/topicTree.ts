// 주제 계층 (docs Topic.parentId, BE #141). GET /topics는 모든 깊이의 주제를 한 배열로 주고, 앱이 parentId로 트리를 만든다.
// 같은 부모 안에서는 sortOrder 오름차순, 같으면 이름순 (계약 listTopics 설명).
import type { Topic } from '../api'

/** 부모 id → 바로 아래 주제 (보이는 순서). 최상위는 null 키 */
export type TopicChildren = ReadonlyMap<string | null, readonly Topic[]>

const byOrder = (a: Topic, b: Topic) =>
  a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'ko')

/**
 * 부모별 하위 주제. 부모가 목록에 없는 주제(그 사이 지워짐 등)는 최상위로 본다 (트리에서 사라지지 않게).
 */
export function topicChildren(topics: readonly Topic[]): TopicChildren {
  const ids = new Set(topics.map((t) => t.id))
  const map = new Map<string | null, Topic[]>()
  for (const t of topics) {
    const parent = t.parentId !== null && ids.has(t.parentId) ? t.parentId : null
    const list = map.get(parent) ?? []
    list.push(t)
    map.set(parent, list)
  }
  for (const list of map.values()) list.sort(byOrder)
  return map
}

/** 바로 아래 주제 (없으면 빈 배열) */
export function childrenOf(children: TopicChildren, parentId: string | null): readonly Topic[] {
  return children.get(parentId) ?? []
}

/** 그 주제의 부모 id (최상위·모르는 주제면 null) */
export function parentOf(topics: readonly Topic[], topicId: string): string | null {
  return topics.find((t) => t.id === topicId)?.parentId ?? null
}

/** 최상위부터 그 주제까지의 주제들 (자기 포함). 모르는 주제면 빈 배열. 순환이 있어도 멈춘다 */
export function topicPath(topics: readonly Topic[], topicId: string): Topic[] {
  const byId = new Map(topics.map((t) => [t.id, t]))
  const path: Topic[] = []
  const seen = new Set<string>()
  for (let at = byId.get(topicId); at && !seen.has(at.id); at = byId.get(at.parentId ?? '')) {
    seen.add(at.id)
    path.unshift(at)
  }
  return path
}

/** 경로 이름 ("네트워크 › 전송 계층"). 모르는 주제면 빈 문자열 */
export function topicPathName(topics: readonly Topic[], topicId: string): string {
  return topicPath(topics, topicId)
    .map((t) => t.name)
    .join(' › ')
}

/** 최상위 주제 (부모가 목록에 없는 주제 포함). 주제 색 칸은 최상위 주제에만 준다 */
export function rootTopics(topics: readonly Topic[]): Topic[] {
  const ids = new Set(topics.map((t) => t.id))
  return topics.filter((t) => t.parentId === null || !ids.has(t.parentId))
}

/**
 * 주제 → 그 주제의 최상위 주제 값. 하위 주제는 최상위 주제의 색을 물려받는다 (Galaxy colorTopicId와 같은 기준).
 * rootValues에 없는 최상위 주제(기타 색)의 하위 주제도 빠진다
 */
export function inheritFromRoot<V>(
  topics: readonly Topic[],
  rootValues: ReadonlyMap<string, V>,
): Map<string, V> {
  const out = new Map<string, V>()
  for (const t of topics) {
    const root = topicPath(topics, t.id)[0]
    const value = root && rootValues.get(root.id)
    if (value !== undefined) out.set(t.id, value)
  }
  return out
}

/**
 * 들여쓰기는 이 깊이까지만 늘린다 (FE #66: 깊어져도 사이드바가 넘치지 않게). 그보다 깊은 주제는 같은 들여쓰기로 보이고,
 * 이름에 마우스를 올리면 전체 경로를 툴팁으로 보인다
 */
export const MAX_INDENT_DEPTH = 4

/** 화면에 쓰는 들여쓰기 단계 (MAX_INDENT_DEPTH에서 멈춘다) */
export function indentDepth(depth: number): number {
  return Math.min(Math.max(depth, 0), MAX_INDENT_DEPTH)
}

/** 부모 쪽 경로 이름 ("네트워크 › 전송 계층"). 최상위 주제·모르는 주제면 빈 문자열 */
export function parentPathName(topics: readonly Topic[], topicId: string): string {
  return topicPath(topics, topicId)
    .slice(0, -1)
    .map((t) => t.name)
    .join(' › ')
}

/** 그 주제의 모든 하위 주제 id (자기 제외) */
export function descendantIds(children: TopicChildren, topicId: string): Set<string> {
  const out = new Set<string>()
  const walk = (id: string) => {
    for (const c of childrenOf(children, id)) {
      if (out.has(c.id)) continue
      out.add(c.id)
      walk(c.id)
    }
  }
  walk(topicId)
  return out
}

/** 트리를 위에서부터 펼친 순서 (주제 고르기 목록). depth는 최상위 0 */
export function flattenTopics(children: TopicChildren): { topic: Topic; depth: number }[] {
  const out: { topic: Topic; depth: number }[] = []
  const walk = (parentId: string | null, depth: number) => {
    for (const t of childrenOf(children, parentId)) {
      out.push({ topic: t, depth })
      walk(t.id, depth + 1)
    }
  }
  walk(null, 0)
  return out
}

/**
 * "다른 주제로 이동"의 목록: 자기 자신과 자기 하위 주제는 뺀다 (계약: 400 cycle).
 * 지금 부모는 트리 모양이 보이게 남기되 current로 표시해 고를 수 없게 한다 (같은 부모는 아무것도 바꾸지 않음).
 * topLevel은 "최상위"를 고를 수 있는지 (지금 최상위가 아닐 때만)
 */
export function moveTargets(
  children: TopicChildren,
  topic: Topic,
): { topLevel: boolean; topics: { topic: Topic; depth: number; current: boolean }[] } {
  const blocked = descendantIds(children, topic.id)
  blocked.add(topic.id)
  return {
    topLevel: topic.parentId !== null,
    topics: flattenTopics(children)
      .filter(({ topic: t }) => !blocked.has(t.id))
      .map((x) => ({ ...x, current: x.topic.id === topic.parentId })),
  }
}

/** 같은 부모 안에서 한 칸 위·아래로 바꾼 순서 (PUT /topics/order의 topicIds). 바꿀 수 없으면 null */
export function swappedSiblingIds(
  siblings: readonly Topic[],
  topicId: string,
  direction: 'up' | 'down',
): string[] | null {
  const ids = siblings.map((t) => t.id)
  const i = ids.indexOf(topicId)
  const j = direction === 'up' ? i - 1 : i + 1
  if (i < 0 || j < 0 || j >= ids.length) return null
  ;[ids[i], ids[j]] = [ids[j], ids[i]]
  return ids
}
