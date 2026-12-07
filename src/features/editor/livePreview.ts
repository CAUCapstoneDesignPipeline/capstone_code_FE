// Live Preview (Figma W1-06, Notion 편집 감각 참고)
// 마크다운 원문을 그대로 편집하면서 서식을 입혀 보여준다.
// - 줄 앞 기호(`##`, `-`, `>`, `- [ ]`)는 늘 숨긴다. 기호 뒤에 공백을 치기 전(`##` 입력 중)에만 드러낸다.
//   숨긴 기호는 한 덩어리(atomic)라 커서가 건너뛰고, 글 맨 앞에서 Backspace를 누르면 통째로 지워져 본문이 된다.
// - 글이 없는 제목 줄(`## `)에는 `Header 2` 같은 안내 글을 보이고, 거기서 Backspace를 누르면 줄을 지운다.
// - 줄 안 기호(`**`, `` ` ``, 링크)는 커서가 그 서식에 닿아 있을 때만 드러낸다. 같은 줄의 다른 서식은 그대로 둔다.
// - 이미지(`![alt](url)`)는 그림으로 보인다. 커서가 닿으면 원문을 드러내고 그림은 그 뒤에 둔다.
// - 링크는 ⌘/Ctrl+클릭으로 새 탭에서 연다 (그냥 클릭은 편집). 노트 링크(`capsnote:note/<id>`)는 앱 안에서 그 노트를 연다.
// - callout(`> [!NOTE]`, `> [!TIP]`, `> [!WARNING]`)은 종류별 색 상자로. 커서가 첫 줄에 오면 `[!NOTE]` 원문을 드러낸다.
// - 줄 안 수식(`$x^2$`)은 KaTeX로 그린다. 커서가 닿으면 원문을 드러낸다. 블록 수식은 mathPreview.ts에 있다.
// 저장되는 것은 언제나 마크다운 원문이다. 여기서는 보이는 모양만 바꾼다.
// 표는 여러 줄을 한 덩어리로 바꿔 그려야 해서 tablePreview.ts(StateField)에 따로 있다.
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import {
  Prec,
  RangeSetBuilder,
  type EditorState,
  type Range,
  type StateCommand,
} from '@codemirror/state'
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  keymap,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view'
import type { SyntaxNode, Tree } from '@lezer/common'
import { INSERTED_KNOWLEDGE_FIRST_LINE } from '../../lib/insertedKnowledge'
import { revealRanges, revealTouches } from './editorFocus'
import { MathWidget, mathSource } from './mathPreview'
import { noteIdFromHref, openNoteHandler } from './noteLinks'
import { inKnowledgeQuote } from './tablePreview'

/** 열어도 되는 링크 주소 */
const LINK_PROTOCOLS = ['http:', 'https:', 'mailto:']
/** 불러와 보여도 되는 이미지 주소 */
const IMAGE_PROTOCOLS = ['http:', 'https:']

/**
 * 마크다운 링크 주소를 허용한 프로토콜의 절대 주소로. 아니면 null (javascript: 등을 막는다)
 * 마크다운이 링크로 보는 `<주소>`(괄호 감싼 주소)·`www.…`·`이름@도메인`도 연다.
 */
export function safeUrl(raw: string, protocols: readonly string[]): string | null {
  let target = raw.trim().replace(/^<([\s\S]*)>$/, '$1')
  if (/^www\./i.test(target)) target = `https://${target}`
  else if (/^[^\s@/:<>]+@[^\s@/:<>]+\.[^\s@/:<>]+$/.test(target)) target = `mailto:${target}`
  try {
    const url = new URL(target)
    return protocols.includes(url.protocol) ? url.href : null
  } catch {
    return null
  }
}

/** 열어도 되는 링크 주소. 노트 링크는 `capsnote:note/<id>` 그대로, 그 밖에는 safeUrl */
export function linkHref(raw: string): string | null {
  const noteId = noteIdFromHref(raw)
  return noteId ? `capsnote:note/${noteId}` : safeUrl(raw, LINK_PROTOCOLS)
}

const MOD_KEY =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘' : 'Ctrl'

class BulletWidget extends WidgetType {
  eq() {
    return true
  }
  toDOM() {
    const span = document.createElement('span')
    span.className = 'cm-lp-bullet'
    span.textContent = '•'
    return span
  }
}

/**
 * `- [ ]` 할 일 체크박스. 누르거나 Tab으로 가서 Space를 누르면 원문의 `[ ]`·`[x]`를 바꾼다.
 * 원문 기호는 숨긴 덩어리라 키보드로는 이 체크박스로만 바꿀 수 있으므로 Tab 순서에 둔다.
 */
class CheckboxWidget extends WidgetType {
  readonly checked: boolean
  constructor(checked: boolean) {
    super()
    this.checked = checked
  }
  eq(other: CheckboxWidget) {
    return other.checked === this.checked
  }
  toDOM(view: EditorView) {
    const box = document.createElement('input')
    box.type = 'checkbox'
    box.className = 'cm-lp-checkbox'
    this.updateDOM(box)
    // 마우스로 누를 때는 포커스를 편집기에 둔다 (키보드 포커스는 그대로 받는다)
    box.addEventListener('mousedown', (e) => e.preventDefault())
    // 클릭과 Space 모두 click으로 온다. 브라우저가 바꾼 체크 상태를 그대로 두고 원문만 맞춘다.
    // 요소는 updateDOM으로 계속 쓰므로 체크 여부는 위젯(this)이 아니라 원문에서 읽는다.
    box.addEventListener('click', (e) => {
      // 읽기 전용 편집기(연결된 노트)에서는 체크 상태를 바꾸지 않는다
      if (view.state.readOnly) {
        e.preventDefault()
        return
      }
      const pos = view.posAtDOM(box)
      const marker = view.state.doc.sliceString(pos, pos + 3)
      if (!/^\[[ xX]\]$/.test(marker)) return
      view.dispatch({
        changes: { from: pos + 1, to: pos + 2, insert: marker === '[ ]' ? 'x' : ' ' },
      })
    })
    return box
  }
  /** 체크할 때 요소를 새로 만들지 않아 Space로 바꾼 뒤에도 키보드 포커스가 남는다 */
  updateDOM(dom: HTMLElement) {
    const box = dom as HTMLInputElement
    box.checked = this.checked
    box.setAttribute('aria-label', this.checked ? '완료한 할 일' : '할 일')
    return true
  }
  ignoreEvent() {
    return true
  }
}

/** 글이 없는 제목 줄의 안내 글 (`Header 2`). 문서에는 들어가지 않는다 */
class HeadingPlaceholderWidget extends WidgetType {
  readonly level: number
  constructor(level: number) {
    super()
    this.level = level
  }
  eq(other: HeadingPlaceholderWidget) {
    return other.level === this.level
  }
  toDOM() {
    const span = document.createElement('span')
    span.className = 'cm-lp-heading-placeholder'
    span.setAttribute('aria-hidden', 'true')
    span.textContent = `Header ${this.level}`
    return span
  }
}

/**
 * 이미지 `![alt](url)`. 그림을 못 불러오면 alt 글을 보인다.
 * 누르면 편집기가 커서를 옮기도록(ignoreEvent false) 해서, 커서가 닿으면 원문이 드러난다.
 */
class ImageWidget extends WidgetType {
  readonly src: string
  readonly alt: string
  constructor(src: string, alt: string) {
    super()
    this.src = src
    this.alt = alt
  }
  eq(other: ImageWidget) {
    return other.src === this.src && other.alt === this.alt
  }
  toDOM(view: EditorView) {
    const wrap = document.createElement('span')
    wrap.className = 'cm-lp-image'
    const img = document.createElement('img')
    img.src = this.src
    img.alt = this.alt
    img.loading = 'lazy'
    img.referrerPolicy = 'no-referrer'
    // 그림이 들어오면 줄 높이가 바뀌므로 편집기에 다시 재게 한다
    img.addEventListener('load', () => view.requestMeasure())
    img.addEventListener('error', () => {
      wrap.classList.add('cm-lp-image-broken')
      wrap.textContent = this.alt || '이미지를 불러오지 못했습니다'
      view.requestMeasure()
    })
    wrap.append(img)
    return wrap
  }
  ignoreEvent() {
    return false
  }
}

export type CalloutKind = 'note' | 'tip' | 'warning'

/** callout 첫 줄 `> [!NOTE] 제목`. 종류는 대소문자를 가리지 않는다 */
const CALLOUT_LINE = /^(\s*>\s*)(\[!(NOTE|TIP|WARNING)\])(.*)$/i

const CALLOUT_LABELS: Record<CalloutKind, string> = { note: '참고', tip: '팁', warning: '주의' }

/** 아이콘 path (16×16, 선) */
const CALLOUT_ICONS: Record<CalloutKind, string> = {
  note: 'M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM8 7v4.5M8 4.6v.1',
  tip: 'M5.5 12h5M6.5 14.5h3M8 1.5a4.5 4.5 0 0 0-2.6 8.2c.4.3.6.8.6 1.3V12h4v-1c0-.5.2-1 .6-1.3A4.5 4.5 0 0 0 8 1.5Z',
  warning: 'M8 1.8 15 14H1L8 1.8ZM8 6.5v3.8M8 12v.1',
}

/** callout 첫 줄의 `[!NOTE]` 자리에 보이는 아이콘과 이름 */
class CalloutLabelWidget extends WidgetType {
  readonly kind: CalloutKind
  constructor(kind: CalloutKind) {
    super()
    this.kind = kind
  }
  eq(other: CalloutLabelWidget) {
    return other.kind === this.kind
  }
  toDOM() {
    const label = document.createElement('span')
    label.className = 'cm-lp-callout-label'
    const svgNs = 'http://www.w3.org/2000/svg'
    const icon = document.createElementNS(svgNs, 'svg')
    icon.setAttribute('viewBox', '0 0 16 16')
    icon.setAttribute('aria-hidden', 'true')
    icon.classList.add('cm-lp-callout-icon')
    const path = document.createElementNS(svgNs, 'path')
    path.setAttribute('d', CALLOUT_ICONS[this.kind])
    icon.append(path)
    label.append(icon, CALLOUT_LABELS[this.kind])
    return label
  }
  ignoreEvent() {
    return false
  }
}

/** `## `처럼 기호와 공백만 있고 글이 없는 제목 줄 */
const EMPTY_HEADING = /^ {0,3}#{1,6}[ \t]+$/

/** 원문 기호를 숨긴다 */
const hide = Decoration.replace({})
/** 글머리표 `-`·`*`·`+`를 •로 바꿔 보여준다 */
const bullet = Decoration.replace({ widget: new BulletWidget() })
const checkbox = (checked: boolean) => Decoration.replace({ widget: new CheckboxWidget(checked) })
const mark = (cls: string) => Decoration.mark({ class: cls })
const line = (cls: string) => Decoration.line({ class: cls })

/** 빈 인용 줄 (`>`만 있는 줄). 넣은 추천 지식 블록에서 줄을 나누는 데 쓴다 */
const EMPTY_QUOTE_LINE = /^\s*>\s*$/

/**
 * 넣은 추천 지식 블록의 한 줄. i는 빈 인용 줄을 뺀 순번 (0: 라벨, 1: 결론, 그 뒤: A·B·외부 지식·URL).
 * 빈 인용 줄(gap)은 줄 사이를 좁게 띄우기만 한다.
 */
function knowledgeLineClass(i: number, gap: boolean, isFirst: boolean, isLast: boolean): string {
  const classes = ['cm-lp-knowledge']
  if (gap) classes.push('cm-lp-knowledge-gap')
  else if (i === 0) classes.push('cm-lp-knowledge-label')
  else if (i === 1) classes.push('cm-lp-knowledge-conclusion')
  if (isFirst) classes.push('cm-lp-knowledge-top')
  if (isLast) classes.push('cm-lp-knowledge-bottom')
  return classes.join(' ')
}

const INLINE_MARKS: Record<string, string> = {
  StrongEmphasis: 'cm-lp-strong',
  Emphasis: 'cm-lp-em',
  Strikethrough: 'cm-lp-strike',
  InlineCode: 'cm-lp-code',
  Link: 'cm-lp-link',
  Autolink: 'cm-lp-link',
}

/** URL 노드가 이 안에 있으면 따로 다룬다. 그 밖의 URL은 GFM 맨 주소(`https://…`)다 */
const URL_OWNERS = new Set(['Link', 'Image', 'Autolink', 'LinkReference'])

/** 링크 서식. 마우스를 올리면 주소와 여는 법을 보인다. 노트 링크는 주소 대신 "노트 열기"로 */
function linkMark(url: string | null) {
  if (!url) return mark('cm-lp-link')
  if (noteIdFromHref(url)) {
    return Decoration.mark({
      class: 'cm-lp-link cm-lp-note-link',
      attributes: { title: `${MOD_KEY}+클릭으로 이 노트 열기` },
    })
  }
  return Decoration.mark({
    class: 'cm-lp-link',
    attributes: { title: `${url}\n${MOD_KEY}+클릭으로 열기` },
  })
}

/** 커서·선택(포커스가 있을 때)과 펼쳐 보일 구간(editorFocus.ts revealRanges)이 걸친 줄 번호 */
function activeLines(state: EditorState, focused: boolean): Set<number> {
  const lines = new Set<number>()
  const ranges = [...(focused ? state.selection.ranges : []), ...state.facet(revealRanges)]
  for (const r of ranges) {
    const first = state.doc.lineAt(r.from).number
    const last = state.doc.lineAt(r.to).number
    for (let n = first; n <= last; n++) lines.add(n)
  }
  return lines
}

/**
 * from~to 범위의 Live Preview 장식을 만든다. 화면(EditorView) 없이 EditorState만으로 계산해 테스트할 수 있다.
 * focused가 false면(편집기에 포커스가 없으면) 커서가 있어도 원문 기호를 드러내지 않는다.
 */
export function buildDecorations(
  state: EditorState,
  { from = 0, to = state.doc.length, focused = true } = {},
): DecorationSet {
  const tree = ensureSyntaxTree(state, to, 200) ?? syntaxTree(state)
  const active = activeLines(state, focused)
  const doc = state.doc
  const decos: Range<Decoration>[] = []
  /** 코드 블록 안의 줄 (빈 줄을 줄이지 않는다) */
  const codeLines = new Set<number>()
  /** callout 첫 줄의 `[!NOTE]` 범위. 그 안의 `[…]`을 링크로 그리지 않는다 */
  const calloutMarkers: { from: number; to: number }[] = []
  const inCalloutMarker = (start: number, end: number) =>
    calloutMarkers.some((m) => start >= m.from && end <= m.to)

  /** 커서·선택이 start~end에 닿아 있는지 (양 끝 포함) */
  const touches = (start: number, end: number) =>
    (focused && state.selection.ranges.some((r) => r.from <= end && r.to >= start)) ||
    revealTouches(state, start, end)
  /** pos 바로 뒤가 공백이면 그 공백까지 (`## 제목`, `> 인용`의 기호 뒤 공백) */
  const withSpace = (end: number) => (doc.sliceString(end, end + 1) === ' ' ? end + 1 : end)
  /** 줄 앞 기호를 드러낼지: 커서가 있는 줄이고 기호가 줄 끝일 때만 (`##` 입력 중, 공백을 치면 숨긴다) */
  const writingMark = (end: number) => {
    const l = doc.lineAt(end)
    return active.has(l.number) && end === l.to
  }
  /** 줄 앞 기호(뒤 공백까지)를 숨기거나 deco로 바꿔 그린다. 쓰는 중이면 그대로 둔다 */
  const replaceBlockMark = (start: number, end: number, deco: Decoration = hide) => {
    if (!writingMark(end)) decos.push(deco.range(start, withSpace(end)))
  }

  tree.iterate({
    from,
    to,
    enter(node) {
      const name = node.name
      const parentNode = node.node.parent
      if (
        calloutMarkers.length > 0 &&
        name !== 'Blockquote' &&
        inCalloutMarker(node.from, node.to)
      ) {
        return false
      }

      const heading = /^(ATX|Setext)Heading([1-6])$/.exec(name)
      if (heading) {
        const level = Number(heading[2])
        const headingLine = line(`cm-lp-h${Math.min(level, 4)}`)
        if (heading[1] === 'Setext') {
          // 글이 여러 줄일 수 있다. 밑줄(`===`·`---`) 줄은 HeaderMark에서 다룬다
          const underline = node.node.getChild('HeaderMark')
          const textEnd = underline ? doc.lineAt(underline.from).from - 1 : node.to
          for (let pos = node.from; pos <= textEnd;) {
            const l = doc.lineAt(pos)
            decos.push(headingLine.range(l.from))
            pos = l.to + 1
          }
          return
        }
        const l = doc.lineAt(node.from)
        decos.push(headingLine.range(l.from))
        if (EMPTY_HEADING.test(l.text)) {
          const placeholder = new HeadingPlaceholderWidget(level)
          decos.push(Decoration.widget({ widget: placeholder, side: 1 }).range(l.to))
        }
        return
      }

      if (name === 'Image') {
        decorateImage(node.node)
        return false
      }

      if (name === 'InlineMath') {
        decorateInlineMath(node.node)
        return false
      }

      // 표는 tablePreview가 표로 그리거나, 고정폭 원문으로 칸을 맞춰 보인다. 칸 안 기호를 숨기면 칸이 어긋난다
      if (name === 'Table') {
        // 넣은 지식 블록 안의 대응 표: 첫 줄의 인용 기호는 블록의 것(Blockquote 바로 아래)이라 숨겨지고,
        // 둘째 줄부터의 인용 기호는 표 안에 있다. 원문이 드러났을 때 칸이 어긋나지 않게 이 기호들도 똑같이 숨긴다
        if (inKnowledgeQuote(state, node.node)) {
          for (let c = node.node.firstChild; c; c = c.nextSibling)
            if (c.name === 'QuoteMark') replaceBlockMark(c.from, c.to)
        }
        return false
      }

      if (name === 'Escape') {
        // `\*`의 \는 커서가 닿을 때만
        if (!touches(node.from, node.to)) decos.push(hide.range(node.from, node.from + 1))
        return
      }

      if (name === 'URL' && !(parentNode && URL_OWNERS.has(parentNode.name))) {
        const url = doc.sliceString(node.from, node.to)
        decos.push(linkMark(safeUrl(url, LINK_PROTOCOLS)).range(node.from, node.to))
        return
      }

      if (name in INLINE_MARKS) {
        if (node.from < node.to) {
          const target =
            name === 'Link' || name === 'Autolink' ? linkTarget(state, node.node) : null
          const deco =
            name === 'Link' || name === 'Autolink'
              ? linkMark(target && (linkHref(target) ?? target))
              : mark(INLINE_MARKS[name])
          decos.push(deco.range(node.from, node.to))
        }
        return
      }

      switch (name) {
        case 'HeaderMark': {
          const l = doc.lineAt(node.from)
          if (parentNode?.name.startsWith('SetextHeading')) {
            // 밑줄 줄: 커서가 있으면 흐리게 드러내고, 없으면 줄째 접는다
            if (active.has(l.number)) {
              decos.push(line('cm-lp-setext-mark').range(l.from))
            } else {
              decos.push(line('cm-lp-setext-hidden').range(l.from))
              if (l.from < l.to) decos.push(hide.range(l.from, l.to))
            }
            return
          }
          if (doc.sliceString(l.from, node.from).trim() === '') {
            replaceBlockMark(node.from, node.to)
          } else if (!active.has(l.number)) {
            // 닫는 `##`(`## 제목 ##`)은 앞 공백까지 숨긴다
            const start =
              doc.sliceString(node.from - 1, node.from) === ' ' ? node.from - 1 : node.from
            decos.push(hide.range(start, node.to))
          }
          return
        }
        case 'EmphasisMark':
        case 'StrikethroughMark':
        case 'CodeMark':
        case 'LinkMark':
        case 'LinkLabel':
        case 'URL':
        case 'LinkTitle':
          // 커서가 닿은 서식 하나만 기호를 드러낸다. `<주소>`는 주소가 곧 글이라 <>만 숨긴다
          if (parentNode && parentNode.name in INLINE_MARKS) {
            if (name === 'URL' && parentNode.name === 'Autolink') return
            if (!touches(parentNode.from, parentNode.to)) decos.push(hide.range(node.from, node.to))
          }
          return
        case 'ListMark':
          // 항목 사이를 띄운다 (FE #160)
          decos.push(line('cm-lp-list-item').range(doc.lineAt(node.from).from))
          // 번호 목록(1.)은 그대로 둔다 (W1-06)
          if (parentNode?.parent?.name !== 'BulletList') return
          if (parentNode.getChild('Task')) replaceBlockMark(node.from, node.to)
          else if (!writingMark(node.to)) decos.push(bullet.range(node.from, node.to))
          return
        case 'TaskMarker': {
          const checked = /x/i.test(doc.sliceString(node.from, node.to))
          replaceBlockMark(node.from, node.to, checkbox(checked))
          if (checked) decos.push(line('cm-lp-task-done').range(doc.lineAt(node.from).from))
          return
        }
        case 'QuoteMark':
          replaceBlockMark(node.from, node.to)
          return
        case 'Blockquote': {
          // 추천 카드를 넣은 블록(첫 줄이 "**새로 이해한 지식**")은 W3-22c 모양으로 (Issue #43)
          const first = doc.lineAt(node.from)
          const last = doc.lineAt(node.to)
          const callout = CALLOUT_LINE.exec(first.text)
          if (callout) {
            decorateCallout(first.number, last.number, callout)
            return
          }
          const knowledge = INSERTED_KNOWLEDGE_FIRST_LINE.test(first.text)
          let row = 0
          for (let pos = node.from; pos <= node.to;) {
            const l = doc.lineAt(pos)
            const gap = EMPTY_QUOTE_LINE.test(l.text)
            const cls = knowledge
              ? knowledgeLineClass(row, gap, l.number === first.number, l.number === last.number)
              : 'cm-lp-quote'
            decos.push(line(cls).range(l.from))
            if (!gap) row++
            pos = l.to + 1
          }
          return
        }
        case 'HorizontalRule': {
          // `---`은 구분선으로. 커서가 그 줄에 오면 원문
          const l = doc.lineAt(node.from)
          if (active.has(l.number)) return
          decos.push(line('cm-lp-hr').range(l.from))
          decos.push(hide.range(node.from, node.to))
          return
        }
        case 'FencedCode':
          decorateFencedCode(node.from, node.to)
          return false
      }
    },
  })

  /**
   * 이미지: 커서가 닿지 않으면 원문을 그림으로 바꾼다. 닿으면 원문을 흐리게 드러내고 그림은 바로 뒤에 둔다
   * (편집하는 동안 그림이 사라졌다 나타나며 줄이 출렁이지 않게). 주소가 http(s)가 아니면 원문만 둔다.
   */
  function decorateImage(image: SyntaxNode) {
    const urlNode = image.getChild('URL')
    const src = urlNode && safeUrl(doc.sliceString(urlNode.from, urlNode.to), IMAGE_PROTOCOLS)
    if (!src) return
    const closeBracket = image.getChildren('LinkMark')[1]
    const alt = closeBracket ? doc.sliceString(image.from + 2, closeBracket.from) : ''
    const widget = new ImageWidget(src, alt)
    if (touches(image.from, image.to)) {
      decos.push(mark('cm-lp-image-src').range(image.from, image.to))
      decos.push(Decoration.widget({ widget, side: 1 }).range(image.to))
    } else {
      decos.push(Decoration.replace({ widget }).range(image.from, image.to))
    }
  }

  /**
   * callout: 줄마다 종류별 상자 줄 클래스. 첫 줄의 `[!NOTE]`은 커서가 그 줄에 없으면 아이콘과 이름으로 바꾼다.
   * `> [!NOTE] 제목`처럼 뒤에 글이 있으면 그 글이 상자 제목이다.
   */
  function decorateCallout(firstLine: number, lastLine: number, match: RegExpExecArray) {
    const kind = match[3].toLowerCase() as CalloutKind
    const first = doc.line(firstLine)
    const markerFrom = first.from + match[1].length
    const markerTo = markerFrom + match[2].length
    calloutMarkers.push({ from: markerFrom, to: markerTo })
    for (let n = firstLine; n <= lastLine; n++) {
      const classes = ['cm-lp-callout', `cm-lp-callout-${kind}`]
      if (n === firstLine) classes.push('cm-lp-callout-title')
      if (n === lastLine) classes.push('cm-lp-callout-bottom')
      decos.push(line(classes.join(' ')).range(doc.line(n).from))
    }
    if (active.has(firstLine)) {
      decos.push(mark('cm-lp-callout-marker').range(markerFrom, markerTo))
      return
    }
    // `[!NOTE]` 뒤 공백까지 아이콘·이름으로 바꾼다
    const end = doc.sliceString(markerTo, markerTo + 1) === ' ' ? markerTo + 1 : markerTo
    decos.push(Decoration.replace({ widget: new CalloutLabelWidget(kind) }).range(markerFrom, end))
  }

  /** 줄 안 수식: 커서가 닿으면 원문, 아니면 그린 수식. `$$…$$`은 큰 수식(디스플레이 스타일)으로 글 사이에 둔다 */
  function decorateInlineMath(math: SyntaxNode) {
    if (touches(math.from, math.to)) {
      decos.push(mark('cm-lp-math-src').range(math.from, math.to))
      return
    }
    const display = doc.sliceString(math.from, math.from + 2) === '$$'
    const widget = new MathWidget(mathSource(state, math), display, false)
    decos.push(Decoration.replace({ widget }).range(math.from, math.to))
  }

  /** 코드 블록: 모든 줄에 배경. 커서가 블록 밖이면 ``` 줄은 글자를 숨기고 여백으로만 남긴다 */
  function decorateFencedCode(start: number, end: number) {
    const first = doc.lineAt(start)
    const last = doc.lineAt(end)
    let blockActive = false
    for (let n = first.number; n <= last.number; n++) if (active.has(n)) blockActive = true
    const closed = last.number > first.number && /^\s*(`{3,}|~{3,})/.test(last.text)

    for (let n = first.number; n <= last.number; n++) {
      codeLines.add(n)
      const l = doc.line(n)
      const isFence = n === first.number || (closed && n === last.number)
      const classes = ['cm-lp-codeblock']
      if (n === first.number) classes.push('cm-lp-code-top')
      if (n === last.number) classes.push('cm-lp-code-bottom')
      if (isFence && !blockActive) {
        classes.push('cm-lp-fence-hidden')
        if (l.from < l.to) decos.push(hide.range(l.from, l.to))
      }
      decos.push(line(classes.join(' ')).range(l.from))
    }
  }

  // 블록 사이 빈 줄은 줄인 높이로 (FE #160 블록 간격 16). 커서가 와도 높이가 같아 줄이 튀지 않는다
  const firstLine = doc.lineAt(from).number
  const lastLine = doc.lineAt(to).number
  for (let n = firstLine; n <= lastLine; n++) {
    const l = doc.line(n)
    if (l.length === 0 && !codeLines.has(n)) {
      decos.push(line('cm-lp-blank').range(l.from))
    }
  }

  return Decoration.set(decos, true)
}

/** 링크 참조 이름 비교용 (대소문자·공백 차이를 무시한다) */
const normalizeLabel = (label: string) =>
  label
    .replace(/^\[|\]$/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()

/** 링크 참조 정의는 이 안에 없으므로 들어가지 않는다 */
const NO_REFERENCES =
  /^(Paragraph|FencedCode|CodeBlock|HTMLBlock|Table|ATXHeading\d|SetextHeading\d)$/

/** 구문 트리마다 한 번만 모은 `[이름]: 주소` 정의 (커서만 움직이면 트리가 같아 다시 모으지 않는다) */
const referenceCache = new WeakMap<Tree, Map<string, string>>()

function referenceUrl(state: EditorState, label: string): string | null {
  const tree = syntaxTree(state)
  let refs = referenceCache.get(tree)
  if (!refs) {
    const found = new Map<string, string>()
    tree.iterate({
      enter(node) {
        if (NO_REFERENCES.test(node.name)) return false
        if (node.name !== 'LinkReference') return
        const name = node.node.getChild('LinkLabel')
        const url = node.node.getChild('URL')
        // 같은 이름이 여럿이면 처음 것 (CommonMark)
        const key = name && normalizeLabel(state.sliceDoc(name.from, name.to))
        if (key && url && !found.has(key)) found.set(key, state.sliceDoc(url.from, url.to))
        return false
      },
    })
    refs = found
    referenceCache.set(tree, refs)
  }
  return refs.get(normalizeLabel(label)) ?? null
}

/** Link·Autolink 노드가 가리키는 주소 원문. `[글][1]`·`[글][]`·`[글]` 참조 링크도 정의를 찾아 푼다 */
function linkTarget(state: EditorState, link: SyntaxNode): string | null {
  const url = link.getChild('URL')
  if (url) return state.sliceDoc(url.from, url.to)
  if (link.name !== 'Link') return null
  const label = link.getChild('LinkLabel')
  if (label && label.to - label.from > 2)
    return referenceUrl(state, state.sliceDoc(label.from, label.to))
  // `[글][]`·`[글]`: 글 자체가 이름
  const close = link.getChildren('LinkMark')[1]
  return close ? referenceUrl(state, state.sliceDoc(link.from + 1, close.from)) : null
}

/** pos에 있는 링크(링크·<주소>·맨 주소)의 열어도 되는 주소. 없으면 null */
export function linkAt(state: EditorState, pos: number): string | null {
  const tree = syntaxTree(state)
  for (const side of [1, -1] as const) {
    for (let n: SyntaxNode | null = tree.resolveInner(pos, side); n; n = n.parent) {
      if (n.name === 'Link' || n.name === 'Autolink') {
        const target = linkTarget(state, n)
        return target && linkHref(target)
      }
      if (n.name === 'URL' && !(n.parent && URL_OWNERS.has(n.parent.name))) {
        return safeUrl(state.sliceDoc(n.from, n.to), LINK_PROTOCOLS)
      }
    }
  }
  return null
}

/**
 * ⌘/Ctrl+클릭한 곳이 링크면 새 탭에서 연다. 노트 링크는 openNoteHandler로 앱 안에서 연다.
 * 링크가 아니면 편집기 기본 동작(커서 추가)에 맡긴다
 */
const openLinkOnModClick = EditorView.domEventHandlers({
  mousedown(event, view) {
    // Mac의 Ctrl+클릭은 우클릭 메뉴라서 ⌘만 본다
    if (event.button !== 0 || !(MOD_KEY === '⌘' ? event.metaKey : event.ctrlKey)) return false
    const pos = view.posAtCoords({ x: event.clientX, y: event.clientY })
    if (pos == null) return false
    const href = linkAt(view.state, pos)
    if (!href) return false
    event.preventDefault()
    const noteId = noteIdFromHref(href)
    if (noteId) view.state.facet(openNoteHandler)?.(noteId)
    else window.open(href, '_blank', 'noopener,noreferrer')
    return true
  },
})

/** 숨기거나 바꿔 그린 범위만 골라낸다. 커서는 이 안에 들어가지 않고, Backspace·Delete는 통째로 지운다 */
export function atomicRanges(decorations: DecorationSet): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>()
  for (const it = decorations.iter(); it.value; it.next()) {
    if (it.from < it.to && !(it.value.spec as { class?: string }).class) {
      builder.add(it.from, it.to, it.value)
    }
  }
  return builder.finish()
}

/** 화면에 보이는 부분만 계산하고, 입력·커서 이동·스크롤·구문 분석 진행 때 다시 계산한다 */
const livePreviewPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet
    atomic: DecorationSet
    constructor(view: EditorView) {
      this.decorations = build(view)
      this.atomic = atomicRanges(this.decorations)
    }
    update(u: ViewUpdate) {
      if (
        u.docChanged ||
        u.viewportChanged ||
        u.selectionSet ||
        u.focusChanged ||
        u.startState.facet(revealRanges) !== u.state.facet(revealRanges) ||
        syntaxTree(u.startState) !== syntaxTree(u.state)
      ) {
        this.decorations = build(u.view)
        this.atomic = atomicRanges(this.decorations)
      }
    }
  },
  { decorations: (v) => v.decorations },
)

function build(view: EditorView) {
  const { from, to } = view.viewport
  return buildDecorations(view.state, { from, to, focused: view.hasFocus })
}

/**
 * 글이 없는 제목 줄(`## `)에서 Backspace: 줄을 통째로 지우고 커서를 앞 줄 끝으로 옮긴다.
 * 글이 있는 제목은 글자를 지우는 기본 동작을 따르므로, 마지막 글자를 지우면 빈 제목 줄로 남는다.
 * 구문 트리에서 제목인 줄만 지운다 (코드 블록 안의 `# `는 그대로 둔다).
 */
export const deleteEmptyHeadingLine: StateCommand = ({ state, dispatch }) => {
  const sel = state.selection.main
  if (state.selection.ranges.length > 1 || !sel.empty) return false
  const l = state.doc.lineAt(sel.head)
  if (!EMPTY_HEADING.test(l.text)) return false
  let isHeading = false
  const tree = ensureSyntaxTree(state, l.to, 50) ?? syntaxTree(state)
  tree.iterate({
    from: l.from,
    to: l.to,
    enter(node) {
      if (/^ATXHeading[1-6]$/.test(node.name) && node.from >= l.from) isHeading = true
      return !isHeading
    },
  })
  if (!isHeading) return false
  const from = l.number > 1 ? l.from - 1 : l.from
  const to = l.number > 1 || l.to === state.doc.length ? l.to : l.to + 1
  dispatch(
    state.update({
      changes: { from, to },
      selection: { anchor: from },
      scrollIntoView: true,
      userEvent: 'delete.backward',
    }),
  )
  return true
}

export const livePreview = [
  livePreviewPlugin,
  // markdownKeymap의 Backspace(기호 지우기)보다 먼저
  Prec.high(keymap.of([{ key: 'Backspace', run: deleteEmptyHeadingLine }])),
  EditorView.atomicRanges.of((view) => view.plugin(livePreviewPlugin)?.atomic ?? Decoration.none),
  openLinkOnModClick,
]
