import { ensureSyntaxTree } from '@codemirror/language'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { getSearchQuery, search, searchPanelOpen } from '@codemirror/search'
import { EditorSelection, EditorState, type Extension } from '@codemirror/state'
import { keymap, type KeyBinding } from '@codemirror/view'
import { describe, expect, it } from 'vitest'
import { revealRanges } from './editorFocus'
import { editorExtensions, findCompartment, type EditorExtensionOptions } from './editorExtensions'
import {
  COUNT_LIMIT,
  CompositionGate,
  applyQuerySpec,
  countLabel,
  countMatches,
  findMatch,
  findReveal,
  inNoteFind,
  makeQuery,
  matchIndex,
  normalizeQuery,
  replaceAllSpec,
  replaceOneSpec,
  setFindReveal,
  stepSpec,
} from './inNoteFind'
import { buildDecorations } from './livePreview'
import { buildMathDecorations, MathWidget, mathSyntax } from './mathPreview'
import { buildMermaidDecorations } from './mermaidPreview'
import { buildTableDecorations } from './tablePreview'

function stateOf(doc: string, extra: Extension[] = [], cursor = 0) {
  const state = EditorState.create({
    doc,
    selection: EditorSelection.cursor(cursor),
    extensions: [
      markdown({ base: markdownLanguage, extensions: [mathSyntax] }),
      search({ literal: true }),
      findReveal,
      ...extra,
    ],
  })
  ensureSyntaxTree(state, doc.length, 5000)
  return state
}

/** 첫 일치를 고르고 펼친 상태 */
function revealed(doc: string, text: string) {
  const state = stateOf(doc)
  const { spec, match } = applyQuerySpec(state, makeQuery(text, false), 0)
  expect(match).not.toBeNull()
  const next = state.update(spec).state
  ensureSyntaxTree(next, doc.length, 5000)
  return next
}

describe('검색어 정규화와 한글 조합', () => {
  it('자모가 풀린 검색어를 NFC로 맞춰 원문(NFC)에서 찾는다', () => {
    const decomposed = '간한' // "간한"을 자모로 푼 것
    expect(normalizeQuery(decomposed)).toBe('간한')
    const query = makeQuery(decomposed, false)
    expect(query.search).toBe('간한')
    expect(findMatch(stateOf('재시도 간한 정책'), query, 0, 1, true)).toEqual({ from: 4, to: 6 })
  })

  it('바꿀 말도 NFC로 맞춘다', () => {
    expect(makeQuery('a', false, '가').replace).toBe('가')
  })

  it('조합하는 동안에는 찾지 않고 조합이 끝난 뒤 그 값으로 찾는다', () => {
    const gate = new CompositionGate()
    expect(gate.input('ㅎ')).toBe('ㅎ')
    gate.start()
    expect(gate.input('ㅎ')).toBeNull()
    expect(gate.input('하')).toBeNull()
    expect(gate.end('한')).toBe('한')
    expect(gate.composing).toBe(false)
    // 브라우저가 input 이벤트에 isComposing을 실어 보낸 경우도 기다린다
    expect(gate.input('한ㄱ', true)).toBeNull()
    expect(gate.input('한글')).toBe('한글')
  })
})

describe('일치 수와 몇 번째', () => {
  const doc = '인덱스 a 인덱스 b 인덱스'

  it('모든 일치를 세고 고른 일치가 몇 번째인지 보인다', () => {
    const state = stateOf(doc)
    const count = countMatches(state, makeQuery('인덱스', false))
    expect(count).toEqual({
      ranges: [
        { from: 0, to: 3 },
        { from: 6, to: 9 },
        { from: 12, to: 15 },
      ],
      capped: false,
    })
    expect(countLabel(count, matchIndex(count.ranges, { from: 6, to: 9 }))).toBe('3개 중 2번째')
    expect(countLabel(count, matchIndex(count.ranges, { from: 4, to: 5 }))).toBe('3개')
    expect(countLabel(countMatches(state, makeQuery('없는 말', false)), 0)).toBe('일치하는 곳 없음')
  })

  it('대소문자 구분을 고를 수 있다', () => {
    const state = stateOf('Retry retry RETRY')
    expect(countMatches(state, makeQuery('retry', false)).ranges).toHaveLength(3)
    expect(countMatches(state, makeQuery('retry', true)).ranges).toEqual([{ from: 6, to: 11 }])
  })

  it('상한을 넘으면 거기서 멈추고 "이상"을 붙인다', () => {
    const count = countMatches(stateOf('ab'.repeat(10)), makeQuery('a', false), { limit: 4 })
    expect(count.ranges).toHaveLength(4)
    expect(count.capped).toBe(true)
    expect(countLabel(count, 2)).toBe('4개 이상 중 2번째')
  })

  it('시간 상한을 넘으면 거기까지 센 수로 멈춘다', () => {
    let t = 0
    const count = countMatches(stateOf('가'.repeat(1000)), makeQuery('가', false), {
      limit: 10_000,
      budgetMs: 25,
      now: () => (t += 10),
    })
    expect(count.capped).toBe(true)
    expect(count.ranges.length).toBeLessThan(1000)
  })

  it('5만 자 노트에서 흔한 글자를 세도 정해 둔 시간 안에 끝난다', () => {
    const line = '네트워크의 재시도 정책은 멱등성을 전제로 한다. 인덱스는 다르다.\n'
    const doc = line.repeat(Math.ceil(50_000 / line.length)).slice(0, 50_000)
    const state = stateOf(doc)
    const started = performance.now()
    const count = countMatches(state, makeQuery('다', false))
    const elapsed = performance.now() - started
    expect(count.ranges.length).toBeLessThanOrEqual(COUNT_LIMIT)
    expect(count.capped).toBe(true)
    expect(elapsed).toBeLessThan(100)
  })
})

describe('화면 밖의 일치', () => {
  const doc = `${'본문 줄\n'.repeat(5000)}맨 아래에만 있는 멱등성`
  const at = doc.indexOf('멱등성')

  it('맨 위에서 찾아도 문서 끝의 일치로 간다', () => {
    const state = stateOf(doc)
    const { spec, match } = applyQuerySpec(state, makeQuery('멱등성', false), 0)
    expect(match).toEqual({ from: at, to: at + 3 })
    const next = state.update(spec).state
    expect(next.selection.main).toMatchObject({ from: at, to: at + 3 })
    expect(next.field(findReveal)).toEqual({ from: at, to: at + 3 })
  })

  it('다음·이전은 끝에서 처음으로, 처음에서 끝으로 돈다', () => {
    const state = stateOf('a x a x a')
    const q = makeQuery('a', false)
    expect(findMatch(state, q, 8, 1)).toEqual({ from: 0, to: 1 })
    expect(findMatch(state, q, 0, -1)).toEqual({ from: 8, to: 9 })
    expect(findMatch(state, q, 4, -1)).toEqual({ from: 0, to: 1 })
  })
})

describe('그려진 부분 안의 일치는 원문으로 펼친다', () => {
  it('표 안의 글자', () => {
    const doc = '앞\n\n| 이름 | 값 |\n| --- | --- |\n| 멱등성 | 1 |\n\n뒤'
    const widgets = (state: EditorState) => {
      let n = 0
      buildTableDecorations(state, false).between(0, doc.length, (_f, _t, deco) => {
        if ((deco.spec as { widget?: unknown }).widget) n++
      })
      return n
    }
    expect(widgets(stateOf(doc))).toBe(1)
    expect(widgets(revealed(doc, '멱등성'))).toBe(0)
  })

  it('블록 수식 안의 LaTeX', () => {
    const doc = '앞\n\n$$\n\\frac{a}{b}\n$$\n\n뒤'
    const replaced = (state: EditorState) => {
      let n = 0
      buildMathDecorations(state, false).between(0, doc.length, (from, to) => {
        if (to > from) n++
      })
      return n
    }
    expect(replaced(stateOf(doc))).toBe(1)
    expect(replaced(revealed(doc, 'frac'))).toBe(0)
  })

  it('mermaid 안의 글자', () => {
    const doc = '앞\n\n```mermaid\nflowchart LR\n  재시도 --> 멱등성\n```\n\n뒤'
    const replaced = (state: EditorState) => {
      let n = 0
      buildMermaidDecorations(state, false).between(0, doc.length, (from, to, deco) => {
        if ((deco.spec as { block?: boolean }).block && to > from) n++
      })
      return n
    }
    expect(replaced(stateOf(doc))).toBe(1)
    expect(replaced(revealed(doc, '멱등성'))).toBe(0)
  })

  it('접힌 링크의 주소와 줄 안 수식', () => {
    const doc = '[재시도 정책](https://example.com/retry) 그리고 $x^2$ 끝'
    const hidden = (state: EditorState) => {
      const out: string[] = []
      buildDecorations(state, { focused: false }).between(0, doc.length, (from, to, deco) => {
        const spec = deco.spec as { class?: string; widget?: unknown }
        if (spec.widget instanceof MathWidget) out.push(`math:${doc.slice(from, to)}`)
        else if (!spec.class && !spec.widget && to > from) out.push(doc.slice(from, to))
      })
      return out
    }
    expect(hidden(stateOf(doc))).toContain('https://example.com/retry')
    expect(hidden(stateOf(doc))).toContain('math:$x^2$')
    // 주소 안의 글자를 찾으면 그 링크만 원문으로 펼친다 (수식은 그대로 그린다)
    expect(hidden(revealed(doc, 'example'))).not.toContain('https://example.com/retry')
    expect(hidden(revealed(doc, 'example'))).toContain('math:$x^2$')
    expect(hidden(revealed(doc, 'x^2'))).not.toContain('math:$x^2$')
  })

  it('펼친 구간은 입력에 따라 밀리고, 비우면 다시 그린다', () => {
    const doc = '| 이름 |\n| --- |\n| 멱등성 |'
    const state = revealed(doc, '멱등성')
    const at = doc.indexOf('멱등성')
    const typed = state.update({ changes: { from: 0, insert: '앞\n\n' } }).state
    expect(typed.field(findReveal)).toEqual({ from: at + 3, to: at + 6 })
    expect(typed.facet(revealRanges)).toEqual([{ from: at + 3, to: at + 6 }])
    const cleared = typed.update({ effects: setFindReveal.of(null) }).state
    expect(cleared.facet(revealRanges)).toEqual([])
  })
})

describe('원문 보존과 바꾸기', () => {
  const doc = '재시도 정책\n\n재시도는 멱등성을 전제로 한다. **재시도**'

  it('찾기·다음·이전은 문서를 바꾸지 않는다 (자동 저장이 돌지 않는다)', () => {
    let state = stateOf(doc)
    const q = makeQuery('재시도', false)
    const applied = state.update(applyQuerySpec(state, q, 0).spec)
    expect(applied.docChanged).toBe(false)
    state = applied.state
    expect(getSearchQuery(state).search).toBe('재시도')
    for (const dir of [1, 1, -1, 1] as const) {
      const tr = state.update(stepSpec(state, q, dir)!)
      expect(tr.docChanged).toBe(false)
      state = tr.state
    }
    expect(state.doc.toString()).toBe(doc)
  })

  it('하나 바꾸기는 고른 일치만 바꾸고 다음 일치를 고른다', () => {
    let state = stateOf(doc)
    const q = makeQuery('재시도', false, '다시 시도')
    state = state.update(applyQuerySpec(state, q, 0).spec).state
    const tr = state.update(replaceOneSpec(state, q)!)
    expect(tr.docChanged).toBe(true)
    expect(tr.state.doc.toString()).toBe(doc.replace('재시도', '다시 시도'))
    const next = tr.state.selection.main
    expect(tr.state.sliceDoc(next.from, next.to)).toBe('재시도')
    expect(next.from).toBe(doc.indexOf('재시도', 1) + 2)
  })

  it('모두 바꾸기', () => {
    const state = stateOf(doc)
    const tr = state.update(replaceAllSpec(state, makeQuery('재시도', false, '다시 시도'))!)
    expect(tr.state.doc.toString()).toBe(doc.replaceAll('재시도', '다시 시도'))
  })

  it('읽기 전용 노트에서는 바꾸기 명령이 막힌다', () => {
    const state = stateOf(doc, [EditorState.readOnly.of(true)])
    const q = makeQuery('재시도', false, '다시 시도')
    const selected = state.update(applyQuerySpec(state, q, 0).spec).state
    expect(replaceOneSpec(selected, q)).toBeNull()
    expect(replaceAllSpec(selected, q)).toBeNull()
    // 찾기는 된다
    expect(stepSpec(selected, q, 1)).not.toBeNull()
  })
})

describe('기능 플래그', () => {
  const options: EditorExtensionOptions = {
    placeholder: '내용을 입력하세요',
    ariaLabel: '본문',
    readOnly: false,
    onChange: () => {},
    onOpenNote: () => {},
    onOpenReminder: () => {},
    onDrop: () => {},
    acceptsDrop: () => false,
  }
  const bindings = (state: EditorState) =>
    (state.facet(keymap) as readonly (readonly KeyBinding[])[]).flat().map((b) => b.key)

  it('꺼져 있으면 찾기 확장을 넣지 않아 확장 목록과 단축키가 지금과 같다', () => {
    const off = editorExtensions(options)
    const on = editorExtensions({
      ...options,
      find: inNoteFind(() => ({ dom: {} as HTMLElement })),
    })
    expect(on).toHaveLength(off.length + 1)
    const state = EditorState.create({ doc: '본문', extensions: off })
    expect(findCompartment.get(state)).toBeUndefined()
    expect(bindings(state)).not.toContain('Mod-f')
    expect(state.facet(revealRanges)).toEqual([])
    expect(searchPanelOpen(state)).toBe(false)
  })

  it('켜져 있으면 편집기 안의 Ctrl+F/⌘F를 받는다', () => {
    const find = inNoteFind(() => ({ dom: {} as HTMLElement }))
    const state = EditorState.create({
      doc: '본문',
      extensions: editorExtensions({ ...options, find }),
    })
    expect(findCompartment.get(state)).toBe(find)
    expect(bindings(state)).toContain('Mod-f')
  })
})
