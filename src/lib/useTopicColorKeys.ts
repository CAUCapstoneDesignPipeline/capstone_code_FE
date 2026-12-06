import { useEffect, useMemo } from 'react'
import type { Topic } from '../api'
import { useUploadTopicSlots } from '../data/queries'
import {
  assignTopicSlots,
  slotsToUpload,
  topicColorKeys,
  type TopicColorKey,
  type TopicSlots,
} from './topicColors'
import { inheritFromRoot, rootTopics } from './topicTree'
import { hasTutorialId } from './tutorialIds'

const STORAGE_KEY = 'capstone.graph.topicSlots'

function readSlots(): TopicSlots {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
    return value && typeof value === 'object' ? (value as TopicSlots) : {}
  } catch {
    return {}
  }
}

/**
 * 이 브라우저에서 마지막으로 정한 칸. 서버가 칸을 주기 전(BE #204 이전)에 정한 색을 이어 가려고 저장해 둔다.
 * 서버 칸이 비어 있는 주제는 이 칸을 한 번 서버에 올려 보낸다.
 */
let remembered: TopicSlots = readSlots()

/**
 * 정한 칸을 이 브라우저에 기억한다. 로그인 튜토리얼의 예시 주제(튜토리얼 id)는 기억하지 않는다
 * (예시 작업 공간의 사이드바가 실제 사용자의 칸을 덮어쓰지 않게)
 */
export function rememberTopicSlots(roots: readonly Topic[], slots: TopicSlots) {
  if (roots.some((t) => hasTutorialId(t.id))) return
  remembered = slots
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(slots))
  } catch {
    // 저장하지 못해도 이번 화면에서는 같은 색을 쓴다
  }
}

/**
 * 주제 → 색 종류. 주제를 아직 불러오지 않았으면 null (그동안 그래프를 그리지 않아 회색으로 그렸다가 다시 칠하지 않는다).
 * 색 칸은 최상위 주제에만 주고, 하위 주제는 최상위 주제의 색을 쓴다 (BE #141 주제 계층, Galaxy와 같은 기준).
 * 칸은 서버의 Topic.colorSlot이 먼저이고(BE #204), 서버에 없으면 이 브라우저가 기억한 칸, 그것도 없으면 만든 순서로 정한다.
 * 저장소를 쓸 수 없으면(사생활 보호 창 등) 만든 순서로만 정한다.
 */
export function useTopicColorKeys(
  topics: readonly Topic[] | undefined,
): ReadonlyMap<string, TopicColorKey> | null {
  const roots = useMemo(() => (topics ? rootTopics(topics) : null), [topics])
  const slots = useMemo(() => (roots ? assignTopicSlots(roots, remembered) : null), [roots])
  const upload = useUploadTopicSlots()

  useEffect(() => {
    if (roots && slots) upload(slotsToUpload(roots, slots))
  }, [roots, slots, upload])

  useEffect(() => {
    if (roots && slots) rememberTopicSlots(roots, slots)
  }, [roots, slots])

  return useMemo(
    () => (topics && roots && slots ? inheritFromRoot(topics, topicColorKeys(roots, slots)) : null),
    [topics, roots, slots],
  )
}
