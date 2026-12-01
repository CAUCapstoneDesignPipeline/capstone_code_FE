// 노트 링크 `[제목](capsnote:note/<노트 UUID>)`. 다른 노트를 가리키는 링크다 (docs mcp-server-design.md 노트 링크 절).
// 제목이 바뀌어도 id로 찾으므로 링크가 살아 있다. 편집기에서는 ⌘/Ctrl+클릭으로 앱 안에서 그 노트를 연다.
import { Facet } from '@codemirror/state'

const NOTE_LINK = /^capsnote:note\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i

/** 노트 링크 주소면 노트 id(소문자), 아니면 null */
export function noteIdFromHref(raw: string): string | null {
  const match = NOTE_LINK.exec(raw.trim().replace(/^<([\s\S]*)>$/, '$1'))
  return match ? match[1].toLowerCase() : null
}

/** 노트 링크를 눌렀을 때 그 노트를 여는 함수. 편집기를 쓰는 쪽이 넣는다. 없으면 노트 링크는 열리지 않는다 */
export const openNoteHandler = Facet.define<
  (noteId: string) => void,
  ((noteId: string) => void) | null
>({
  combine: (values) => values[0] ?? null,
})
