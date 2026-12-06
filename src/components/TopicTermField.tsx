import { useId, useState } from 'react'
import type { Topic } from '../api'
import { useSetTopicTerm } from '../data/queries'
import {
  changeTerm,
  TERMS,
  termOf,
  termYearOptions,
  type TermUpdate,
  type TermValue,
  winterPeriod,
} from '../lib/topicTerm'
import { Button } from './Button'
import { useToast } from './toastContext'
import styles from './TopicTermField.module.css'

interface Props {
  /** 최상위 주제. 보일지는 쓰는 쪽이 canEditTopicTerm으로 정한다 */
  topic: Topic
  /** 연도 목록의 기준 해. 테스트에서 고정한다 */
  thisYear?: number
}

/**
 * 수강 학기 입력 (docs #61): 연도 · 학기(1학기·여름·2학기·겨울) · 비우기. 주제 색 고르기 창과 가져오기 대화 상자에 둔다.
 * 둘을 모두 고르거나 비우면 바로 저장하고, 하나만 고른 상태로는 저장하지 않는다. 저장에 실패하면 알리고 저장된 값으로 되돌린다.
 * 겨울을 고르면 기간을 함께 보인다(연도는 시작한 해).
 */
export function TopicTermField({ topic, ...props }: Props) {
  const [thisYear] = useState(() => props.thisYear ?? new Date().getFullYear())
  const toast = useToast()
  const setTerm = useSetTopicTerm()
  const save = (update: TermUpdate) =>
    setTerm.mutateAsync({ topicId: topic.id, update }).catch((e: Error) => {
      toast('error', `수강 학기를 바꾸지 못했습니다. ${e.message}`)
      throw e
    })
  return <TermInput saved={termOf(topic)} thisYear={thisYear} onSave={save} />
}

/** 입력 칸만 (저장은 onSave). 저장된 값이 바뀌면(낙관적 갱신·되돌림·다른 곳에서 고침) 입력도 그 값으로 맞춘다 */
function TermInput(props: {
  saved: TermValue
  thisYear: number
  onSave: (update: TermUpdate) => Promise<unknown>
}) {
  const { saved, onSave } = props
  const labelId = useId()
  const periodId = useId()
  const [draft, setDraft] = useState(saved)
  const [synced, setSynced] = useState(saved)
  if (synced.year !== saved.year || synced.term !== saved.term) {
    setSynced(saved)
    setDraft(saved)
  }

  function change(next: Partial<TermValue> | 'clear') {
    const result = changeTerm(saved, draft, next)
    setDraft(result.draft)
    if (result.update) onSave(result.update).catch(() => setDraft(saved))
  }

  const years = termYearOptions(props.thisYear, saved.year)
  const period = winterPeriod(draft)
  // 비울 것이 없을 때도 disabled로 두지 않는다. 키보드로 비우면 초점이 사라지지 않고 이 버튼에 남게 한다
  const empty = draft.year === null && draft.term === null
  return (
    <div className={styles.field} role="group" aria-labelledby={labelId}>
      <div className={styles.head}>
        <span id={labelId} className={styles.label}>
          수강 학기
        </span>
        <Button
          variant="ghost"
          className={styles.clear}
          aria-disabled={empty}
          onClick={() => {
            if (!empty) change('clear')
          }}
        >
          비우기
        </Button>
      </div>
      <div className={styles.controls}>
        <select
          className={styles.year}
          aria-label="연도"
          value={draft.year ?? ''}
          onChange={(e) => change({ year: e.target.value === '' ? null : Number(e.target.value) })}
        >
          <option value="">연도</option>
          {years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
        <div className={styles.terms}>
          {TERMS.map((t) => (
            <button
              key={t.value}
              type="button"
              className={styles.term}
              aria-pressed={draft.term === t.value}
              aria-describedby={t.value === 'winter' && period ? periodId : undefined}
              onClick={() => change({ term: t.value })}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      {period && (
        <p id={periodId} className={styles.period}>
          {period}
        </p>
      )}
    </div>
  )
}
