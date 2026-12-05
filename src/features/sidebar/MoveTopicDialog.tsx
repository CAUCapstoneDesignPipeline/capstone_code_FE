import { useMemo, useState } from 'react'
import type { Topic } from '../../api'
import { Button } from '../../components/Button'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { FieldError } from '../../components/FieldError'
import { Icon } from '../../components/Icon'
import { TopicMark } from '../../components/TopicMark'
import { useTopicColorKeys } from '../../lib/useTopicColorKeys'
import { useToast } from '../../components/toastContext'
import { useMoveTopic } from '../../data/queries'
import { withRo } from '../../lib/korean'
import { indentDepth, moveTargets, topicChildren, topicPathName } from '../../lib/topicTree'
import styles from './MoveTopicDialog.module.css'
import { moveTopicErrorMessage } from './topicDialogs'

interface Props {
  topic: Topic
  /** 모든 주제 (GET /topics) */
  topics: readonly Topic[]
  /** 옮긴 뒤 (새 부모, null이면 최상위) */
  onMoved: (parentId: string | null) => void
  onClose: () => void
}

/** 최상위를 고른 값 (주제 id와 겹치지 않는다) */
const TOP = 'top'

/**
 * 주제를 다른 주제 아래로(또는 최상위로) 옮기기 (PUT /topics/{topicId}/parent, BE #141).
 * Figma에 이 화면이 없어 주제 삭제와 같은 Dialog 틀에 주제 목록을 트리 들여쓰기로 보인다.
 * 자기 자신·하위 주제·지금 부모는 고를 수 없다. 하위 주제와 노트는 함께 옮겨진다.
 */
export function MoveTopicDialog({ topic, topics, onMoved, onClose }: Props) {
  const move = useMoveTopic()
  const toast = useToast()
  const targets = useMemo(() => moveTargets(topicChildren(topics), topic), [topics, topic])
  const [chosen, setChosen] = useState<string | null>(null)
  // 사이드바와 같은 주제 색 표식 (최상위 자리는 지금 아이콘 그대로)
  const colors = useTopicColorKeys(topics)
  const nothing = !targets.topLevel && targets.topics.every((t) => t.current)

  if (nothing) {
    return (
      <ConfirmDialog
        title="옮길 수 있는 주제가 없습니다"
        description={`'${topic.name}' 주제를 옮길 다른 주제가 없습니다. 먼저 주제를 만드세요.`}
        onCancel={onClose}
      />
    )
  }

  function confirm() {
    if (chosen === null) return
    const parentId = chosen === TOP ? null : chosen
    const name = parentId === null ? '최상위' : (topics.find((t) => t.id === parentId)?.name ?? '')
    move.mutate(
      { topicId: topic.id, parentId },
      {
        onSuccess: () => {
          toast('info', `'${topic.name}' 주제를 ${withRo(name)} 옮겼습니다.`)
          onMoved(parentId)
          onClose()
        },
      },
    )
  }

  function option(value: string, label: string, depth: number, current = false) {
    const selected = chosen === value
    return (
      <li key={value} role="none">
        <button
          type="button"
          role="radio"
          aria-checked={selected}
          disabled={current}
          className={styles.option}
          style={{
            paddingLeft: `calc(var(--space-8) + ${indentDepth(depth)} * var(--space-16))`,
          }}
          title={value === TOP ? label : topicPathName(topics, value)}
          onClick={() => setChosen(value)}
        >
          {value === TOP ? (
            <Icon name="unassigned" />
          ) : (
            <TopicMark colorKey={colors?.get(value) ?? 'topic-other'} />
          )}
          <span className={styles.label}>{label}</span>
          {current && <span className={styles.current}>지금 위치</span>}
          {selected && <Icon name="check" />}
        </button>
      </li>
    )
  }

  return (
    <ConfirmDialog
      title={`'${topic.name}' 주제를 옮길 곳`}
      description="하위 주제와 노트도 함께 옮겨집니다."
      pending={move.isPending}
      onCancel={onClose}
      actions={
        <Button onClick={confirm} disabled={chosen === null || move.isPending}>
          이동
        </Button>
      }
    >
      <ul role="radiogroup" aria-label="옮길 곳" className={styles.options}>
        {targets.topLevel && option(TOP, '최상위', 0)}
        {targets.topics.map(({ topic: t, depth, current }) => option(t.id, t.name, depth, current))}
      </ul>
      {move.error && <FieldError message={moveTopicErrorMessage(move.error)} />}
    </ConfirmDialog>
  )
}
