import type { EditorState, Text } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Button, IconButton } from '../../components/Button'
import { Icon } from '../../components/Icon'
import styles from './FindPanel.module.css'
import {
  COUNT_DELAY_MS,
  CompositionGate,
  applyQuerySpec,
  closeFind,
  countLabel,
  countMatches,
  findFocusOnOpen,
  getFindQuery,
  makeQuery,
  matchIndex,
  panelKeyAction,
  queryValid,
  replaceAllSpec,
  replaceOneSpec,
  sameQuery,
  stepSpec,
  type MatchCount,
} from './inNoteFind'

interface Props {
  view: EditorView
  /** 지금 편집기 상태. 편집기가 바뀔 때마다 새로 받는다 */
  state: EditorState
}

/** 한글 조합 중의 키 (Enter로 조합을 끝낼 때 다음 일치로 넘어가지 않게) */
const composingKey = (e: KeyboardEvent) => e.nativeEvent.isComposing || e.keyCode === 229

/** 센 결과와 그때의 문서·검색어 */
interface Counted {
  doc: Text
  search: string
  caseSensitive: boolean
  result: MatchCount
}

/**
 * 노트 안에서 찾기 창 (FE #171). 편집기 위쪽에 붙는다. 찾기·이전·다음·대소문자 구분·닫기, 그리고 읽기 전용이 아니면 바꾸기.
 * 찾기는 원문을 바꾸지 않는다. 바꾸기만 원문을 고치고 평소처럼 자동 저장된다
 */
export function FindPanel({ view, state }: Props) {
  const query = getFindQuery(state)
  const { search, caseSensitive } = query
  const valid = queryValid(query)
  const readOnly = state.readOnly
  const [gate] = useState(() => new CompositionGate())
  const [text, setText] = useState(search)
  const [seen, setSeen] = useState(query)
  const [replaceText, setReplaceText] = useState('')
  const [replaceOpen, setReplaceOpen] = useState(false)
  const [counted, setCounted] = useState<Counted>()
  const inputRef = useRef<HTMLInputElement>(null)

  // 밖에서 검색어가 바뀌면(고른 글로 다시 열기, 사이드바 검색과 잇기) 입력칸도 따라간다. 조합 중이면 두지 않는다
  if (!sameQuery(query, seen)) {
    setSeen(query)
    if (!gate.composing) setText(search)
  }

  // 처음 그릴 때 입력칸으로 초점을 옮긴다. 다시 만든 편집기에 이어 연 창은 초점이 원래 창 안에 있었을 때만 옮긴다
  // (사이드바 검색칸 등 다른 곳에 입력하던 초점을 빼앗지 않게)
  const [focusOnMount] = useState(() => findFocusOnOpen(state))
  useEffect(() => {
    if (!focusOnMount) return
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [focusOnMount])

  // 일치 수는 입력이 멈춘 뒤 센다 (긴 노트에서 입력이 끊기지 않게). 편집기에서 글자를 조합하는 중이면 미룬다
  const doc = state.doc
  useEffect(() => {
    if (search === '') return
    let timer = 0
    const run = () => {
      if (view.composing) {
        timer = window.setTimeout(run, COUNT_DELAY_MS)
        return
      }
      const now = view.state
      setCounted({
        doc: now.doc,
        search,
        caseSensitive,
        result: countMatches(now, { search, caseSensitive }),
      })
    }
    timer = window.setTimeout(run, COUNT_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [view, search, caseSensitive, doc])

  // 센 문서·검색어가 지금과 같을 때만 보인다. 편집이나 바꾸기 직후에는 다시 셀 때까지 비워 둔다
  // (옛 위치로 순번을 잘못 보이거나 화면 읽기가 두 번 읽지 않게)
  const fresh =
    valid &&
    counted !== undefined &&
    counted.doc === doc &&
    counted.search === search &&
    counted.caseSensitive === caseSensitive
  const label = fresh
    ? countLabel(counted.result, matchIndex(state, query, state.selection.main, counted.result))
    : ''
  const noMatch = fresh && counted.result.count === 0

  /** 검색어를 바꾸고 지금 자리부터 첫 일치로 간다. 바뀌지 않았으면 false */
  const apply = (value: string, nextCaseSensitive = caseSensitive) => {
    const next = makeQuery(value, nextCaseSensitive)
    if (sameQuery(next, getFindQuery(view.state))) return false
    view.dispatch(applyQuerySpec(view.state, next).spec)
    return true
  }

  const step = (dir: 1 | -1) => {
    const spec = stepSpec(view.state, getFindQuery(view.state), dir)
    if (spec) view.dispatch(spec)
  }

  const replaceOne = () => {
    const spec = replaceOneSpec(view.state, getFindQuery(view.state), replaceText)
    if (spec) view.dispatch(spec)
  }
  const replaceAll = () => {
    const spec = replaceAllSpec(view.state, getFindQuery(view.state), replaceText)
    if (spec) view.dispatch(spec)
  }

  const onFindKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (composingKey(e) || e.key !== 'Enter') return
    e.preventDefault()
    // 조합이 끝난 값이 아직 반영되지 않았으면 그 값의 첫 일치로 가고, 반영돼 있으면 다음·이전으로 간다
    if (!apply(e.currentTarget.value)) step(e.shiftKey ? -1 : 1)
  }

  const onReplaceKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (composingKey(e)) return
    if (e.key === 'Enter') {
      e.preventDefault()
      replaceOne()
    }
  }

  /** 창 어디서든(입력칸·버튼): Esc는 닫기, Mod+F는 찾기 입력칸 고르기, F3·Mod+G는 다음·이전 */
  const onPanelKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (composingKey(e)) return
    const action = panelKeyAction(e)
    if (!action) return
    e.preventDefault()
    if (action === 'close') {
      // 함께 떠 있는 다른 작은 창(전에 배운 내용 등, document에서 Esc를 듣는다)까지 닫히지 않게 여기서 멈춘다
      e.stopPropagation()
      closeFind(view)
    } else if (action === 'focus') {
      inputRef.current?.focus()
      inputRef.current?.select()
    } else {
      step(action === 'next' ? 1 : -1)
    }
  }

  const showReplace = replaceOpen && !readOnly

  return (
    <div
      className={styles.panel}
      role="search"
      aria-label="노트 안에서 찾기"
      onKeyDown={onPanelKeyDown}
    >
      <div className={styles.row}>
        {!readOnly && (
          <IconButton
            icon={replaceOpen ? 'chevron-down' : 'chevron-right'}
            label={replaceOpen ? '바꾸기 닫기' : '바꾸기 열기'}
            aria-expanded={replaceOpen}
            onClick={() => setReplaceOpen((v) => !v)}
          />
        )}
        <label className={styles.field}>
          <Icon name="search" className={styles.muted} />
          <input
            ref={inputRef}
            main-field="true"
            className={styles.input}
            value={text}
            placeholder="노트 안에서 찾기"
            aria-label="찾을 내용"
            spellCheck={false}
            onChange={(e) => {
              setText(e.target.value)
              const value = gate.input(e.target.value, (e.nativeEvent as InputEvent).isComposing)
              if (value !== null) apply(value)
            }}
            onCompositionStart={() => gate.start()}
            onCompositionEnd={(e) => apply(gate.end(e.currentTarget.value))}
            onKeyDown={onFindKeyDown}
          />
          <span className={styles.count} aria-live="polite">
            {label}
          </span>
        </label>
        <button
          type="button"
          className={styles.toggle}
          aria-pressed={caseSensitive}
          aria-label="대소문자 구분"
          title="대소문자 구분"
          onClick={() => apply(text, !caseSensitive)}
        >
          Aa
        </button>
        <IconButton
          icon="arrow-up"
          label="이전 일치 (Shift+Enter)"
          disabled={!valid}
          onClick={() => step(-1)}
        />
        <IconButton
          icon="arrow-down"
          label="다음 일치 (Enter)"
          disabled={!valid}
          onClick={() => step(1)}
        />
        <IconButton icon="close" label="찾기 닫기 (Esc)" onClick={() => closeFind(view)} />
      </div>
      {showReplace && (
        <div className={`${styles.row} ${styles.replaceRow}`}>
          <label className={styles.field}>
            <input
              className={styles.input}
              value={replaceText}
              placeholder="바꿀 내용"
              aria-label="바꿀 내용"
              spellCheck={false}
              onChange={(e) => setReplaceText(e.target.value)}
              onKeyDown={onReplaceKeyDown}
            />
          </label>
          <Button variant="ghost" disabled={!valid || noMatch} onClick={replaceOne}>
            바꾸기
          </Button>
          <Button variant="ghost" disabled={!valid || noMatch} onClick={replaceAll}>
            모두 바꾸기
          </Button>
        </div>
      )}
    </div>
  )
}
