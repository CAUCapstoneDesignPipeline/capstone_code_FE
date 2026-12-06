// 편집기 포커스 기록 (StateField용). 포커스가 없으면 커서가 표·블록 수식 안이어도 그려 보인다
// (livePreview와 같은 규칙). tablePreview·mathPreview가 같은 값을 넣으므로 편집기에는 한 번만 들어간다.
import {
  Facet,
  StateEffect,
  StateField,
  type EditorSelection,
  type EditorState,
} from '@codemirror/state'
import { EditorView } from '@codemirror/view'

const setFocused = StateEffect.define<boolean>()

export const focusedField = StateField.define<boolean>({
  create: () => false,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setFocused)) value = e.value
    return value
  },
})

/**
 * 커서·선택이 블록 줄 범위(양 끝 포함)에 닿아 있는지. 포커스가 없으면 닿지 않은 것으로 본다.
 * 위젯의 가장자리는 줄 시작이므로 노드가 아니라 줄 범위로 본다 (들여쓴 블록에서 위젯을 누르거나 화살표로 들어가도 원문으로 바뀌게).
 */
export const selectionTouches = (
  selection: EditorSelection,
  focused: boolean,
  block: { from: number; to: number },
) => focused && selection.ranges.some((r) => r.from <= block.to && r.to >= block.from)

/** 원문으로 펼쳐 보일 구간 하나 (문서 위치) */
export interface RevealRange {
  from: number
  to: number
}

/**
 * 커서와 상관없이 원문으로 펼쳐 보일 구간들. 노트 안에서 찾기(inNoteFind.ts)가 지금 고른 일치를 넣는다.
 * 미리보기(livePreview·tablePreview·mathPreview·mermaidPreview)는 이 구간에 닿은 부분을 포커스가 없어도
 * 커서가 닿은 것처럼 원문으로 둔다. 넣는 확장이 없으면 빈 목록이라 지금과 같다
 */
export const revealRanges = Facet.define<RevealRange | null, readonly RevealRange[]>({
  combine: (values) => values.filter((v): v is RevealRange => v !== null),
})

/** 펼쳐 보일 구간 가운데 from~to(양 끝 포함)에 닿는 것이 있는지 */
export const revealTouches = (state: EditorState, from: number, to: number) =>
  state.facet(revealRanges).some((r) => r.from <= to && r.to >= from)

/** 블록을 원문으로 둘지: 커서·선택이 닿았거나(포커스가 있을 때) 펼쳐 보일 구간이 닿았다 */
export const blockOpen = (
  state: EditorState,
  focused: boolean,
  block: { from: number; to: number },
) => selectionTouches(state.selection, focused, block) || revealTouches(state, block.from, block.to)

export const focusTracking = [
  focusedField,
  EditorView.focusChangeEffect.of((_state, focusing) => setFocused.of(focusing)),
]
