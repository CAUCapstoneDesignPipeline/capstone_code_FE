import { request } from './client'
import type { Topic, TopicCreate, TopicList, TopicUpdate } from './types'

const topicPath = (topicId: string) => `/topics/${encodeURIComponent(topicId)}`

export function listTopics(signal?: AbortSignal): Promise<TopicList> {
  return request('GET', '/topics', { signal })
}

/** 수강 학기(termYear·term)는 최상위 주제에만, 둘을 함께 보낸다. 안 적으면 보내지 않는다(docs #61) */
export function createTopic(input: TopicCreate): Promise<Topic> {
  return request('POST', '/topics', { body: input })
}

/** 이름·색 칸·수강 학기(termYear·term)를 바꾼다. 보낸 필드만 바꾸고, 수강 학기는 둘 다 null이면 비운다. 순서는 reorderTopics */
export function updateTopic(topicId: string, input: TopicUpdate): Promise<Topic> {
  return request('PATCH', topicPath(topicId), { body: input })
}

/**
 * 한 부모(null이면 최상위) 바로 아래 주제 id 전부를 원하는 순서대로 보낸다. 서버가 그 부모 안의 sortOrder를 0부터 다시 매긴다.
 * 그 사이 다른 곳에서 주제가 추가·삭제·이동됐으면 TOPIC_ORDER_CONFLICT (details.current에 현재 목록).
 */
export function reorderTopics(parentId: string | null, topicIds: string[]): Promise<TopicList> {
  return request('PUT', '/topics/order', { body: { parentId, topicIds } })
}

/**
 * 주제를 다른 주제 아래로(null이면 최상위로) 옮긴다. 하위 주제와 노트는 따라간다. 새 부모의 마지막 순서로 들어간다.
 * 자기 자신·하위 주제 아래면 400 VALIDATION_FAILED(parentId cycle), 새 부모에 같은 이름이 있으면 409 TOPIC_NAME_TAKEN
 */
export function moveTopic(topicId: string, parentId: string | null): Promise<Topic> {
  return request('PUT', `${topicPath(topicId)}/parent`, { body: { parentId } })
}

/**
 * 주제만 지운다. 바로 아래 하위 주제와 노트는 지운 주제의 부모로 한 단계 올라간다(최상위면 하위 주제는 최상위, 노트는 미분류).
 * 올라갈 곳에 같은 제목이 있으면 NOTE_TITLE_TAKEN(details.titles), 같은 이름의 주제가 있으면 TOPIC_NAME_TAKEN(details.names)
 */
export function deleteTopic(topicId: string): Promise<void> {
  return request('DELETE', topicPath(topicId))
}
