import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { EditorSelection, EditorState } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { buildMermaidDecorations } from './mermaidPreview'
import { noteIdFromHref } from './noteLinks'

/** 문서와 커서 줄로 mermaid 장식을 만들어 [시작 줄, 끝 줄, 바꿔 그림 여부]로 돌려준다 */
function blocks(doc: string, cursorLine: number, focused = true) {
  const base = EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage })] })
  const state = base.update({
    selection: EditorSelection.cursor(base.doc.line(cursorLine).from),
  }).state
  const out: [number, number, boolean][] = []
  buildMermaidDecorations(state, focused).between(0, doc.length, (from, to, deco) => {
    const spec = deco.spec as { block?: boolean }
    if (spec.block)
      out.push([state.doc.lineAt(from).number, state.doc.lineAt(to).number, from < to])
  })
  return out
}

const DIAGRAM = '본문\n\n```mermaid\nflowchart LR\n  a --> b\n```\n\n끝'

describe('mermaid 미리보기', () => {
  it('커서가 밖이면 블록 전체를 다이어그램으로 바꾼다', () => {
    expect(blocks(DIAGRAM, 1)).toEqual([[3, 6, true]])
  })

  it('커서가 블록에 닿으면 원문을 두고 아래에 그린 모양을 보인다', () => {
    expect(blocks(DIAGRAM, 4)).toEqual([[6, 6, false]])
  })

  it('포커스가 없으면 커서가 안에 있어도 그린다', () => {
    expect(blocks(DIAGRAM, 4, false)).toEqual([[3, 6, true]])
  })

  it('다른 언어, 빈 블록, 닫지 않은 블록은 그리지 않는다', () => {
    expect(blocks('```js\nlet a\n```\n끝', 4)).toEqual([])
    expect(blocks('```mermaid\n```\n끝', 3)).toEqual([])
    expect(blocks('```mermaid\nflowchart LR\n  a --> b', 1)).toEqual([])
  })

  it('인용 안의 블록은 원문과 그린 모양을 함께 보인다', () => {
    expect(blocks('> ```mermaid\n> flowchart LR\n> ```\n\n끝', 5)).toEqual([[3, 3, false]])
  })
})

describe('noteIdFromHref', () => {
  it('UUID 노트 링크만 받는다', () => {
    expect(noteIdFromHref('capsnote:note/0B6F6A1E-3C1D-4A5E-9F2B-7C8D9E0F1A2B')).toBe(
      '0b6f6a1e-3c1d-4a5e-9f2b-7c8d9e0f1a2b',
    )
    expect(noteIdFromHref('<capsnote:note/0b6f6a1e-3c1d-4a5e-9f2b-7c8d9e0f1a2b>')).not.toBeNull()
    expect(noteIdFromHref('capsnote:note/1')).toBeNull()
    expect(
      noteIdFromHref('https://capsnote.art/note/0b6f6a1e-3c1d-4a5e-9f2b-7c8d9e0f1a2b'),
    ).toBeNull()
  })
})
