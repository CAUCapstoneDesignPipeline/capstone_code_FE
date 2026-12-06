// 노트 안에서 찾기와 바꾸기 (FE #171, OCR 제안서 5.7절). 찾기 창의 상태(열림·검색어), 강조, 찾기·바꾸기 동작을 여기서 만들고
// 창은 FindPanel.tsx가 그린다. 일치는 모두 findMatcher.ts 하나로 정한다 (서버 검색과 같은 규칙).
// @codemirror/search는 쓰지 않는다: 그 일치기(SearchCursor)는 NFKD로 풀어 "하"가 "한"의 앞부분에 맞고, 기본 강조기를 끌 수 없다.
// 화면(EditorView) 없이 EditorState만으로 계산해 테스트할 수 있다.
//
// - 찾는 대상은 저장된 원문이다. 숨긴 Markdown 기호와 수식의 LaTeX까지 찾는다.
// - 찾기는 선택과 스크롤만 바꾸고 문서를 바꾸지 않는다(자동 저장이 돌지 않는다). 바꾸기만 원문을 고친다.
// - 지금 고른 일치는 revealRanges(editorFocus.ts)로 넣어, 그려진 수식·표·mermaid·접힌 링크 안이면 원문으로 펼쳐 보인다.
//   선택이 그 일치에서 벗어나거나(다른 곳을 누름, 입력, 되돌리기) 찾기 창을 닫으면 구간을 비워 다시 그린다. 닫을 때 초점은
//   편집기로 돌아가고, 그때 커서가 그려진 덩어리에 닿아 있으면 평소 편집처럼 그 덩어리는 원문이다 (커서가 나가면 다시 그린다).
import {
  EditorSelection,
  Facet,
  Prec,
  RangeSetBuilder,
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
  type TransactionSpec,
} from '@codemirror/state'
import {
  Decoration,
  EditorView,
  ViewPlugin,
  getPanel,
  keymap,
  showPanel,
  type Command,
  type DecorationSet,
  type Panel,
  type ViewUpdate,
} from '@codemirror/view'
import { revealRanges, type RevealRange } from './editorFocus'
import {
  COUNT_BUDGET_MS,
  COUNT_LIMIT,
  matchesIn,
  type FindQuery,
  type MatchCount,
  type MatchRange,
} from './findMatcher'

export { COUNT_BUDGET_MS, COUNT_LIMIT, type FindQuery, type MatchCount, type MatchRange }

/** 입력이 멈춘 뒤 일치를 세기까지 (ms) */
export const COUNT_DELAY_MS = 120

/** 검색어·바꿀 말을 원문과 같은 NFC로 맞춘다 (자모가 풀린 한글도 찾게) */
export const normalizeQuery = (text: string) => text.normalize('NFC')

/**
 * 검색어 입력칸의 한글 조합 처리. 조합하는 동안의 입력은 찾지 않고(null), 조합이 끝나면 그 값으로 찾는다.
 * 돌려준 값은 NFC로 맞춘 검색어다.
 */
export class CompositionGate {
  composing = false

  start() {
    this.composing = true
  }

  /** 입력칸의 input. 조합 중이면 null */
  input(value: string, isComposing = false): string | null {
    if (this.composing || isComposing) return null
    return normalizeQuery(value)
  }

  /** 조합이 끝났을 때. 이 값으로 찾는다 */
  end(value: string): string {
    this.composing = false
    return normalizeQuery(value)
  }
}

/** 찾기 창의 검색어. 원문 그대로 찾는다(정규식·\n 풀이 없음). 대소문자 구분은 고를 수 있다 */
export function makeQuery(text: string, caseSensitive: boolean): FindQuery {
  return { search: normalizeQuery(text), caseSensitive }
}

/** 찾을 수 있는 검색어인지 (비어 있지 않다) */
export const queryValid = (query: FindQuery) => query.search !== ''

export const sameQuery = (a: FindQuery, b: FindQuery) =>
  a.search === b.search && a.caseSensitive === b.caseSensitive

// ---- 찾기 창의 상태 ----

interface FindState {
  query: FindQuery
  open: boolean
  /** 창을 열 때 입력칸으로 초점을 옮길지. 다시 만든 편집기에 이어 열 때는 초점이 원래 창 안에 있었을 때만 옮긴다 */
  focus: boolean
}

/** 찾기 창의 검색어를 바꾼다 */
export const setFindQuery = StateEffect.define<FindQuery>()
/** 찾기 창을 열거나(true) 닫는다(false). 화면에서는 openFind·closeFind를 쓴다 */
export const toggleFind = StateEffect.define<boolean>()
/** 찾기 창을 초점을 옮기지 않고 연다 (다시 만든 편집기에 이어 열 때, 초점이 다른 곳에 있었으면) */
const openFindQuietly = StateEffect.define<null>()

/** 찾기 창을 그리는 함수 (inNoteFind의 createPanel) */
const findPanelFacet = Facet.define<
  (view: EditorView) => Panel,
  ((view: EditorView) => Panel) | null
>({ combine: (values) => values[0] ?? null })

const findState = StateField.define<FindState>({
  create: () => ({ query: makeQuery('', false), open: false, focus: true }),
  update(value, tr) {
    for (const e of tr.effects) {
      if (e.is(setFindQuery)) value = { ...value, query: e.value }
      else if (e.is(toggleFind)) value = { ...value, open: e.value, focus: true }
      else if (e.is(openFindQuietly)) value = { ...value, open: true, focus: false }
    }
    return value
  },
  provide: (f) =>
    showPanel.compute([f, findPanelFacet], (s) =>
      s.field(f).open ? s.facet(findPanelFacet) : null,
    ),
})

/** 찾기 창의 검색어. 찾기가 꺼져 있으면 빈 검색어 */
export const getFindQuery = (state: EditorState): FindQuery =>
  state.field(findState, false)?.query ?? makeQuery('', false)

/** 찾기 창이 열려 있는지 */
export const findOpen = (state: EditorState) => state.field(findState, false)?.open ?? false

/** 찾기 창을 열 때 입력칸으로 초점을 옮길지 (FindPanel이 처음 그릴 때 본다) */
export const findFocusOnOpen = (state: EditorState) => state.field(findState, false)?.focus ?? true

// ---- 일치 ----

/**
 * 다음(1)·이전(-1) 일치. 화면에 그려진 곳만이 아니라 문서 전체에서 찾고, 끝에 닿으면 처음으로 돈다.
 * forward는 from 위치에서 시작하는 일치도 받는다(inclusive). 없으면 null
 */
export function findMatch(
  state: EditorState,
  query: FindQuery,
  from: number,
  dir: 1 | -1,
  inclusive = false,
): MatchRange | null {
  const list = matchesIn(state.doc, query)
  if (!list) return null
  if (dir === 1) return list.firstFrom(inclusive ? from : from + 1) ?? list.firstFrom(0)
  // 앞에 없으면 문서 끝의 마지막 일치로 돈다
  return list.lastBefore(from) ?? list.last()
}

/** 일치를 센다. 상한(limit)이나 시간(budgetMs)을 넘으면 거기서 멈추고 capped로 알린다 */
export function countMatches(
  state: EditorState,
  query: FindQuery,
  options?: { limit?: number; budgetMs?: number; now?: () => number },
): MatchCount {
  return matchesIn(state.doc, query)?.count(options) ?? { count: 0, capped: false }
}

/** 고른 범위가 몇 번째 일치인지 (1부터). 일치가 아니거나 센 범위(counted) 밖이면 0 */
export function matchIndex(
  state: EditorState,
  query: FindQuery,
  selected: MatchRange,
  counted: MatchCount,
): number {
  const i = matchesIn(state.doc, query)?.indexOf(selected.from, selected.to) ?? -1
  return i >= 0 && i < counted.count ? i + 1 : 0
}

/** 창에 보일 셈 문구. "12개 중 3번째", 고른 일치가 없으면 "12개", 없으면 "일치하는 곳 없음" */
export function countLabel(counted: MatchCount, index: number): string {
  if (counted.count === 0) return '일치하는 곳 없음'
  const total = counted.capped ? `${counted.count}개 이상` : `${counted.count}개`
  return index > 0 ? `${total} 중 ${index}번째` : total
}

// ---- 펼쳐 보일 구간 ----

/** 지금 고른 일치를 원문으로 펼쳐 보일 구간으로 둔다. null이면 비운다 */
export const setFindReveal = StateEffect.define<RevealRange | null>()

/**
 * 펼쳐 보일 구간. 찾기가 고른 일치일 때만 남는다: 선택이 그 구간과 달라지면(다른 곳을 누름, 입력, 되돌리기) 비우고,
 * 찾기 창이 닫혀도 비운다. 선택을 그대로 둔 문서 변경에는 함께 밀린다
 */
export const findReveal = StateField.define<RevealRange | null>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setFindReveal)) return e.value
    if (!value) return null
    if (!findOpen(tr.state)) return null
    let next = value
    if (tr.docChanged) {
      const from = tr.changes.mapPos(value.from, 1)
      const to = tr.changes.mapPos(value.to, -1)
      if (to < from) return null
      next = { from, to }
    }
    if (tr.docChanged || tr.selection) {
      const sel = tr.state.selection.main
      if (sel.from !== next.from || sel.to !== next.to) return null
    }
    return next
  },
  provide: (f) => revealRanges.from(f),
})

// ---- 찾기·바꾸기 ----

/** 일치 하나를 고르고 그 자리로 스크롤한다. 문서는 바꾸지 않는다 */
export function selectMatchSpec(match: MatchRange): TransactionSpec & {
  effects: StateEffect<unknown>[]
} {
  return {
    selection: EditorSelection.single(match.from, match.to),
    effects: [
      setFindReveal.of({ from: match.from, to: match.to }),
      EditorView.scrollIntoView(match.from, { y: 'center' }),
    ],
    userEvent: 'select.search',
  }
}

/** 검색어를 바꾸고 지금 자리(from)부터 첫 일치로 간다. 일치가 없으면 펼친 구간만 비운다 */
export function applyQuerySpec(
  state: EditorState,
  query: FindQuery,
  from = state.selection.main.from,
): { spec: TransactionSpec & { effects: StateEffect<unknown>[] }; match: MatchRange | null } {
  const match = findMatch(state, query, from, 1, true)
  const setQuery = setFindQuery.of(query)
  if (!match) return { spec: { effects: [setQuery, setFindReveal.of(null)] }, match }
  const select = selectMatchSpec(match)
  return { spec: { ...select, effects: [setQuery, ...select.effects] }, match }
}

/** 다음(1)·이전(-1) 일치로 간다. 없으면 null */
export function stepSpec(
  state: EditorState,
  query: FindQuery,
  dir: 1 | -1,
): TransactionSpec | null {
  const match = findMatch(state, query, state.selection.main.from, dir)
  return match ? selectMatchSpec(match) : null
}

/**
 * 하나 바꾸기. 고른 범위가 일치면 그 범위만 바꾸고 다음 일치를 고른다. 일치를 고르고 있지 않으면 다음 일치로 가기만 한다.
 * 바꿀 말은 NFC로 맞춘다. 읽기 전용이거나 일치가 없으면 null
 */
export function replaceOneSpec(
  state: EditorState,
  query: FindQuery,
  replace: string,
): TransactionSpec | null {
  if (state.readOnly) return null
  const list = matchesIn(state.doc, query)
  if (!list) return null
  const sel = state.selection.main
  if (list.indexOf(sel.from, sel.to) < 0) return stepSpec(state, query, 1)
  const insert = normalizeQuery(replace)
  const changes = state.changes({ from: sel.from, to: sel.to, insert })
  const after = state.update({ changes }).state
  const next = findMatch(after, query, sel.from + insert.length, 1, true)
  const spec: TransactionSpec = { changes, userEvent: 'input.replace' }
  if (!next) return { ...spec, effects: setFindReveal.of(null) }
  return { ...spec, ...selectMatchSpec(next), userEvent: 'input.replace' }
}

/** 모두 바꾸기. 세기의 상한과 상관없이 모든 일치를 바꾼다. 읽기 전용이거나 일치가 없으면 null */
export function replaceAllSpec(
  state: EditorState,
  query: FindQuery,
  replace: string,
): TransactionSpec | null {
  if (state.readOnly) return null
  const matches = matchesIn(state.doc, query)?.all() ?? []
  if (matches.length === 0) return null
  const insert = normalizeQuery(replace)
  return {
    changes: matches.map(({ from, to }) => ({ from, to, insert })),
    effects: setFindReveal.of(null),
    userEvent: 'input.replace.all',
  }
}

// ---- 창 열고 닫기 ----

/** 찾기 창의 검색어 입력칸 */
function findInput(view: EditorView): HTMLInputElement | null {
  const create = view.state.facet(findPanelFacet)
  const panel = create && getPanel(view, create)
  return panel?.dom.querySelector<HTMLInputElement>('[main-field]') ?? null
}

/** 고른 글이 검색어로 쓸 만하면 그 검색어 (한 줄, 100자 이하) */
function selectionQuery(state: EditorState, current: FindQuery): FindQuery | null {
  const sel = state.selection.main
  if (sel.empty || sel.to - sel.from > 100) return null
  const text = state.sliceDoc(sel.from, sel.to)
  return text.includes('\n') ? null : makeQuery(text, current.caseSensitive)
}

/** 찾기 창을 연다(열려 있으면 입력칸에 초점). 고른 글이 있으면 그것이 검색어가 된다 */
export const openFind: Command = (view) => {
  const current = view.state.field(findState, false)
  if (!current) return false
  const fromSelection = selectionQuery(view.state, current.query)
  if (!current.open) {
    view.dispatch({
      effects: [toggleFind.of(true), setFindQuery.of(fromSelection ?? current.query)],
    })
    return true
  }
  const input = findInput(view)
  if (input && input !== view.root.activeElement) {
    if (fromSelection) view.dispatch({ effects: setFindQuery.of(fromSelection) })
    input.focus()
    input.select()
  }
  return true
}

/**
 * 찾기 창을 닫는다. 초점이 창 안에 있었으면 편집기로 돌아가 바로 입력할 수 있다.
 * 선택은 고른 일치에 그대로 둔다. 찾기가 펼친 구간(findReveal)은 비우지만, 커서가 닿은 수식·표는 평소 편집처럼
 * 편집기에 초점이 있는 동안 원문이다. 커서를 옮기면 다시 그려진다 (옮기지 않는 쪽이 VS Code·브라우저의 찾기와 같다)
 */
export const closeFind: Command = (view) => {
  if (!findOpen(view.state)) return false
  const create = view.state.facet(findPanelFacet)
  const panel = create && getPanel(view, create)
  if (panel && panel.dom.contains(view.root.activeElement)) view.focus()
  view.dispatch({ effects: toggleFind.of(false) })
  return true
}

const whenOpen =
  (dir: 1 | -1): Command =>
  (view) => {
    if (!findOpen(view.state)) return false
    const spec = stepSpec(view.state, getFindQuery(view.state), dir)
    if (spec) view.dispatch(spec)
    return true
  }

/** 다음 일치 (창이 열려 있을 때) */
export const findNextMatch = whenOpen(1)
/** 이전 일치 (창이 열려 있을 때) */
export const findPreviousMatch = whenOpen(-1)

/** 창을 열고(이미 열려 있으면 입력칸에 초점) spec을 함께 적용한다. focus가 false면 초점을 옮기지 않는다 */
function openWith(
  view: EditorView,
  spec: TransactionSpec & { effects: StateEffect<unknown>[] },
  focus = true,
) {
  const wasOpen = findOpen(view.state)
  const open = focus ? toggleFind.of(true) : openFindQuietly.of(null)
  view.dispatch({ ...spec, effects: [open, ...spec.effects] })
  if (wasOpen && focus) {
    const input = findInput(view)
    input?.focus()
    input?.select()
  }
}

/** 사이드바 검색어로 이 노트에서 찾은 첫 일치 */
export interface FoundJump {
  /** 검색어를 창에 넣고 문서 처음부터 첫 일치로 가는 변경 (문서는 바꾸지 않는다) */
  spec: TransactionSpec & { effects: StateEffect<unknown>[] }
  match: MatchRange
}

/**
 * 사이드바 검색어(제목·본문에서 대소문자 무시, NFC 원문 부분 일치, docs F-SRCH-01)로 이 노트의 본문에서 찾는다.
 * 창의 기본과 같게 대소문자를 구분하지 않고 NFC로 맞춘다. 창에서 "Aa"를 켜 두었어도 따르지 않는다 (서버 검색과 어긋나
 * 일치가 0이 되는 것을 막는다). 본문에 일치가 없으면(제목만 일치) null이라 창을 열지 않는다
 */
export function planFoundJump(state: EditorState, text: string): FoundJump | null {
  const { spec, match } = applyQuerySpec(state, makeQuery(text, false), 0)
  return match ? { spec, match } : null
}

/**
 * 검색어로 찾기 창을 열고 문서 처음부터 첫 일치로 간다 (사이드바 검색 결과와 잇는 데 쓴다).
 * 본문에 일치가 없으면 창을 열지 않고 false. 일치가 있으면 창 입력칸에 검색어가 채워지고 true
 */
export function openFindWithQuery(view: EditorView, text: string): boolean {
  if (!view.state.field(findState, false)) return false
  const jump = planFoundJump(view.state, text)
  if (!jump) return false
  openWith(view, jump.spec)
  return true
}

/** 편집기를 다시 만들 때 이어 열 찾기 창 (검색어, 고른 자리, 초점이 창 안에 있었는지) */
export interface FindSnapshot {
  query: FindQuery
  from: number
  focused: boolean
}

/** 찾기 창 안에 초점이 있는지 */
export function findPanelHasFocus(view: EditorView): boolean {
  const create = view.state.facet(findPanelFacet)
  const panel = create && getPanel(view, create)
  return !!panel && panel.dom.contains(view.root.activeElement)
}

/** 찾기 창이 열려 있으면 그 검색어와 고른 자리. 닫혀 있으면 null. focused는 그때 초점이 창 안에 있었는지 */
export function findSnapshot(state: EditorState, focused: boolean): FindSnapshot | null {
  return findOpen(state)
    ? { query: getFindQuery(state), from: state.selection.main.from, focused }
    : null
}

/**
 * 다시 만든 편집기(읽기 전용 노트가 새 version을 받음)에 찾기 창을 이어 연다. 그 자리부터 첫 일치를 고른다.
 * 새 본문에 일치가 없어도 창은 연다 ("일치하는 곳 없음"). 초점은 원래 창 안에 있었을 때만 입력칸으로 옮긴다
 * (사이드바 검색칸 등 다른 곳에 입력 중이면 그대로 둔다). 찾기가 꺼진 편집기면 false
 */
export function restoreFind(view: EditorView, snapshot: FindSnapshot): boolean {
  if (!view.state.field(findState, false)) return false
  const from = Math.min(snapshot.from, view.state.doc.length)
  openWith(view, applyQuerySpec(view.state, snapshot.query, from).spec, snapshot.focused)
  return true
}

// ---- 강조 ----

const matchMark = Decoration.mark({ class: 'cm-searchMatch' })
const selectedMatchMark = Decoration.mark({ class: 'cm-searchMatch cm-searchMatch-selected' })

/** 화면에 보이는 범위의 일치만 강조한다 (같은 일치기, 캐시한 목록) */
function highlight(view: EditorView): DecorationSet {
  const { query, open } = view.state.field(findState)
  const list = open ? matchesIn(view.state.doc, query) : null
  if (!list) return Decoration.none
  const builder = new RangeSetBuilder<Decoration>()
  const selection = view.state.selection.ranges
  let last = -1
  for (const { from, to } of view.visibleRanges) {
    list.between(from, to, (f, t) => {
      // 보이는 범위 둘에 걸친 일치는 한 번만
      if (f <= last) return
      last = f
      const selected = selection.some((r) => r.from === f && r.to === t)
      builder.add(f, t, selected ? selectedMatchMark : matchMark)
    })
  }
  return builder.finish()
}

const findHighlighter = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet
    constructor(view: EditorView) {
      this.decorations = highlight(view)
    }
    update(u: ViewUpdate) {
      if (
        u.state.field(findState) !== u.startState.field(findState) ||
        u.docChanged ||
        u.selectionSet ||
        u.viewportChanged
      )
        this.decorations = highlight(u.view)
    }
  },
  { decorations: (v) => v.decorations },
)

// ---- 창 안의 키 ----

const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform)

export interface PanelKey {
  key: string
  shiftKey: boolean
  altKey: boolean
  ctrlKey: boolean
  metaKey: boolean
}

/**
 * 찾기 창 안에서 누른 키에 할 일. Mod는 맥에서 ⌘, 그 밖에서 Ctrl이다 (맥의 Ctrl+F는 한 글자 앞으로라 받지 않는다).
 * - close: Esc
 * - focus: Mod+F (찾기 입력칸을 고른다)
 * - next / previous: F3·Mod+G / Shift+F3·Shift+Mod+G
 */
export function panelKeyAction(
  e: PanelKey,
  mac = IS_MAC,
): 'close' | 'focus' | 'next' | 'previous' | null {
  if (e.key === 'Escape') return 'close'
  if (e.key === 'F3' && !e.altKey && !e.ctrlKey && !e.metaKey)
    return e.shiftKey ? 'previous' : 'next'
  const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey
  if (!mod || e.altKey) return null
  const key = e.key.toLowerCase()
  if (key === 'f' && !e.shiftKey) return 'focus'
  if (key === 'g') return e.shiftKey ? 'previous' : 'next'
  return null
}

/** 편집기의 Esc: 찾기 창이 열려 있을 때만 닫고 전파를 막는다. 닫혀 있으면 아무것도 하지 않고 넘긴다 */
function closeOnEscape(event: KeyboardEvent, view: EditorView): boolean {
  if (event.key !== 'Escape' || event.isComposing) return false
  if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return false
  if (!closeFind(view)) return false
  event.preventDefault()
  event.stopPropagation()
  return true
}

/**
 * 찾기 확장. 편집기에 초점이 있을 때만 Ctrl+F/⌘F를 받는다(밖에서는 브라우저의 찾기가 뜬다).
 * createPanel은 찾기 창을 그린다 (FindPanel.tsx).
 * 편집기에서 Esc로 찾기 창을 실제로 닫을 때만 키를 더 올려 보내지 않아, 함께 떠 있는 다른 작은 창(전에 배운 내용 등)은
 * 그대로 둔다. 창이 닫혀 있으면 Esc·F3은 지금처럼 다른 처리(선택 줄이기, 작은 창 닫기, 브라우저 기본 동작)로 간다
 */
export function inNoteFind(createPanel: (view: EditorView) => Panel): Extension {
  return [
    findPanelFacet.of(createPanel),
    findState,
    findReveal,
    Prec.low(findHighlighter),
    // Esc는 keymap에 두지 않는다: 같은 키의 바인딩이 합쳐져 stopPropagation이 defaultKeymap의 Esc에도 붙기 때문이다
    Prec.high(EditorView.domEventHandlers({ keydown: closeOnEscape })),
    Prec.high(
      keymap.of([
        { key: 'Mod-f', run: openFind, preventDefault: true },
        // 창이 열려 있을 때만 처리한다(처리하면 CodeMirror가 기본 동작을 막는다). 닫혀 있으면 브라우저 기본 동작 그대로
        { key: 'F3', run: findNextMatch, shift: findPreviousMatch },
        { key: 'Mod-g', run: findNextMatch, shift: findPreviousMatch },
      ]),
    ),
  ]
}
