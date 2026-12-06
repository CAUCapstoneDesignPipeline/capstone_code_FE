import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from 'react'
import type { Topic } from '../api'
import {
  flattenTopics,
  indentDepth,
  parentPathName,
  topicChildren,
  topicPathName,
} from '../lib/topicTree'
import { usePopover } from '../lib/usePopover'
import { useTopicColorKeys } from '../lib/useTopicColorKeys'
import menuStyles from './ContextMenu.module.css'
import { Icon } from './Icon'
import { TopicMark } from './TopicMark'
import styles from './TopicSelect.module.css'

interface Props {
  /** 주제 목록. 받는 중이면 undefined (버튼을 막는다) */
  topics: Topic[] | undefined
  /** 고른 주제. null이면 미분류 */
  value: string | null
  /** name은 고른 주제의 "상위 › 하위" 경로 (최상위 주제·미분류는 이름만) */
  onChange: (topicId: string | null, name: string) => void
  /** 펼친 목록 위의 제목 (예: "주제로 옮기기") */
  header: string
  /** 여는 버튼의 스크린 리더 이름. 현재 주제 이름을 받아 만든다 */
  triggerLabel: (currentName: string) => string
  disabled?: boolean
  /** 고를 수 없는 노트의 현재 주제 표시. 목록이 열리지 않으므로 펼침 화살표를 두지 않는다 */
  fixed?: boolean
}

/**
 * Figma DropdownTrigger + Dropdown: 주제 이름과 아이콘을 누르면 주제 목록이 열린다. 맨 아래는 미분류.
 * 하위 주제는 부모 바로 아래에 한 단계씩 들여 써 보이고, 이름 뒤에 부모 경로("네트워크 › 전송 계층")를 흐리게 붙여
 * 같은 이름의 하위 주제를 구분한다. 고른 주제는 버튼에 "상위 › 하위" 경로로 보인다 (BE #141, FE #66).
 * 고르면 onChange만 부른다 (옮기기·가져오기 같은 동작은 쓰는 쪽이 정한다).
 */
export function TopicSelect({
  topics,
  value,
  onChange,
  header,
  triggerLabel,
  disabled,
  fixed,
}: Props) {
  const { open, setOpen, rootRef, triggerRef } = usePopover<HTMLDivElement, HTMLButtonElement>()
  const currentName = value === null ? '미분류' : (topics?.find((t) => t.id === value)?.name ?? '')
  const currentPath =
    value === null || !topics ? currentName : topicPathName(topics, value) || currentName
  const ordered = useMemo(() => (topics ? flattenTopics(topicChildren(topics)) : []), [topics])
  // 사이드바와 같은 색 (서버 colorSlot). 하위 주제는 최상위 주제의 색이다 (주제색·라벨 설계서 4장)
  const colors = useTopicColorKeys(topics)
  const dropdownRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const { style, listStyle } = useDropdownPlace(open, triggerRef, dropdownRef, listRef)
  const mark = (topicId: string | null) =>
    topicId === null ? (
      <Icon name="unassigned" />
    ) : (
      <TopicMark colorKey={colors?.get(topicId) ?? 'topic-other'} />
    )

  function choose(topicId: string | null, name: string) {
    setOpen(false)
    triggerRef.current?.focus()
    onChange(topicId, name)
  }

  // 대화 상자 안에서 Esc는 목록만 닫는다 (대화 상자까지 닫히지 않게).
  function onKeyDown(e: KeyboardEvent) {
    if (open && e.key === 'Escape') e.preventDefault()
  }

  function option(topicId: string | null, name: string, depth = 0) {
    const selected = topicId === value
    const parents = topicId !== null && topics ? parentPathName(topics, topicId) : ''
    const indent = indentDepth(depth)
    return (
      <li key={topicId ?? 'none'} role="none">
        <button
          type="button"
          role="option"
          aria-selected={selected}
          className={styles.option}
          style={
            indent > 0
              ? { paddingLeft: `calc(var(--space-8) + ${indent} * var(--space-16))` }
              : undefined
          }
          title={parents ? `${parents} › ${name}` : name}
          // 같은 이름의 하위 주제가 있어도 알 수 있게 경로를 넘긴다 (옮긴 뒤 안내 등)
          onClick={() => choose(topicId, parents ? `${parents} › ${name}` : name)}
        >
          {mark(topicId)}
          <span className={menuStyles.itemLabel}>
            {name}
            {parents && <span className={styles.optionPath}> · {parents}</span>}
          </span>
          {selected && <Icon name="check" />}
        </button>
      </li>
    )
  }

  return (
    <div className={styles.dropdownRoot} ref={rootRef} onKeyDown={onKeyDown}>
      <button
        ref={triggerRef}
        type="button"
        className={styles.dropdownTrigger}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={triggerLabel(currentPath)}
        title={currentPath}
        disabled={disabled || !topics}
        onClick={() => setOpen((v) => !v)}
      >
        {mark(value)}
        <span className={styles.triggerLabel}>{currentPath}</span>
        {!fixed && <Icon name="chevron-down" />}
      </button>
      {open && topics && (
        <div ref={dropdownRef} className={styles.dropdown} style={style}>
          <p className={styles.dropdownHeader}>{header}</p>
          <ul
            ref={listRef}
            role="listbox"
            aria-label={header}
            className={styles.optionList}
            style={listStyle}
          >
            {ordered.map(({ topic: t, depth }) => option(t.id, t.name, depth))}
            <li role="separator" className={styles.dropdownDivider} />
            {option(null, '미분류')}
          </ul>
        </div>
      )}
    </div>
  )
}

/** 목록과 화면 가장자리, 단추와 목록 사이 (px) */
const EDGE = 8
const GAP = 2
/** 목록이 아무리 길어도 이보다 높이 펴지 않는다 (px) */
const LIST_MAX = 320

interface Place {
  left: number
  top: number | null
  bottom: number | null
  listMax: number
}

/**
 * 목록의 자리 (#150). 대화 상자(<dialog>는 스크롤 영역이다) 안에서도 잘리지 않게 화면 기준(fixed)으로 띄운다.
 * 아래 공간에 다 들어가면 아래로, 아니면 위·아래 중 넓은 쪽으로 펴고 그 공간만큼 줄여 안에서 스크롤한다.
 * 줄인 높이는 줄 단위로 맞춰 마지막 줄이 중간에서 끊기지 않게 한다. 열린 동안 화면 크기·스크롤이 바뀌면 다시 잰다
 */
function useDropdownPlace(
  open: boolean,
  triggerRef: RefObject<HTMLButtonElement | null>,
  dropdownRef: RefObject<HTMLDivElement | null>,
  listRef: RefObject<HTMLUListElement | null>,
) {
  const [place, setPlace] = useState<Place | null>(null)

  useLayoutEffect(() => {
    if (!open) return
    const update = () => {
      const trigger = triggerRef.current?.getBoundingClientRect()
      const dropdown = dropdownRef.current
      const list = listRef.current
      if (!trigger || !dropdown || !list) return
      // 목록 밖의 높이 (제목, 안쪽 여백, 테두리)
      const chrome = dropdown.offsetHeight - list.offsetHeight
      const natural = Math.min(LIST_MAX, list.scrollHeight)
      const below = window.innerHeight - trigger.bottom - GAP - EDGE - chrome
      const above = trigger.top - GAP - EDGE - chrome
      const down = below >= natural || below >= above
      const room = Math.min(natural, down ? below : above)
      const left = Math.max(
        EDGE,
        Math.min(trigger.left, window.innerWidth - dropdown.offsetWidth - EDGE),
      )
      setPlace({
        left,
        top: down ? trigger.bottom + GAP : null,
        bottom: down ? null : window.innerHeight - trigger.top + GAP,
        listMax: wholeRows(list, room),
      })
    }
    update()
    window.addEventListener('resize', update)
    // 대화 상자나 편집기가 스크롤되면 단추를 따라간다
    window.addEventListener('scroll', update, true)
    // 대화 상자가 열리며 움직이는 동안 잰 자리는 틀린다. 움직임이 끝나면 다시 잰다
    window.addEventListener('animationend', update, true)
    window.addEventListener('transitionend', update, true)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
      window.removeEventListener('animationend', update, true)
      window.removeEventListener('transitionend', update, true)
    }
  }, [open, triggerRef, dropdownRef, listRef])

  return {
    // 자리를 재기 전 한 번은 보이지 않게 그려 크기만 잰다. 다시 열면 그리기 전에(layout effect) 새로 잰다
    style: place
      ? {
          left: place.left,
          top: place.top ?? undefined,
          bottom: place.bottom ?? undefined,
        }
      : { visibility: 'hidden' as const },
    listStyle: place ? { maxHeight: place.listMax } : undefined,
  }
}

/** room 안에 통째로 들어가는 줄까지의 높이. 한 줄도 안 들어가면 첫 줄 높이 */
function wholeRows(list: HTMLElement, room: number): number {
  if (list.scrollHeight <= room) return list.scrollHeight
  let fit = 0
  for (const child of Array.from(list.children) as HTMLElement[]) {
    const end = child.offsetTop - list.offsetTop + child.offsetHeight
    if (end > room) break
    fit = end
  }
  const first = (list.children[0] as HTMLElement | undefined)?.offsetHeight ?? room
  return Math.max(fit, first)
}
