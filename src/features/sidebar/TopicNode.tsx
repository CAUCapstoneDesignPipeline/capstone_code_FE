import { useCallback, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react'
import type { Topic } from '../../api'
import { CandidateCountBadge, CountBadge, MissingBadge } from '../../components/Badge'
import { ContextMenu } from '../../components/ContextMenu'
import { Icon } from '../../components/Icon'
import { TopicMark } from '../../components/TopicMark'
import { useNotesIn, useRenameTopic } from '../../data/queries'
import type { TopicColorKey } from '../../lib/topicColors'
import { indentDepth } from '../../lib/topicTree'
import { hasNoteDrag, readNoteDrag, setNoteDrag, type NoteDrag } from './noteDrag'
import styles from './Sidebar.module.css'
import { TopicColorPicker } from './TopicColorPicker'
import { TopicNameForm } from './TopicNameForm'

interface Props {
  /** null이면 미분류 (메뉴 없음) */
  topic: Topic | null
  label: string
  /** 주제 표식의 색. 하위 주제는 최상위 주제의 색, 25번째부터는 기타 (미분류는 쓰지 않는다) */
  colorKey?: TopicColorKey
  count: number
  expanded: boolean
  /** 꺾쇠: 접고 펴기만 한다 (가운데 화면은 그대로) */
  onToggle: () => void
  /** 이름: 가운데에 이 주제의 화면을 연다 (주제색·라벨 설계서 9장). 미분류는 없다 */
  onOpen?: () => void
  /** 가운데에 이 주제의 화면이 열려 있다 (줄을 선택 상태로) */
  open?: boolean
  /** 트리 깊이. 최상위·미분류는 0 (하위 주제마다 한 단계씩 들여 쓴다, W3-22·W3-23 사이드바) */
  depth: number
  /** 툴팁에 보일 전체 경로 ("네트워크 › 전송 계층"). 잘린 이름과 깊은 주제를 확인할 수 있게 한다 (FE #66) */
  fullName?: string
  /** 바로 아래 하위 주제 줄 (노트보다 먼저 보인다). 하위 주제 입력칸도 여기 들어온다 */
  childTopics?: ReactNode
  /** 같은 부모 안에서 위·아래로 옮길 수 없으면 undefined */
  onMoveUp?: () => void
  onMoveDown?: () => void
  /** 하위 주제 입력칸을 띄운다 */
  onAddChild?: () => void
  /** 다른 주제 아래로 옮기기 대화 상자를 연다 */
  onMoveTo?: () => void
  onDelete?: () => void
  /** 노트를 이 주제에 놓았을 때 */
  onDropNote: (drag: NoteDrag) => void
  selectedNoteId: string | null
  onSelectNote: (noteId: string) => void
  /** 색 바꾸기 (최상위 주제만). 지금 칸, 칸마다 쓰는 다른 주제 이름, 고른 칸을 받는다 */
  colorChoice?: {
    current: number | null
    usedBy: ReadonlyMap<number, readonly string[]>
    onPick: (slot: number) => void
  }
  /** 색 고르기 창에 수강 학기 입력을 함께 보인다 (최상위 주제이고 알림이 켜진 계정만, canEditTopicTerm) */
  termEditable?: boolean
  /** 이 주제와 하위 주제의 노트가 근거인 답 대기 추천 수. 접혀 있을 때만 줄에 보인다 (design.md 발견) */
  waiting?: number
  /** 노트 id → 그 노트가 근거인 답 대기 추천 수 (노트 줄의 candidate-count 배지) */
  waitingByNote?: ReadonlyMap<string, number>
}

/**
 * Figma TreeItem: topic(화살표 + 주제 표식 + 이름 + 노트 수), unassigned-group(미분류).
 * 주제 메뉴는 우클릭(또는 키보드 메뉴 키)으로 연다 (W1-04). 메뉴가 열린 줄은 selected.
 */
export function TopicNode(props: Props) {
  const { topic, label, count, expanded, onToggle, depth } = props
  // 하위 주제마다 들여 쓰되 MAX_INDENT_DEPTH에서 멈춘다 (CSS --depth, Sidebar.module.css, FE #66)
  const indent = { '--depth': indentDepth(depth) } as CSSProperties
  const [renaming, setRenaming] = useState(false)
  const [dropActive, setDropActive] = useState(false)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const closeMenu = useCallback(() => setMenu(null), [])
  // 색 고르기는 메뉴의 "색 바꾸기" 줄 오른쪽에 띄운다 (Figma TC-03)
  const [picker, setPicker] = useState<{ x: number; y: number } | null>(null)
  const closePicker = useCallback(() => setPicker(null), [])
  const rename = useRenameTopic()

  return (
    <li
      className={dropActive ? styles.dropTarget : undefined}
      style={indent}
      data-topic-node=""
      onDragOver={(e) => {
        if (!hasNoteDrag(e.dataTransfer)) return
        // 하위 주제 위에서는 그 하위 주제만 놓을 곳이 된다
        e.stopPropagation()
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        if (!dropActive) setDropActive(true)
      }}
      onDragLeave={(e) => {
        // 안쪽 요소로 옮겨 갈 때도 dragleave가 오므로 바깥으로 나가거나 하위 주제 줄로 들어갔을 때만 끈다.
        const to = e.relatedTarget as Element | null
        const inside = e.currentTarget.contains(to)
        const node = to instanceof Element ? to.closest('li[data-topic-node]') : null
        if (!inside || node !== e.currentTarget) setDropActive(false)
      }}
      onDrop={(e) => {
        // 하위 주제에 놓으면 그 주제만 받는다 (위 주제까지 옮기지 않게)
        e.stopPropagation()
        setDropActive(false)
        const drag = readNoteDrag(e.dataTransfer)
        if (!drag) return
        e.preventDefault()
        props.onDropNote(drag)
      }}
    >
      {renaming && topic ? (
        <TopicNameForm
          className={styles.renameForm}
          icon="topic"
          initialName={topic.name}
          placeholder="주제 이름"
          hint="Enter로 저장 · Esc로 취소"
          onSubmit={(name) => rename.mutateAsync({ topicId: topic.id, name })}
          onDone={() => setRenaming(false)}
        />
      ) : (
        <TopicRow
          topic={topic}
          label={label}
          title={props.fullName ?? label}
          selected={menu !== null || props.open === true}
          current={props.open === true}
          expanded={expanded}
          onToggle={onToggle}
          onOpen={props.onOpen}
          onMenu={(e) => {
            if (!topic) return
            e.preventDefault()
            // 키보드 메뉴 키로 열면 좌표가 0이라 줄 아래에 띄운다.
            const rect = e.currentTarget.getBoundingClientRect()
            const fromKeyboard = e.clientX === 0 && e.clientY === 0
            setMenu(
              fromKeyboard ? { x: rect.left + 24, y: rect.bottom } : { x: e.clientX, y: e.clientY },
            )
          }}
        >
          {topic ? (
            <TopicMark colorKey={props.colorKey ?? 'topic-other'} />
          ) : (
            <Icon name="unassigned" />
          )}
          <span className={styles.label}>{label}</span>
          <CountBadge count={count} />
          {/* 펼치면 노트 줄마다 보이므로 접혀 있을 때만 합계를 함께 보인다 */}
          {!expanded && (props.waiting ?? 0) > 0 && <CandidateCountBadge count={props.waiting!} />}
        </TopicRow>
      )}
      {menu && topic && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          label={`${label} 메뉴`}
          onClose={closeMenu}
          items={[
            { label: '이름 변경', icon: 'pencil', onSelect: () => setRenaming(true) },
            ...(props.colorChoice
              ? [
                  {
                    label: '색 바꾸기',
                    icon: 'topic' as const,
                    iconNode: <TopicMark colorKey={props.colorKey ?? 'topic-other'} size="sm" />,
                    // 메뉴 폭 200 + 4, 두 번째 줄 높이에 맞춘다
                    onSelect: () => setPicker({ x: menu.x + 204, y: menu.y + 4 + 28 - 8 }),
                  },
                ]
              : []),
            {
              label: '하위 주제 만들기',
              icon: 'plus',
              onSelect: () => props.onAddChild?.(),
              disabled: !props.onAddChild,
            },
            {
              label: '다른 주제로 이동',
              icon: 'topic',
              onSelect: () => props.onMoveTo?.(),
              disabled: !props.onMoveTo,
            },
            {
              label: '위로 이동',
              icon: 'arrow-up',
              onSelect: () => props.onMoveUp?.(),
              disabled: !props.onMoveUp,
            },
            {
              label: '아래로 이동',
              icon: 'arrow-down',
              onSelect: () => props.onMoveDown?.(),
              disabled: !props.onMoveDown,
            },
            {
              label: '삭제',
              icon: 'trash',
              onSelect: () => props.onDelete?.(),
              dividerBefore: true,
            },
          ]}
        />
      )}
      {picker && topic && props.colorChoice && (
        <TopicColorPicker
          x={picker.x}
          y={picker.y}
          topicName={label}
          current={props.colorChoice.current}
          usedBy={props.colorChoice.usedBy}
          onPick={props.colorChoice.onPick}
          onClose={closePicker}
          termTopic={props.termEditable ? topic : undefined}
        />
      )}
      {expanded && props.childTopics}
      {expanded && (
        <NoteList
          hasChildTopics={props.childTopics != null}
          topicId={topic?.id ?? null}
          selectedNoteId={props.selectedNoteId}
          onSelectNote={props.onSelectNote}
          waitingByNote={props.waitingByNote}
        />
      )}
    </li>
  )
}

/**
 * 주제 줄 (주제색·라벨 설계서 9장, Figma TC-09). 꺾쇠와 이름이 따로 초점을 받는다.
 * 꺾쇠는 접고 펴기만 하고(aria-expanded는 여기에), 이름은 주제 화면을 연다. 미분류는 이름도 접고 펴기만 한다.
 * 우클릭(또는 메뉴 키)은 줄 어디서나 주제 메뉴를 연다
 */
function TopicRow({
  topic,
  label,
  title,
  selected,
  current,
  expanded,
  onToggle,
  onOpen,
  onMenu,
  children,
}: {
  topic: Topic | null
  label: string
  title: string
  selected: boolean
  /** 이 주제의 화면이 열려 있다 */
  current: boolean
  expanded: boolean
  onToggle: () => void
  onOpen?: () => void
  onMenu: (e: MouseEvent<HTMLElement>) => void
  children: ReactNode
}) {
  const chevron = (
    <Icon
      name="chevron-right"
      className={expanded ? `${styles.chevron} ${styles.chevronOpen}` : styles.chevron}
    />
  )
  if (!topic || !onOpen)
    return (
      <button
        type="button"
        className={selected ? `${styles.item} ${styles.selected}` : styles.item}
        aria-expanded={expanded}
        aria-haspopup={topic ? 'menu' : undefined}
        title={title}
        onClick={onToggle}
        onContextMenu={onMenu}
      >
        {chevron}
        {children}
      </button>
    )
  return (
    <div
      className={selected ? `${styles.item} ${styles.selected}` : styles.item}
      onContextMenu={onMenu}
    >
      <button
        type="button"
        className={styles.chevronButton}
        aria-expanded={expanded}
        aria-label={`${label} 노트 목록`}
        onClick={onToggle}
      >
        {chevron}
      </button>
      <button
        type="button"
        className={styles.nameButton}
        aria-haspopup="menu"
        aria-current={current ? 'page' : undefined}
        title={title}
        onClick={onOpen}
      >
        {children}
      </button>
    </div>
  )
}

interface NoteListProps {
  /** 하위 주제가 보이면 노트가 없어도 "노트 없음"을 띄우지 않는다 */
  hasChildTopics: boolean
  topicId: string | null
  selectedNoteId: string | null
  onSelectNote: (noteId: string) => void
  waitingByNote?: ReadonlyMap<string, number>
}

/** Figma TreeItem Kind=note: 24px 들여쓰기 + 노트 아이콘 (+ 답 대기 추천 수) */
function NoteList({
  hasChildTopics,
  topicId,
  selectedNoteId,
  onSelectNote,
  waitingByNote,
}: NoteListProps) {
  const notes = useNotesIn(topicId)

  if (notes.isPending) return <p className={styles.notesStatus}>불러오는 중…</p>
  if (notes.isError) return <p className={styles.notesStatus}>{notes.error.message}</p>
  if (notes.data.length === 0)
    return hasChildTopics ? null : <p className={styles.notesStatus}>노트 없음</p>

  return (
    <ul className={styles.list}>
      {notes.data.map((n) => (
        <li key={n.id}>
          <button
            type="button"
            className={styles.note}
            aria-current={n.id === selectedNoteId}
            onClick={() => onSelectNote(n.id)}
            // 폴더에서 읽어 온 노트는 옮길 수 없어 끌지 않는다 (docs #63, 409 NOTE_READ_ONLY)
            title={n.readOnly ? `${n.title} · 폴더에서 읽어 온 노트` : n.title}
            draggable={!n.readOnly}
            onDragStart={(e) => {
              setNoteDrag(e.dataTransfer, { noteId: n.id, fromTopicId: topicId })
              e.dataTransfer.effectAllowed = 'move'
            }}
          >
            <Icon name="note" />
            <span className={styles.label}>{n.title}</span>
            {n.externalMissing && <MissingBadge />}
            {(waitingByNote?.get(n.id) ?? 0) > 0 && (
              <CandidateCountBadge count={waitingByNote!.get(n.id)!} />
            )}
          </button>
        </li>
      ))}
    </ul>
  )
}
