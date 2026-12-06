import type { EditorState } from '@codemirror/state'
import type { EditorView, Panel } from '@codemirror/view'
import { createRoot } from 'react-dom/client'
import { FindPanel } from './FindPanel'

/** 찾기 창(FindPanel)을 편집기 위쪽 패널에 그린다 (inNoteFind.ts가 창을 열 때 부른다) */
export function createFindPanel(view: EditorView): Panel {
  const dom = document.createElement('div')
  dom.className = 'cm-capsnote-find'
  const root = createRoot(dom)
  const render = (state: EditorState) => root.render(<FindPanel view={view} state={state} />)
  render(view.state)
  return {
    dom,
    top: true,
    update: (u) => render(u.state),
    // 창 안의 키(Esc)로 닫을 때는 React가 그 이벤트를 처리하는 중이라 다음 차례에 내린다
    destroy: () => window.setTimeout(() => root.unmount()),
  }
}
