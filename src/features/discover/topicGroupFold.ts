import { useMemo, useState } from 'react'
import type { TopicColorKey } from '../../lib/topicColors'
import { useTopicColorKeys } from '../../lib/useTopicColorKeys'
import { useTopics } from '../../data/queries'
import {
  isGroupOpen,
  pruneFold,
  readFold,
  setCompact,
  toggleGroup,
  writeFold,
  type FoldScope,
  type FoldState,
} from './discoverFold'

/**
 * 주제 쌍 묶음의 접고 펴기 상태 ("발견"·"찾은 연결"). 사용자별·화면별로 기억하고, 사용자가 바뀌면 그 사용자의 것을 읽는다.
 * groupIds를 주면(목록을 받은 뒤) 답해서 사라진 묶음은 다음에 저장할 때 기억에서 지운다
 */
export function useTopicGroupFold(
  userId: string,
  scope: FoldScope,
  groupIds: readonly string[] | undefined,
) {
  const [stored, setStored] = useState<{ userId: string; state: FoldState }>(() => ({
    userId,
    state: readFold(userId, scope),
  }))
  const state = stored.userId === userId ? stored.state : readFold(userId, scope)
  const fold = useMemo(() => (groupIds ? pruneFold(state, groupIds) : state), [state, groupIds])
  const store = (next: FoldState) => {
    setStored({ userId, state: next })
    writeFold(userId, next, scope)
  }
  return {
    compact: fold.compact,
    isOpen: (groupId: string) => isGroupOpen(fold, groupId),
    toggle: (groupId: string) => store(toggleGroup(fold, groupId)),
    /** "간단히 보기"·"모두 펼치기" */
    toggleCompact: () => store(setCompact(!fold.compact)),
  }
}

const NO_COLORS: ReadonlyMap<string, TopicColorKey> = new Map()

/** 묶음 머리의 주제 알약 색 (사이드바 주제 색과 같다) */
export function useTopicGroupColors(): ReadonlyMap<string, TopicColorKey> {
  const topics = useTopics()
  return useTopicColorKeys(topics.data?.topics) ?? NO_COLORS
}
