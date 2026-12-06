import { EditorState, StateEffect } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, type Ref } from 'react'
import { editorExtensions, findCompartment } from './editorExtensions'
import {
  locateEvidence,
  setEvidenceHighlight,
  type EvidenceLocation,
  type EvidenceSpanLike,
} from './evidenceHighlight'
import { createFindPanel } from './findPanelHost'
import {
  closeFind,
  findOpen,
  findPanelHasFocus,
  findSnapshot,
  inNoteFind,
  openFindWithQuery,
  restoreFind,
  type FindSnapshot,
} from './inNoteFind'
import { insertionAt } from '../../lib/insertedKnowledge'
import styles from './MarkdownEditor.module.css'
import {
  locateReminders,
  reminderMarks,
  removeReminderMark,
  setReminderMarks,
  type ReminderAnchor,
  type ReminderMark,
  type ReminderMarkInput,
} from './reminderMarks'
import {
  blockBefore,
  blockBoundaries,
  insertedRecommendation,
  setInsertIndicator,
} from './recommendDrop'

/** 노트 안에서 찾기 확장 (편집기마다 같은 것을 쓴다) */
const findExtension = inNoteFind(createFindPanel)

export interface MarkdownEditorHandle {
  focus: () => void
  /**
   * 근거 문장을 강조하고 그 자리로 스크롤한다. null이면 강조를 지운다. 찾은 결과를 돌려준다.
   * docVersion(지금 노트의 저장된 version)이 근거의 noteVersion과 다르면 강조하지 않는다 (outdated).
   */
  showEvidence: (
    evidence: EvidenceSpanLike | null,
    docVersion?: number,
  ) => EvidenceLocation['kind'] | null
  /** 블록 사이 자리 (추천 카드를 넣을 수 있는 곳, Issue #43) */
  boundaries: () => number[]
  /** 자리 앞 블록의 첫 줄. 맨 앞이면 null */
  describeBoundary: (pos: number) => string | null
  /** "여기에 넣기" 선을 보이거나 지운다(null). scroll이면 그 자리를 화면 가운데로 */
  showInsertIndicator: (pos: number | null, scroll?: boolean) => void
  /** 블록 사이 자리에 마크다운 블록을 넣는다. onChange는 inserted로 불린다 */
  insertBlock: (pos: number, markdown: string) => void
  /**
   * 전에 배운 내용 표시를 지금 본문에서 찾아 다시 그린다 (reminderMarks.ts의 위치 규칙).
   * noteVersion은 알림 위치가 기준으로 삼은 version, docVersion은 지금 노트의 저장된 version이다.
   * 그릴 것도 그린 것도 없으면 편집기를 건드리지 않는다
   */
  showReminders: (
    items: readonly ReminderMarkInput[],
    noteVersion: number | null,
    docVersion: number | undefined,
  ) => void
  /** 표시 하나를 지운다 */
  hideReminder: (keywordKey: string) => void
  /** 편집기에 포커스가 있는지 */
  hasFocus: () => boolean
  /** 커서를 옮기지 않고 편집기에 포커스를 돌려준다 */
  restoreFocus: () => void
  /**
   * 노트 안에서 찾기 창을 그 검색어로 열고 문서 처음부터 첫 일치로 이동한다 (사이드바 검색 결과와 잇기, FE #171).
   * 창에 검색어가 채워져 Enter로 다음 일치로 넘어갈 수 있다. 대소문자는 구분하지 않는다 (서버 검색과 같다).
   * 일치가 있으면 true. 본문에 일치가 없으면(제목만 일치) 창을 열지 않고 false.
   * 찾기가 꺼져 있으면(findEnabled가 아님) 아무것도 하지 않고 false
   */
  openFind: (query: string) => boolean
}

interface Props {
  /** 처음 보여줄 원문. 이후 바뀌어도 반영하지 않는다 (바꾸려면 key로 새로 만든다). */
  initialValue: string
  /** inserted: 추천 카드를 넣은 변경이다 (사용자의 입력이 아니다) */
  onChange: (value: string, inserted: boolean) => void
  /** 추천 카드를 본문에 놓았을 때 (추천 id, 블록 사이 자리) */
  onRecommendationDrop?: (recommendationId: string, pos: number) => void
  /** 끌고 있는 추천 카드를 이 편집기에 놓을 수 있는지. 없으면 놓을 수 없다 */
  acceptsRecommendationDrop?: () => boolean
  /** 노트 링크(`capsnote:note/<id>`)를 ⌘/Ctrl+클릭했을 때. 없으면 노트 링크는 열리지 않는다 */
  onOpenNote?: (noteId: string) => void
  /** 전에 배운 내용 표시를 눌렀을 때 */
  onOpenReminder?: (mark: ReminderMark, anchor: ReminderAnchor) => void
  placeholder: string
  ariaLabel: string
  autoFocus?: boolean
  /** 읽기 전용(연결된 노트). 고를 수 있고 복사할 수 있지만 입력·붙여넣기·체크 상자 바꾸기는 받지 않는다. 처음 값만 쓴다 */
  readOnly?: boolean
  /**
   * 노트 안에서 찾기(기능 플래그 inNoteFindEnabled, FE #171). true가 아니면 찾기 확장과 단축키를 넣지 않아
   * Ctrl+F/⌘F가 지금처럼 브라우저의 찾기를 연다. 편집기를 만든 뒤 바뀌어도 반영한다
   */
  findEnabled?: boolean
  /**
   * 편집기를 다시 만들 때(부모가 key를 바꿈) 찾기 창을 이어 열 자리. 부모가 가진다. 편집기가 없어질 때 열린 찾기 창을
   * 적어 두고(닫혀 있으면 비운다), 새로 만든 편집기가 그것으로 창을 다시 연다. 처음 값만 쓴다
   */
  findCarry?: { current: FindSnapshot | null }
  ref?: Ref<MarkdownEditorHandle>
}

/** 마크다운 원문 편집기 (CodeMirror 6 + Live Preview, Figma W1-06) */
export function MarkdownEditor(props: Props) {
  const hostRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const onChangeRef = useRef(props.onChange)
  const onDropRef = useRef(props.onRecommendationDrop)
  const acceptsDropRef = useRef(props.acceptsRecommendationDrop)
  const openNoteRef = useRef(props.onOpenNote)
  const openReminderRef = useRef(props.onOpenReminder)
  useLayoutEffect(() => {
    onChangeRef.current = props.onChange
    onDropRef.current = props.onRecommendationDrop
    acceptsDropRef.current = props.acceptsRecommendationDrop
    openNoteRef.current = props.onOpenNote
    openReminderRef.current = props.onOpenReminder
  })

  useImperativeHandle(props.ref, () => ({
    focus: () => {
      const view = viewRef.current
      if (!view) return
      view.focus()
      view.dispatch({ selection: { anchor: 0 } })
    },
    showEvidence: (evidence, docVersion) => {
      const view = viewRef.current
      if (!view) return null
      if (!evidence) {
        view.dispatch({ effects: setEvidenceHighlight.of(null) })
        return null
      }
      const at = locateEvidence(view.state.doc.toString(), evidence, docVersion)
      // 찾은 위치가 없으면(missing·outdated) 강조를 지운다
      if (!('from' in at)) {
        view.dispatch({ effects: setEvidenceHighlight.of(null) })
      } else {
        view.dispatch({
          effects: [
            setEvidenceHighlight.of({ from: at.from, to: at.to }),
            EditorView.scrollIntoView(at.from, { y: 'center' }),
          ],
        })
      }
      return at.kind
    },
    boundaries: () => (viewRef.current ? blockBoundaries(viewRef.current.state) : []),
    describeBoundary: (pos) => (viewRef.current ? blockBefore(viewRef.current.state, pos) : null),
    showInsertIndicator: (pos, scroll) => {
      const view = viewRef.current
      if (!view) return
      view.dispatch({
        effects: [
          setInsertIndicator.of(pos),
          ...(pos !== null && scroll ? [EditorView.scrollIntoView(pos, { y: 'center' })] : []),
        ],
      })
    },
    insertBlock: (pos, markdown) => {
      const view = viewRef.current
      if (!view) return
      const change = insertionAt(view.state.doc.toString(), pos, markdown)
      view.dispatch({
        changes: change,
        // 넣은 블록이 보이게 스크롤한다. 커서는 옮기지 않는다
        effects: [
          setInsertIndicator.of(null),
          EditorView.scrollIntoView(change.from, { y: 'nearest' }),
        ],
        annotations: insertedRecommendation.of(true),
      })
    },
    showReminders: (items, noteVersion, docVersion) => {
      const view = viewRef.current
      if (!view) return
      if (items.length === 0 && reminderMarks(view.state).length === 0) return
      const marks = locateReminders(view.state, items, noteVersion, docVersion)
      view.dispatch({ effects: setReminderMarks.of(marks) })
    },
    hideReminder: (keywordKey) => {
      viewRef.current?.dispatch({ effects: removeReminderMark.of(keywordKey) })
    },
    hasFocus: () => viewRef.current?.hasFocus ?? false,
    restoreFocus: () => viewRef.current?.focus(),
    openFind: (query) => {
      const view = viewRef.current
      if (!view || findCompartment.get(view.state) !== findExtension) return false
      return openFindWithQuery(view, query)
    },
  }))

  // 처음 한 번만 만든다. 원문을 바꿔야 하면(다른 곳의 내용 불러오기) 부모가 key를 바꿔 새로 만든다.
  const {
    initialValue,
    placeholder: text,
    ariaLabel,
    autoFocus,
    readOnly = false,
    findCarry,
  } = props
  const findEnabled = props.findEnabled === true
  const findEnabledAtStart = useRef(findEnabled)
  useEffect(() => {
    const view = new EditorView({
      parent: hostRef.current!,
      state: EditorState.create({
        doc: initialValue,
        extensions: editorExtensions({
          placeholder: text,
          ariaLabel,
          readOnly,
          onChange: (value, inserted) => onChangeRef.current(value, inserted),
          onOpenNote: (noteId) => openNoteRef.current?.(noteId),
          onOpenReminder: (mark, anchor) => openReminderRef.current?.(mark, anchor),
          onDrop: (id, pos) => onDropRef.current?.(id, pos),
          acceptsDrop: () => acceptsDropRef.current?.() ?? false,
          find: findEnabledAtStart.current ? findExtension : undefined,
        }),
      }),
    })
    viewRef.current = view
    if (autoFocus) view.focus()
    const carried = findCarry?.current
    if (carried && findCompartment.get(view.state) === findExtension) restoreFind(view, carried)
    return () => {
      if (findCarry) {
        // 이어 연 창이 아직 입력칸으로 초점을 옮기기 전에 다시 만들어지면(개발 모드 StrictMode) 초점을 잃은 채라
        // 이어 연 때의 뜻을 그대로 넘긴다. 사용자가 다른 곳으로 초점을 옮겼으면 넘기지 않는다
        const lost = document.activeElement === null || document.activeElement === document.body
        const focused = panelFocusAtUnmount.current || (carried?.focused === true && lost)
        findCarry.current = findSnapshot(view.state, focused)
      }
      view.destroy()
      viewRef.current = null
    }
    // 처음 값만 쓴다 (위 설명)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 없어질 때 찾기 창 안에 초점이 있었는지. 화면에서 떼기 전에 봐야 해서(떼면 초점이 body로 간다) 레이아웃 효과의 정리에서 적는다
  const panelFocusAtUnmount = useRef(false)
  useLayoutEffect(
    () => () => {
      const view = viewRef.current
      panelFocusAtUnmount.current = view !== null && findPanelHasFocus(view)
    },
    [],
  )

  // 만든 뒤 플래그가 바뀌면 찾기 칸만 넣거나 비운다. 처음부터 꺼져 있던 편집기는 켜질 때까지 칸 자체가 없다
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    const installed = findCompartment.get(view.state)
    if (findEnabled) {
      if (installed === undefined) {
        view.dispatch({ effects: StateEffect.appendConfig.of(findCompartment.of(findExtension)) })
      } else if (installed !== findExtension) {
        view.dispatch({ effects: findCompartment.reconfigure(findExtension) })
      }
    } else if (installed === findExtension) {
      if (findOpen(view.state)) closeFind(view)
      view.dispatch({ effects: findCompartment.reconfigure([]) })
    }
  }, [findEnabled])

  return <div ref={hostRef} className={styles.editor} />
}
