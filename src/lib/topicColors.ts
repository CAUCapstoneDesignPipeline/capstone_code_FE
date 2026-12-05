import type { GraphNode, Topic } from '../api'

/** 주제 색 칸 수. index.css의 --color-topic-1 … --color-topic-24 */
export const TOPIC_SLOTS = 24

/**
 * 노드 색의 종류. CSS 토큰 이름(--color-<key>)과 같다.
 * - topic-1 … topic-24: 주제 하나
 * - topic-other: 25번째 이후 주제 (새 색을 만들지 않고 "기타"로 묶는다)
 * - topic-none: 미분류
 */
export type TopicColorKey = `topic-${number}` | 'topic-other' | 'topic-none'

/** 주제 id → 색 칸 번호(1 … TOPIC_SLOTS). 칸이 없는 주제는 빠져 있다 (기타). */
export type TopicSlots = Readonly<Record<string, number>>

/** 서버가 준 색 칸 (BE #204 Topic.colorSlot). 이 필드가 없는 서버(이전 BE)나 범위 밖 값이면 null */
export function serverSlot(topic: Topic): number | null {
  const slot: unknown = (topic as { colorSlot?: unknown }).colorSlot
  return typeof slot === 'number' && Number.isInteger(slot) && slot >= 1 && slot <= TOPIC_SLOTS
    ? slot
    : null
}

/**
 * 주제에 색 칸을 정한다. 서버에 칸이 있으면 그 칸을 그대로 쓴다 (사용자가 고른 칸은 다른 주제와 겹칠 수 있다).
 * 서버에 칸이 없으면 이 브라우저가 기억한 칸(previous)을 쓰고, 그것도 없거나 이미 쓰는 칸이면 만든 순서대로 빈 칸을 받는다.
 * 그래서 주제를 지우거나 순서를 바꿔도 다른 주제 색이 바뀌지 않고, 지운 주제의 칸은 비어 다음 주제가 쓴다.
 */
export function assignTopicSlots(topics: readonly Topic[], previous: TopicSlots): TopicSlots {
  const next: Record<string, number> = {}
  const used = new Set<number>()
  for (const t of topics) {
    const slot = serverSlot(t)
    if (slot !== null) {
      next[t.id] = slot
      used.add(slot)
    }
  }
  for (const t of topics) {
    if (t.id in next) continue
    const slot = previous[t.id]
    if (Number.isInteger(slot) && slot >= 1 && slot <= TOPIC_SLOTS && !used.has(slot)) {
      next[t.id] = slot
      used.add(slot)
    }
  }
  const waiting = topics
    .filter((t) => !(t.id in next))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
  let free = 1
  for (const t of waiting) {
    while (used.has(free)) free++
    if (free > TOPIC_SLOTS) break
    next[t.id] = free
    used.add(free)
  }
  return next
}

/**
 * 서버에 한 번 올려 보낼 칸 (BE #204): 서버가 colorSlot을 주지만 값이 비어 있는 주제(이 필드가 생기기 전에 만든 주제)에
 * 이 브라우저가 정한 칸. 이전 BE(필드 없음)에는 올려 보내지 않는다.
 */
export function slotsToUpload(topics: readonly Topic[], slots: TopicSlots): [string, number][] {
  return topics
    .filter((t) => (t as { colorSlot?: unknown }).colorSlot === null && slots[t.id] !== undefined)
    .map((t) => [t.id, slots[t.id]!])
}

/** 주제 → 색 종류. 칸이 없으면 기타 */
export function topicColorKeys(
  topics: readonly Topic[],
  slots: TopicSlots,
): Map<string, TopicColorKey> {
  return new Map(
    topics.map((t) => [t.id, slots[t.id] ? (`topic-${slots[t.id]}` as const) : 'topic-other']),
  )
}

/** 페이지 노드의 색 (W3-13: 점 색 = 주제 색). 미분류는 topic-none, 목록에 아직 없는 주제(방금 만든 주제 등)는 기타 */
export function nodeColorKey(
  node: Pick<GraphNode, 'topicId'>,
  keys: ReadonlyMap<string, TopicColorKey>,
): TopicColorKey {
  if (node.topicId === null) return 'topic-none'
  return keys.get(node.topicId) ?? 'topic-other'
}

/** 색 종류의 칸 번호. 기타·미분류는 null */
export function slotOf(key: TopicColorKey | undefined): number | null {
  const m = key ? /^topic-(\d+)$/.exec(key) : null
  return m ? Number(m[1]) : null
}
