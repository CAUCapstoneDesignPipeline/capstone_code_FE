// 마크다운 편집기(MarkdownEditor.tsx)의 확장 구성. 화면 없이 목록을 만들어 테스트할 수 있게 따로 둔다.
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { markdown, markdownKeymap, markdownLanguage } from '@codemirror/lang-markdown'
import { Compartment, EditorState, type Extension } from '@codemirror/state'
import { EditorView, keymap, placeholder } from '@codemirror/view'
import { evidenceHighlight } from './evidenceHighlight'
import { livePreview } from './livePreview'
import { mathPreview, mathSyntax } from './mathPreview'
import { mermaidPreview } from './mermaidPreview'
import { openNoteHandler } from './noteLinks'
import { pasteMarkdown } from './pasteMarkdown'
import { reminderMarking, type ReminderAnchor, type ReminderMark } from './reminderMarks'
import { isInsertedRecommendation, recommendDrop } from './recommendDrop'
import { tablePreview } from './tablePreview'

export interface EditorExtensionOptions {
  placeholder: string
  ariaLabel: string
  readOnly: boolean
  onChange: (value: string, inserted: boolean) => void
  onOpenNote: (noteId: string) => void
  onOpenReminder: (mark: ReminderMark, anchor: ReminderAnchor) => void
  onDrop: (recommendationId: string, pos: number) => void
  acceptsDrop: () => boolean
  /**
   * 노트 안에서 찾기 확장 (inNoteFind.ts, 기능 플래그 inNoteFindEnabled). 없으면(플래그 꺼짐) 아예 넣지 않아
   * Ctrl+F가 지금처럼 브라우저의 찾기를 연다
   */
  find?: Extension
}

/** 찾기 확장을 담는 칸. 편집기를 만든 뒤 플래그가 바뀌면 이 칸만 넣거나 비운다 (MarkdownEditor.tsx) */
export const findCompartment = new Compartment()

export function editorExtensions(o: EditorExtensionOptions): Extension[] {
  return [
    history(),
    keymap.of([...markdownKeymap, ...defaultKeymap, ...historyKeymap]),
    // 주소 붙여넣기는 pasteMarkdown이 맡는다 (여러 줄을 고르면 링크로 만들지 않는 등)
    markdown({ base: markdownLanguage, extensions: [mathSyntax], pasteURLAsLink: false }),
    EditorView.lineWrapping,
    placeholder(o.placeholder),
    EditorView.contentAttributes.of({
      'aria-label': o.ariaLabel,
      ...(o.readOnly && { 'aria-readonly': 'true' }),
    }),
    EditorState.readOnly.of(o.readOnly),
    EditorView.updateListener.of((u) => {
      if (!u.docChanged) return
      o.onChange(u.state.doc.toString(), isInsertedRecommendation(u.transactions))
    }),
    livePreview,
    tablePreview,
    mathPreview,
    mermaidPreview,
    openNoteHandler.of(o.onOpenNote),
    pasteMarkdown,
    evidenceHighlight,
    reminderMarking(o.onOpenReminder),
    recommendDrop({ onDrop: o.onDrop, accepts: o.acceptsDrop }),
    ...(o.find ? [findCompartment.of(o.find)] : []),
  ]
}
