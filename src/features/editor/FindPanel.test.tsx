import { EditorState } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { FindPanel } from './FindPanel'
import { inNoteFind } from './inNoteFind'

// 제안서 8.3 "읽기 전용 노트": 바꾸기가 보이지 않는다. 창은 화면(EditorView) 없이 상태만으로 그린다
function render(readOnly: boolean) {
  const state = EditorState.create({
    doc: '본문',
    extensions: [inNoteFind(() => ({ dom: {} as HTMLElement })), EditorState.readOnly.of(readOnly)],
  })
  return renderToStaticMarkup(<FindPanel view={{} as EditorView} state={state} />)
}

describe('찾기 창', () => {
  it('고칠 수 있는 노트에는 바꾸기를 여는 단추가 있다', () => {
    const html = render(false)
    expect(html).toContain('바꾸기 열기')
    expect(html).toContain('찾을 내용')
  })

  it('읽기 전용 노트에서는 찾기만 있고 바꾸기 단추·입력칸이 없다', () => {
    const html = render(true)
    expect(html).toContain('찾을 내용')
    expect(html).not.toContain('바꾸기')
  })
})
