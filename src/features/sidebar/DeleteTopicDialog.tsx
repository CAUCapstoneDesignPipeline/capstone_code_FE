import { useState } from 'react'
import { isApiError, nameTakenNames, titleTakenTitles, type Topic } from '../../api'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { FieldError } from '../../components/FieldError'
import { Icon } from '../../components/Icon'
import { TopicMark } from '../../components/TopicMark'
import { useTopicColorKeys } from '../../lib/useTopicColorKeys'
import { useToast } from '../../components/toastContext'
import { useDeleteTopic, useTopics } from '../../data/queries'
import { withRo } from '../../lib/korean'
import { deleteTopicMoves } from './topicDialogs'
import styles from './DeleteTopicDialog.module.css'

interface Props {
  topic: Topic
  /** 부모 주제 이름. 최상위 주제면 null */
  parentName: string | null
  /** 바로 아래 하위 주제 수 */
  childCount: number
  onClose: () => void
}

type Blocked = { kind: 'titles'; items: string[] } | { kind: 'names'; items: string[] }

/**
 * 주제 삭제 확인 (Figma Dialog confirm). 올라갈 곳에 같은 제목(NOTE_TITLE_TAKEN)이나 같은 이름의 주제(TOPIC_NAME_TAKEN)가
 * 있어 막히면 blocked로 바꿔 겹치는 것을 보여준다.
 */
export function DeleteTopicDialog({ topic, parentName, childCount, onClose }: Props) {
  const remove = useDeleteTopic()
  const toast = useToast()
  const [blocked, setBlocked] = useState<Blocked | null>(null)
  const moves = deleteTopicMoves({ parentName, noteCount: topic.noteCount, childCount })
  const topics = useTopics()
  const colors = useTopicColorKeys(topics.data?.topics)
  // 겹치는 주제 이름의 색: 올라갈 곳(이 주제의 부모 아래)에 있는 같은 이름의 주제, 없으면 이 주제의 색
  const colorOfName = (name: string) => {
    const same = topics.data?.topics.find((t) => t.parentId === topic.parentId && t.name === name)
    return colors?.get(same?.id ?? topic.id) ?? 'topic-other'
  }

  const error = remove.error
  const otherError =
    error && !isApiError(error, 'NOTE_TITLE_TAKEN') && !isApiError(error, 'TOPIC_NAME_TAKEN')
      ? error.message
      : null

  if (blocked) {
    const titles = blocked.kind === 'titles'
    const where = titles ? moves.notesTo : moves.childrenTo
    return (
      <ConfirmDialog
        title="주제를 삭제할 수 없습니다"
        description={
          titles
            ? `${where}에 같은 제목의 노트가 있어 주제를 삭제할 수 없습니다. 겹치는 노트의 제목을 바꾼 뒤 다시 시도하세요.`
            : `${where}에 같은 이름의 주제가 있어 주제를 삭제할 수 없습니다. 겹치는 주제의 이름을 바꾼 뒤 다시 시도하세요.`
        }
        onCancel={onClose}
      >
        <div className={styles.titleList}>
          <p className={styles.titleListHeading}>{titles ? '겹치는 제목' : '겹치는 주제 이름'}</p>
          <ul>
            {blocked.items.map((t) => (
              <li key={t}>
                {titles ? <Icon name="note" /> : <TopicMark colorKey={colorOfName(t)} />}
                {t}
              </li>
            ))}
          </ul>
        </div>
      </ConfirmDialog>
    )
  }

  return (
    <ConfirmDialog
      title={`'${topic.name}' 주제를 삭제할까요?`}
      description={moves.sentence}
      confirmLabel="삭제"
      pending={remove.isPending}
      onCancel={onClose}
      onConfirm={() =>
        remove.mutate(topic, {
          onSuccess: () => {
            // Figma W1-23
            const moved =
              topic.noteCount > 0
                ? ` 노트 ${topic.noteCount}개를 ${withRo(moves.notesTo)} 옮겼습니다.`
                : ''
            toast('info', `'${topic.name}' 주제를 삭제했습니다.${moved}`)
            onClose()
          },
          onError: (e) => {
            if (isApiError(e, 'NOTE_TITLE_TAKEN'))
              setBlocked({ kind: 'titles', items: titleTakenTitles(e) })
            else if (isApiError(e, 'TOPIC_NAME_TAKEN'))
              setBlocked({ kind: 'names', items: nameTakenNames(e) })
          },
        })
      }
    >
      {otherError && <FieldError message={`삭제하지 못했습니다. ${otherError}`} />}
    </ConfirmDialog>
  )
}
