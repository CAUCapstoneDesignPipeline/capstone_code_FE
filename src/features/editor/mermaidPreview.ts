// mermaid 다이어그램 미리보기. Live Preview의 일부.
// - ```mermaid 코드 블록을 다이어그램으로 그린다. 커서가 블록에 닿으면 원문을 드러내고, 고치는 대로 그 아래에 그린 모양을 함께 보인다.
// - 인용·목록 안의 블록은 줄 앞 기호 때문에 바꿔 그릴 수 없어 언제나 원문과 그 아래 그린 모양을 함께 보인다.
// - 문법이 틀리면 그린 모양 자리에 오류를 보인다. 저장되는 것은 언제나 원문이다.
// - mermaid는 다이어그램을 처음 그릴 때 불러온다 (mermaid 블록이 없는 노트는 받지 않는다).
// - 라이트·다크 테마에 맞춰 그리고, 테마가 바뀌면 화면에 있는 다이어그램을 다시 그린다.
// 여러 줄을 덮어 바꿔 그려야 해서 mathPreview.ts처럼 StateField로 둔다.
import { syntaxTree } from '@codemirror/language'
import { StateField, type EditorState, type Range } from '@codemirror/state'
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view'
import { currentTheme, subscribeTheme, type Theme } from '../../lib/theme'
import { focusedField, focusTracking, selectionTouches } from './editorFocus'

type Mermaid = (typeof import('mermaid'))['default']

let mermaidLoading: Promise<Mermaid> | null = null
/** mermaid를 한 번만 불러온다 */
function loadMermaid(): Promise<Mermaid> {
  mermaidLoading ??= import('mermaid').then((mod) => mod.default)
  return mermaidLoading
}

export type MermaidResult = { svg: string } | { error: string }

/**
 * mermaid 색. 기본 dark 테마는 선 이름표를 밝은 상자로 그려 글이 안 보이므로 base 테마에 앱 색 토큰(index.css)을 넣는다.
 * mermaid가 색을 계산하므로 CSS 변수가 아닌 hex 값으로 둔다. 토큰을 바꾸면 여기도 맞춘다.
 */
const MERMAID_COLORS: Record<Theme, Record<string, string | boolean>> = {
  light: {
    darkMode: false,
    background: '#f7f1e8',
    primaryColor: '#f1eadf',
    primaryTextColor: '#1c1b1a',
    primaryBorderColor: '#cfc8bb',
    secondaryColor: '#e9e1d4',
    tertiaryColor: '#fbf7f0',
    lineColor: '#6e6a63',
    textColor: '#1c1b1a',
    edgeLabelBackground: '#f7f1e8',
  },
  dark: {
    darkMode: true,
    background: '#14100c',
    primaryColor: '#211a14',
    primaryTextColor: '#f7f1e8',
    primaryBorderColor: '#4a4036',
    secondaryColor: '#2e2820',
    tertiaryColor: '#2a221b',
    lineColor: '#a8a5a0',
    textColor: '#f7f1e8',
    edgeLabelBackground: '#14100c',
  },
}

/** mermaid는 한 번에 하나만 그릴 수 있어(전역 설정·임시 요소) 차례로 그린다 */
let queue: Promise<unknown> = Promise.resolve()
let initializedTheme: Theme | null = null
let renderCount = 0
/** 같은 원문·테마는 다시 그리지 않는다 (편집 중 위젯을 새로 만들 때 깜빡이지 않게) */
const cache = new Map<string, Promise<MermaidResult>>()
const CACHE_LIMIT = 50

export function renderMermaid(source: string, theme: Theme): Promise<MermaidResult> {
  const key = `${theme}\n${source}`
  const hit = cache.get(key)
  if (hit) return hit
  const result = queue.then(async (): Promise<MermaidResult> => {
    const mermaid = await loadMermaid()
    if (initializedTheme !== theme) {
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        theme: 'base',
        themeVariables: MERMAID_COLORS[theme],
        fontFamily:
          getComputedStyle(document.documentElement).getPropertyValue('--font-ui') || undefined,
      })
      initializedTheme = theme
    }
    try {
      await mermaid.parse(source)
      const { svg } = await mermaid.render(`cm-lp-mermaid-${++renderCount}`, source)
      return { svg }
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) }
    }
  })
  queue = result
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!)
  cache.set(key, result)
  return result
}

/** 화면에 붙어 있는 다이어그램. 테마가 바뀌면 다시 그린다 */
const mounted = new Map<HTMLElement, { source: string; view: EditorView }>()
let unsubscribeTheme: (() => void) | null = null

function paint(el: HTMLElement, source: string, view: EditorView) {
  const theme = currentTheme()
  el.dataset.theme = theme
  void renderMermaid(source, theme).then((result) => {
    // 그리는 동안 테마가 또 바뀌었거나 위젯이 내려갔으면 버린다
    if (el.dataset.theme !== theme || !mounted.has(el)) return
    el.replaceChildren()
    el.classList.toggle('cm-lp-mermaid-error', 'error' in result)
    if ('svg' in result) {
      el.innerHTML = result.svg
    } else {
      const title = document.createElement('strong')
      title.textContent = '다이어그램을 그리지 못했습니다'
      const detail = document.createElement('span')
      detail.textContent = result.error.split('\n').slice(0, 4).join('\n')
      el.append(title, detail)
    }
    view.requestMeasure()
  })
}

class MermaidWidget extends WidgetType {
  readonly source: string
  constructor(source: string) {
    super()
    this.source = source
  }
  eq(other: MermaidWidget) {
    return other.source === this.source
  }
  toDOM(view: EditorView) {
    const el = document.createElement('div')
    el.className = 'cm-lp-mermaid'
    el.setAttribute('role', 'img')
    el.setAttribute('aria-label', 'mermaid 다이어그램')
    const loading = document.createElement('span')
    loading.className = 'cm-lp-mermaid-loading'
    loading.textContent = '다이어그램을 그리는 중…'
    el.append(loading)
    mounted.set(el, { source: this.source, view })
    unsubscribeTheme ??= subscribeTheme(() => {
      for (const [node, entry] of mounted) paint(node, entry.source, entry.view)
    })
    paint(el, this.source, view)
    return el
  }
  destroy(dom: HTMLElement) {
    mounted.delete(dom)
    if (mounted.size === 0 && unsubscribeTheme) {
      unsubscribeTheme()
      unsubscribeTheme = null
    }
  }
  get estimatedHeight() {
    return 160
  }
  ignoreEvent() {
    return false
  }
}

/** 이 안에는 코드 블록이 없으므로 들어가지 않는다 */
const NO_FENCED_CODE =
  /^(Paragraph|FencedCode|CodeBlock|HTMLBlock|Table|ATXHeading\d|SetextHeading\d)$/

interface MermaidBlock {
  from: number
  to: number
  /** 줄 전체를 차지해 바꿔 그릴 수 있는지 */
  ownsLines: boolean
}

interface MermaidState {
  blocks: MermaidBlock[]
  decorations: DecorationSet
}

function computeMermaid(state: EditorState, focused: boolean): MermaidState {
  const decos: Range<Decoration>[] = []
  const blocks: MermaidBlock[] = []
  const doc = state.doc
  syntaxTree(state).iterate({
    enter(node) {
      if (node.name !== 'FencedCode') return !NO_FENCED_CODE.test(node.name)
      const info = node.node.getChild('CodeInfo')
      const language = info ? doc.sliceString(info.from, info.to).trim().split(/\s+/)[0] : ''
      if (language.toLowerCase() !== 'mermaid') return false
      const first = doc.lineAt(node.from)
      const last = doc.lineAt(node.to)
      // 닫는 ``` 없이 문서 끝까지 이어진 블록은 쓰는 중이므로 그리지 않는다
      if (last.number === first.number || node.node.getChildren('CodeMark').length < 2) return false
      const text = node.node.getChild('CodeText')
      const source = text ? doc.sliceString(text.from, text.to) : ''
      if (!source.trim()) return false
      const block: MermaidBlock = {
        from: first.from,
        to: last.to,
        ownsLines:
          doc.sliceString(first.from, node.from).trim() === '' &&
          doc.sliceString(node.to, last.to).trim() === '',
      }
      blocks.push(block)
      const widget = new MermaidWidget(source)
      if (block.ownsLines && !selectionTouches(state.selection, focused, block)) {
        decos.push(Decoration.replace({ widget, block: true }).range(block.from, block.to))
      } else {
        decos.push(Decoration.widget({ widget, block: true, side: 1 }).range(block.to))
      }
      return false
    },
  })
  return { blocks, decorations: Decoration.set(decos, true) }
}

/** mermaid 장식. 화면 없이 EditorState만으로 계산해 테스트할 수 있다 */
export function buildMermaidDecorations(state: EditorState, focused: boolean): DecorationSet {
  return computeMermaid(state, focused).decorations
}

/** 커서만 움직였을 때는 어느 블록의 "닿음"이 바뀐 경우에만 다시 만든다 */
const mermaidField = StateField.define<MermaidState>({
  create: (state) => computeMermaid(state, false),
  update(value, tr) {
    const focused = tr.state.field(focusedField)
    if (tr.docChanged || syntaxTree(tr.startState) !== syntaxTree(tr.state)) {
      return computeMermaid(tr.state, focused)
    }
    const wasFocused = tr.startState.field(focusedField)
    const changed = value.blocks.some(
      (b) =>
        b.ownsLines &&
        selectionTouches(tr.startState.selection, wasFocused, b) !==
          selectionTouches(tr.state.selection, focused, b),
    )
    return changed ? computeMermaid(tr.state, focused) : value
  },
  provide: (f) => EditorView.decorations.from(f, (value) => value.decorations),
})

/** 포커스가 없으면 커서가 블록 안이어도 그려 보인다 (editorFocus.ts) */
export const mermaidPreview = [focusTracking, mermaidField]
