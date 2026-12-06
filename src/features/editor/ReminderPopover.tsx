import { useEffect, useLayoutEffect, useRef, type CSSProperties, type Ref } from 'react'
import type { Reminder } from '../../api'
import { Button } from '../../components/Button'
import { TopicLabel } from '../../components/TopicLabel'
import { useTopics } from '../../data/queries'
import type { TopicColorKey } from '../../lib/topicColors'
import { useTopicColorKeys } from '../../lib/useTopicColorKeys'
import styles from './ReminderPopover.module.css'
import { reminderKeyAction } from './reminderFlow'
import type { ReminderAnchor } from './reminderMarks'

/** 작은 창의 머리 문구 (계약 Reminder.timing: earlier · unknown) */
export const REMINDER_HEADING_EARLIER = '전에 배운 내용이에요'
export const REMINDER_HEADING_UNKNOWN = '다른 주제에서 다룬 내용이에요'
export const REMINDER_OPEN_NOTE_LABEL = '노트 열기'
export const REMINDER_DISMISS_LABEL = '이 키워드는 그만 보기'
/** 그만 보기를 보내지 못했을 때 (표시는 되돌린다) */
export const REMINDER_DISMISS_FAILED = '이 키워드를 그만 보기로 하지 못했습니다.'

/** 낱말과 창 사이, 화면 가장자리와 창 사이 */
const GAP = 4
const EDGE = 8

interface ViewProps {
  reminder: Reminder
  /** 주제 → 색 종류. 아직 받지 못했으면 null */
  colors: ReadonlyMap<string, TopicColorKey> | null
  onOpenNote: () => void
  onDismiss: () => void
  style?: CSSProperties
  ref?: Ref<HTMLDivElement>
}

/**
 * 전에 배운 내용 창의 내용 (design.md 5장 "전에 배운 내용 창", 제안): 머리 문구, 예전 노트의 주제와 제목, 문장, 버튼 둘.
 * 면·테두리·그림자는 ContextMenu와 같다. 예전 노트가 미분류면 주제 자리에 미분류 표식을 쓴다.
 * 버튼은 마우스로 눌러도 편집기의 포커스를 가져가지 않는다 (키보드로는 닿는다).
 */
export function ReminderPopoverView({
  reminder,
  colors,
  onOpenNote,
  onDismiss,
  style,
  ref,
}: ViewProps) {
  const { source } = reminder
  const heading =
    reminder.timing === 'earlier' ? REMINDER_HEADING_EARLIER : REMINDER_HEADING_UNKNOWN
  const colorKey: TopicColorKey =
    source.topicId === null ? 'topic-none' : (colors?.get(source.topicId) ?? 'topic-other')
  const keepFocus = (e: { preventDefault: () => void }) => e.preventDefault()
  return (
    <div ref={ref} className={styles.popover} role="dialog" aria-label={heading} style={style}>
      <p className={styles.heading}>{heading}</p>
      <div className={styles.source}>
        <TopicLabel size="sm" name={source.topicName ?? '미분류'} colorKey={colorKey} />
        <span className={styles.noteTitle}>{source.noteTitle}</span>
      </div>
      <p className={styles.quote}>{source.quote}</p>
      <div className={styles.actions}>
        <Button variant="text-link" onMouseDown={keepFocus} onClick={onOpenNote}>
          {REMINDER_OPEN_NOTE_LABEL}
        </Button>
        <Button variant="text-link" onMouseDown={keepFocus} onClick={onDismiss}>
          {REMINDER_DISMISS_LABEL}
        </Button>
      </div>
    </div>
  )
}

interface Props {
  reminder: Reminder
  /** 누른 낱말의 화면 위치. 창은 그 아래에, 화면 아래쪽이면 위에 뜬다 */
  anchor: ReminderAnchor
  onOpenNote: () => void
  onDismiss: () => void
  onClose: () => void
  /** 본문 편집기. 창을 열어도 포커스는 편집기에 두고, 키보드로 창에 들어갔다 나온다 */
  editor: { hasFocus: () => boolean; restoreFocus: () => void }
}

/**
 * 본문의 전에 배운 내용 표시를 누르면 뜨는 작은 창. 포커스를 가져가지 않는다.
 * Esc, 바깥 누름, 스크롤, 창 크기 바꾸기에 닫힌다 (본문 입력과 노트 이동은 NoteEditor가 닫는다).
 * 키보드: 편집기에서 Tab을 누르면 창의 첫 버튼으로 가고, 첫 버튼에서 Shift+Tab이나 창 안에서 Esc를 누르면 편집기로 돌아간다.
 */
export function ReminderPopover({
  reminder,
  anchor,
  onOpenNote,
  onDismiss,
  onClose,
  editor,
}: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const topics = useTopics()
  const colors = useTopicColorKeys(topics.data?.topics)

  // 낱말 아래에 두고, 화면 아래로 넘치면 낱말 위로 올린다. 가로는 화면 안에 맞춘다
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const below = anchor.bottom + GAP
    const top =
      below + r.height + EDGE <= window.innerHeight
        ? below
        : Math.max(EDGE, anchor.top - GAP - r.height)
    el.style.top = `${top}px`
    el.style.left = `${Math.max(EDGE, Math.min(anchor.left, window.innerWidth - r.width - EDGE))}px`
    el.dataset.side = top === below ? 'below' : 'above'
  }, [anchor])

  const editorRef = useRef(editor)
  useLayoutEffect(() => {
    editorRef.current = editor
  })

  useEffect(() => {
    const buttons = () => [...(ref.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])]
    function onPointerDown(e: PointerEvent) {
      if (!ref.current?.contains(e.target as Node)) onClose()
    }
    function onKeyDown(e: KeyboardEvent) {
      const inside = ref.current?.contains(document.activeElement) ?? false
      const action = reminderKeyAction(e, {
        editor: editorRef.current.hasFocus(),
        inside,
        onFirstButton: inside && document.activeElement === buttons()[0],
      })
      if (action === 'close' || action === 'closeToEditor') {
        if (action === 'closeToEditor') editorRef.current.restoreFocus()
        onClose()
      } else if (action === 'enterPopover') {
        e.preventDefault()
        buttons()[0]?.focus()
      } else if (action === 'backToEditor') {
        e.preventDefault()
        editorRef.current.restoreFocus()
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    window.addEventListener('resize', onClose)
    window.addEventListener('scroll', onClose, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('resize', onClose)
      window.removeEventListener('scroll', onClose, true)
    }
  }, [onClose])

  return (
    <ReminderPopoverView
      ref={ref}
      reminder={reminder}
      colors={colors}
      onOpenNote={onOpenNote}
      onDismiss={onDismiss}
      style={{ left: anchor.left, top: anchor.bottom + GAP }}
    />
  )
}
