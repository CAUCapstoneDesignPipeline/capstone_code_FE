// 전에 배운 내용 표시 (docs #59, 팀 확인 전 제안). 지금 노트의 키워드를 다른 주제의 예전 노트가 이미 설명했으면
// 본문의 그 낱말에 점선 밑줄을 그린다. 누르면 편집기 밖의 작은 창(ReminderPopover)이 예전 노트의 문장을 보인다.
// 표시는 화면에만 그린다(Decoration.mark). 원문(doc)은 바꾸지 않는다. 근거 강조(evidenceHighlight.ts)처럼
// StateEffect로 구간을 바꾸고 StateField에 담되, 여러 구간을 담는다.
// 위치 규칙은 계약의 Reminder 설명(docs api/openapi.yaml)과 api/rules.md "개수와 표시 위치"를 따른다.
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import { StateEffect, StateField, type EditorState } from '@codemirror/state'
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view'
import { INSERTED_KNOWLEDGE_FIRST_LINE } from '../../lib/insertedKnowledge'

/** 표시 위치를 정하는 데 쓰는 Reminder의 부분. 위치는 noteVersion 본문의 UTF-16 offset이다 */
export interface ReminderMarkInput {
  keywordKey: string
  startOffset: number
  endOffset: number
  surface: string
}

/** 본문에 그린 표시 하나 */
export interface ReminderMark {
  keywordKey: string
  from: number
  to: number
}

/** 표시를 누른 낱말의 화면 위치 (작은 창을 그 아래나 위에 띄운다) */
export interface ReminderAnchor {
  left: number
  top: number
  bottom: number
}

/**
 * 표시가 보이지 않거나 위젯으로 바뀌는 구간. 여기에 걸친 곳에는 표시하지 않는다.
 * 코드 블록(mermaid 포함)·인라인 코드·수식은 원문 그대로이거나 그림으로 바뀌고, 표·이미지는 위젯으로 바뀌며,
 * 링크 주소는 숨겨지고, 넣은 "새로 이해한 지식" 블록은 사용자가 쓴 글이 아니다.
 */
const SKIPPED_NODES = new Set([
  'FencedCode',
  'CodeBlock',
  'InlineCode',
  'InlineMath',
  'BlockMath',
  'Table',
  'Image',
  'URL',
])

/** 표시를 건너뛸 구간들 (구문 트리로 찾는다, livePreview.ts와 같은 노드 이름) */
export function skippedRanges(state: EditorState): { from: number; to: number }[] {
  const doc = state.doc
  const tree = ensureSyntaxTree(state, doc.length, 200) ?? syntaxTree(state)
  const out: { from: number; to: number }[] = []
  tree.iterate({
    enter(node) {
      if (SKIPPED_NODES.has(node.name)) {
        out.push({ from: node.from, to: node.to })
        return false
      }
      if (
        node.name === 'Blockquote' &&
        INSERTED_KNOWLEDGE_FIRST_LINE.test(doc.lineAt(node.from).text)
      ) {
        out.push({ from: node.from, to: node.to })
        return false
      }
    },
  })
  return out
}

const overlaps = (a: { from: number; to: number }, from: number, to: number) =>
  from < a.to && to > a.from

/**
 * 알림마다 본문에 표시할 곳 (items 순서대로, 키워드 하나에 한 곳).
 * - noteVersion이 지금 노트의 version(docVersion)과 같고 그 위치의 글자가 surface와 같으면 그 위치.
 * - 아니면 본문에서 surface와 글자 그대로(대소문자 구별) 같은 첫 곳. 없으면 표시하지 않는다.
 * - 그 곳이 건너뛸 구간(skippedRanges)이나 앞서 정한 표시와 겹치면 그다음 곳으로 간다.
 */
export function locateReminders(
  state: EditorState,
  items: readonly ReminderMarkInput[],
  noteVersion: number | null,
  docVersion: number | undefined,
): ReminderMark[] {
  if (items.length === 0) return []
  const text = state.doc.toString()
  const blocked = skippedRanges(state)
  const marks: ReminderMark[] = []
  const seen = new Set<string>()
  for (const item of items) {
    const { surface, keywordKey } = item
    if (!surface || seen.has(keywordKey)) continue
    seen.add(keywordKey)
    const sameVersion = noteVersion !== null && noteVersion === docVersion
    const exact =
      sameVersion &&
      item.endOffset - item.startOffset === surface.length &&
      text.slice(item.startOffset, item.endOffset) === surface
    for (
      let at = text.indexOf(surface, exact ? item.startOffset : 0);
      at >= 0;
      at = text.indexOf(surface, at + 1)
    ) {
      const to = at + surface.length
      if (blocked.some((r) => overlaps(r, at, to)) || marks.some((m) => overlaps(m, at, to))) {
        continue
      }
      marks.push({ keywordKey, from: at, to })
      break
    }
  }
  return marks.sort((a, b) => a.from - b.from)
}

/** 표시를 모두 바꾼다. 빈 배열이면 지운다 */
export const setReminderMarks = StateEffect.define<readonly ReminderMark[]>()
/** 표시 하나를 지운다 ("이 키워드는 그만 보기") */
export const removeReminderMark = StateEffect.define<string>()

interface MarkSpec {
  keywordKey: string
  surface: string
}

const markFor = (keywordKey: string, surface: string) =>
  Decoration.mark({
    class: 'cm-reminder',
    attributes: { 'data-reminder-key': keywordKey },
    keywordKey,
    surface,
  })

/** 표시 구간. 입력하면 함께 밀리고, 표시된 글자가 고쳐져 처음 글자와 달라지면 사라진다 */
const reminderField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    let next = value
    if (tr.docChanged && next.size > 0) {
      const doc = tr.state.doc
      next = next.map(tr.changes).update({
        filter: (from, to, deco) => doc.sliceString(from, to) === (deco.spec as MarkSpec).surface,
      })
    }
    for (const e of tr.effects) {
      if (e.is(setReminderMarks)) {
        next = Decoration.set(
          e.value
            .filter((m) => m.to > m.from)
            .map((m) =>
              markFor(m.keywordKey, tr.state.doc.sliceString(m.from, m.to)).range(m.from, m.to),
            ),
          true,
        )
      } else if (e.is(removeReminderMark)) {
        next = next.update({
          filter: (_from, _to, deco) => (deco.spec as MarkSpec).keywordKey !== e.value,
        })
      }
    }
    return next
  },
  provide: (f) => EditorView.decorations.from(f),
})

/** 지금 그린 표시들 (앞에서부터) */
export function reminderMarks(state: EditorState): ReminderMark[] {
  const out: ReminderMark[] = []
  state.field(reminderField, false)?.between(0, state.doc.length, (from, to, deco) => {
    out.push({ keywordKey: (deco.spec as MarkSpec).keywordKey, from, to })
  })
  return out
}

/** 표시를 누른 클릭이 작은 창을 여는지: 왼쪽 버튼을 수정 키 없이, 글을 고르지 않은 채 눌렀을 때만 연다 */
export function opensReminder(
  event: Pick<MouseEvent, 'button' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>,
  selectionEmpty: boolean,
): boolean {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return false
  }
  return selectionEmpty
}

type ClickEvent = Pick<MouseEvent, 'button' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'> & {
  target: EventTarget | null
}

/**
 * 표시를 그냥 클릭하면(opensReminder) onOpen을 부른다. 커서는 평소처럼 옮겨진다
 * (기본 동작을 막지 않는다). 창을 여는 것뿐이라 포커스는 편집기에 그대로 둔다.
 *
 * 누른 표시는 mousedown 때 정한다. mousedown에서 커서가 그 줄로 옮겨지면 Live Preview가 줄을 원문(`**굵게**`)으로
 * 다시 그려 누른 DOM이 바뀌므로, 손을 뗄 때의 target으로는 표시를 찾을 수 없고 click이 아예 오지 않기도 한다.
 * 그래서 mouseup에서 열고, 편집기가 mouseup으로 선택을 마무리한 뒤(고른 글 안을 누른 경우) 선택을 본다.
 * 창의 위치는 다시 그린 뒤의 표시 위치로 잰다.
 */
export function reminderClickHandlers(
  onOpen: (mark: ReminderMark, anchor: ReminderAnchor) => void,
) {
  let pressed: string | null = null
  return {
    mousedown(event: ClickEvent) {
      const target = event.target instanceof Element ? event.target : null
      pressed = opensReminder(event, true)
        ? (target?.closest('.cm-reminder')?.getAttribute('data-reminder-key') ?? null)
        : null
      return false
    },
    mouseup(event: ClickEvent, view: Pick<EditorView, 'state' | 'coordsAtPos'>) {
      const key = pressed
      pressed = null
      if (!key) return false
      setTimeout(() => {
        if (!opensReminder(event, view.state.selection.main.empty)) return
        const mark = reminderMarks(view.state).find((m) => m.keywordKey === key)
        const coords = mark && view.coordsAtPos(mark.from, 1)
        if (!mark || !coords) return
        onOpen(mark, { left: coords.left, top: coords.top, bottom: coords.bottom })
      })
      return false
    },
  }
}

/** 편집기에 넣는 확장. 표시가 없으면 DOM에 아무것도 더하지 않는다 */
export function reminderMarking(onOpen: (mark: ReminderMark, anchor: ReminderAnchor) => void) {
  return [reminderField, EditorView.domEventHandlers(reminderClickHandlers(onOpen))]
}
