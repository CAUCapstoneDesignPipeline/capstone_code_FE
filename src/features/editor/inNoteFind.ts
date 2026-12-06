// 노트 안에서 찾기와 바꾸기 (FE #171, OCR 제안서 5.7절). CodeMirror 공식 확장 @codemirror/search의 상태·강조만 쓰고
// 창(FindPanel.tsx)과 찾기·바꾸기 동작은 여기서 만든다. 화면(EditorView) 없이 EditorState만으로 계산해 테스트할 수 있다.
//
// - 찾는 대상은 저장된 원문이다. 숨긴 Markdown 기호와 수식의 LaTeX까지 찾는다.
// - 찾기는 선택과 스크롤만 바꾸고 문서를 바꾸지 않는다(자동 저장이 돌지 않는다). 바꾸기만 원문을 고친다.
// - 지금 고른 일치는 revealRanges(editorFocus.ts)로 넣어, 그려진 수식·표·mermaid·접힌 링크 안이면 원문으로 펼쳐 보인다.
//   찾기 창을 닫으면 구간을 비워 다시 그린다. 닫을 때 초점은 편집기로 돌아가고(CodeMirror 기본), 그때 커서가 그려진
//   덩어리에 닿아 있으면 평소 편집처럼 그 덩어리는 원문이다 (커서가 나가면 다시 그린다).
import {
  SearchQuery,
  closeSearchPanel,
  getSearchQuery,
  openSearchPanel,
  search,
  searchPanelOpen,
  setSearchQuery,
} from '@codemirror/search'
import {
  EditorSelection,
  Prec,
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
  type TransactionSpec,
} from '@codemirror/state'
import { EditorView, keymap, type Command, type Panel } from '@codemirror/view'
import { revealRanges, type RevealRange } from './editorFocus'

/** 일치를 셀 때의 상한. 넘으면 "1000개 이상"으로 보인다 */
export const COUNT_LIMIT = 1000
/** 일치를 한 번 셀 때 쓸 수 있는 시간 (ms). 넘으면 거기까지 센 수에 "이상"을 붙인다 */
export const COUNT_BUDGET_MS = 25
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
export function makeQuery(text: string, caseSensitive: boolean, replace = ''): SearchQuery {
  return new SearchQuery({
    search: normalizeQuery(text),
    replace: normalizeQuery(replace),
    caseSensitive,
    literal: true,
  })
}

export interface MatchRange {
  from: number
  to: number
}

const range = ({ from, to }: MatchRange): MatchRange => ({ from, to })

/**
 * 다음(1)·이전(-1) 일치. 화면에 그려진 곳만이 아니라 문서 전체에서 찾고, 끝에 닿으면 처음으로 돈다.
 * forward는 from 위치에서 시작하는 일치도 받는다(inclusive). 없으면 null
 */
export function findMatch(
  state: EditorState,
  query: SearchQuery,
  from: number,
  dir: 1 | -1,
  inclusive = false,
): MatchRange | null {
  if (!query.valid) return null
  const len = state.doc.length
  if (dir === 1) {
    const start = inclusive ? from : Math.min(len, from + 1)
    const ahead = query.getCursor(state, start, len).next()
    if (!ahead.done) return range(ahead.value)
    const wrapped = query.getCursor(state, 0, len).next()
    return wrapped.done ? null : range(wrapped.value)
  }
  let last: MatchRange | null = null
  for (let c = query.getCursor(state, 0, len), r = c.next(); !r.done; r = c.next()) {
    if (r.value.from >= from) break
    last = r.value
  }
  // 앞에 없으면 문서 끝의 마지막 일치로 돈다
  if (!last)
    for (let c = query.getCursor(state, 0, len), r = c.next(); !r.done; r = c.next()) last = r.value
  return last && range(last)
}

/** 셈 결과. capped면 상한이나 시간에 걸려 ranges가 일부다 */
export interface MatchCount {
  ranges: MatchRange[]
  capped: boolean
}

/** 일치를 센다. 상한(limit)이나 시간(budgetMs)을 넘으면 거기서 멈추고 capped로 알린다 */
export function countMatches(
  state: EditorState,
  query: SearchQuery,
  { limit = COUNT_LIMIT, budgetMs = COUNT_BUDGET_MS, now = () => performance.now() } = {},
): MatchCount {
  const ranges: MatchRange[] = []
  if (!query.valid) return { ranges, capped: false }
  const started = now()
  const cursor = query.getCursor(state, 0, state.doc.length)
  for (let r = cursor.next(); !r.done; r = cursor.next()) {
    if (ranges.length >= limit) return { ranges, capped: true }
    ranges.push(range(r.value))
    // 시간은 64개마다 본다
    if ((ranges.length & 63) === 0 && now() - started > budgetMs) return { ranges, capped: true }
  }
  return { ranges, capped: false }
}

/** 고른 범위가 몇 번째 일치인지 (1부터). 일치가 아니거나 센 범위 밖이면 0 */
export function matchIndex(ranges: readonly MatchRange[], selected: MatchRange): number {
  let lo = 0
  let hi = ranges.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const r = ranges[mid]
    if (r.from === selected.from) return r.to === selected.to ? mid + 1 : 0
    if (r.from < selected.from) lo = mid + 1
    else hi = mid - 1
  }
  return 0
}

/** 창에 보일 셈 문구. "12개 중 3번째", 고른 일치가 없으면 "12개", 없으면 "일치하는 곳 없음" */
export function countLabel(count: MatchCount, index: number): string {
  if (count.ranges.length === 0) return '일치하는 곳 없음'
  const total = count.capped ? `${count.ranges.length}개 이상` : `${count.ranges.length}개`
  return index > 0 ? `${total} 중 ${index}번째` : total
}

/** 지금 고른 일치를 원문으로 펼쳐 보일 구간으로 둔다. null이면 비운다 */
export const setFindReveal = StateEffect.define<RevealRange | null>()

/** 펼쳐 보일 구간. 입력하면 함께 밀리고, 찾기 창이 닫히면 비운다 */
export const findReveal = StateField.define<RevealRange | null>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setFindReveal)) return e.value
    if (value && searchPanelOpen(tr.startState) && !searchPanelOpen(tr.state)) return null
    if (value && tr.docChanged) {
      const from = tr.changes.mapPos(value.from, 1)
      const to = tr.changes.mapPos(value.to, -1)
      return to >= from ? { from, to } : null
    }
    return value
  },
  provide: (f) => revealRanges.from(f),
})

/** 일치 하나를 고르고 그 자리로 스크롤한다. 문서는 바꾸지 않는다 */
export function selectMatchSpec(match: MatchRange): TransactionSpec {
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
  query: SearchQuery,
  from = state.selection.main.from,
): { spec: TransactionSpec; match: MatchRange | null } {
  const match = findMatch(state, query, from, 1, true)
  const setQuery = setSearchQuery.of(query)
  if (!match) return { spec: { effects: [setQuery, setFindReveal.of(null)] }, match }
  const select = selectMatchSpec(match)
  return {
    spec: { ...select, effects: [setQuery, ...(select.effects as StateEffect<unknown>[])] },
    match,
  }
}

/** 다음(1)·이전(-1) 일치로 간다. 없으면 null */
export function stepSpec(
  state: EditorState,
  query: SearchQuery,
  dir: 1 | -1,
): TransactionSpec | null {
  const sel = state.selection.main
  const match = findMatch(state, query, sel.from, dir)
  return match ? selectMatchSpec(match) : null
}

/** 고른 범위가 정확히 일치 하나인지 */
function selectedMatch(state: EditorState, query: SearchQuery): MatchRange | null {
  const sel = state.selection.main
  if (sel.empty) return null
  const r = query.getCursor(state, sel.from, sel.to).next()
  return !r.done && r.value.from === sel.from && r.value.to === sel.to ? r.value : null
}

/**
 * 하나 바꾸기. 고른 범위가 일치면 바꾸고 다음 일치를 고른다. 일치를 고르고 있지 않으면 다음 일치로 가기만 한다.
 * 읽기 전용이거나 일치가 없으면 null
 */
export function replaceOneSpec(state: EditorState, query: SearchQuery): TransactionSpec | null {
  if (state.readOnly || !query.valid) return null
  const current = selectedMatch(state, query)
  if (!current) return stepSpec(state, query, 1)
  const insert = query.replace
  const changes = state.changes({ from: current.from, to: current.to, insert })
  const after = state.update({ changes }).state
  const next = findMatch(after, query, current.from + insert.length, 1, true)
  const spec: TransactionSpec = { changes, userEvent: 'input.replace' }
  if (!next) return { ...spec, effects: setFindReveal.of(null) }
  return {
    ...spec,
    selection: EditorSelection.single(next.from, next.to),
    effects: [
      setFindReveal.of({ from: next.from, to: next.to }),
      EditorView.scrollIntoView(next.from, { y: 'center' }),
    ],
  }
}

/** 모두 바꾸기. 읽기 전용이거나 일치가 없으면 null */
export function replaceAllSpec(state: EditorState, query: SearchQuery): TransactionSpec | null {
  if (state.readOnly || !query.valid) return null
  const changes: { from: number; to: number; insert: string }[] = []
  const cursor = query.getCursor(state, 0, state.doc.length)
  for (let r = cursor.next(); !r.done; r = cursor.next()) {
    changes.push({ from: r.value.from, to: r.value.to, insert: query.replace })
  }
  if (changes.length === 0) return null
  return { changes, effects: setFindReveal.of(null), userEvent: 'input.replace.all' }
}

/** 찾기 창을 연다(열려 있으면 입력칸에 초점). 고른 글이 있으면 그것이 검색어가 된다 */
export const openFind: Command = (view) => openSearchPanel(view)

/**
 * 찾기 창을 닫는다. 초점이 창 안에 있었으면 편집기로 돌아가 바로 입력할 수 있다 (CodeMirror의 closeSearchPanel과 같다).
 * 선택은 고른 일치에 그대로 둔다. 찾기가 펼친 구간(findReveal)은 비우지만, 커서가 닿은 수식·표는 평소 편집처럼
 * 편집기에 초점이 있는 동안 원문이다. 커서를 옮기면 다시 그려진다 (옮기지 않는 쪽이 VS Code·브라우저의 찾기와 같다)
 */
export const closeFind: Command = (view) => {
  if (!searchPanelOpen(view.state)) return false
  closeSearchPanel(view)
  return true
}

const whenOpen =
  (dir: 1 | -1): Command =>
  (view) => {
    if (!searchPanelOpen(view.state)) return false
    const spec = stepSpec(view.state, getSearchQuery(view.state), dir)
    if (spec) view.dispatch(spec)
    return true
  }

/** 다음 일치 (창이 열려 있을 때) */
export const findNextMatch = whenOpen(1)
/** 이전 일치 (창이 열려 있을 때) */
export const findPreviousMatch = whenOpen(-1)

/** 사이드바 검색어로 이 노트에서 찾은 첫 일치 */
export interface FoundJump {
  query: SearchQuery
  /** 문서 처음부터 첫 일치로 가는 변경 (문서는 바꾸지 않는다) */
  spec: TransactionSpec
  match: MatchRange
}

/**
 * 사이드바 검색어(제목·본문에서 대소문자 무시, NFC 원문 부분 일치, docs F-SRCH-01)로 이 노트의 본문에서 찾는다.
 * 창의 기본과 같게 대소문자를 구분하지 않고 NFC로 맞춘다. 창에서 "Aa"를 켜 두었어도 따르지 않는다 (서버 검색과 어긋나
 * 일치가 0이 되는 것을 막는다). 본문에 일치가 없으면(제목만 일치) null이라 창을 열지 않는다
 */
export function planFoundJump(state: EditorState, text: string): FoundJump | null {
  const query = makeQuery(text, false, getSearchQuery(state).replace)
  if (!query.valid) return null
  const { spec, match } = applyQuerySpec(state, query, 0)
  return match ? { query, spec, match } : null
}

/**
 * 검색어로 찾기 창을 열고 문서 처음부터 첫 일치로 간다 (사이드바 검색 결과와 잇는 데 쓴다).
 * 본문에 일치가 없으면 창을 열지 않고 false. 일치가 있으면 창 입력칸에 검색어가 채워지고 true
 */
export function openFindWithQuery(view: EditorView, text: string): boolean {
  if (planFoundJump(view.state, text) === null) return false
  // 창을 열고(이미 열려 있으면 입력칸에 초점) 열 때 고른 글로 채운 검색어를 이 검색어로 덮는다
  openSearchPanel(view)
  const jump = planFoundJump(view.state, text)
  if (!jump) return false
  view.dispatch(jump.spec)
  return true
}

/**
 * 찾기 확장. 편집기에 초점이 있을 때만 Ctrl+F/⌘F를 받는다(밖에서는 브라우저의 찾기가 뜬다).
 * createPanel은 찾기 창을 그린다 (FindPanel.tsx).
 */
export function inNoteFind(createPanel: (view: EditorView) => Panel): Extension {
  return [
    search({
      top: true,
      literal: true,
      caseSensitive: false,
      createPanel,
      scrollToMatch: (range) => EditorView.scrollIntoView(range, { y: 'center' }),
    }),
    findReveal,
    Prec.high(
      keymap.of([
        { key: 'Mod-f', run: openFind, preventDefault: true },
        { key: 'Escape', run: closeFind },
        { key: 'F3', run: findNextMatch, shift: findPreviousMatch, preventDefault: true },
        { key: 'Mod-g', run: findNextMatch, shift: findPreviousMatch },
      ]),
    ),
  ]
}
