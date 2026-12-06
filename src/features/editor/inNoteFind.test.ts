import { ensureSyntaxTree } from '@codemirror/language'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { EditorSelection, EditorState, type Extension } from '@codemirror/state'
import { keymap, type Command, type KeyBinding } from '@codemirror/view'
import { describe, expect, it } from 'vitest'
import { revealRanges } from './editorFocus'
import { editorExtensions, findCompartment, type EditorExtensionOptions } from './editorExtensions'
import { foldCase } from './findMatcher'
import {
  COUNT_LIMIT,
  CompositionGate,
  applyQuerySpec,
  countLabel,
  countMatches,
  findMatch,
  findOpen,
  findReveal,
  getFindQuery,
  inNoteFind,
  makeQuery,
  matchIndex,
  normalizeQuery,
  panelKeyAction,
  planFoundJump,
  replaceAllSpec,
  replaceOneSpec,
  setFindQuery,
  setFindReveal,
  stepSpec,
  toggleFind,
  findSnapshot,
} from './inNoteFind'
import { buildDecorations } from './livePreview'
import { buildMathDecorations, MathWidget, mathSyntax } from './mathPreview'
import { buildMermaidDecorations } from './mermaidPreview'
import { buildTableDecorations } from './tablePreview'

const find = inNoteFind(() => ({ dom: {} as HTMLElement }))

/** 찾기 창을 연 편집기 상태 */
function stateOf(doc: string, extra: Extension[] = [], cursor = 0) {
  const state = EditorState.create({
    doc,
    selection: EditorSelection.cursor(cursor),
    extensions: [markdown({ base: markdownLanguage, extensions: [mathSyntax] }), find, ...extra],
  }).update({ effects: toggleFind.of(true) }).state
  ensureSyntaxTree(state, doc.length, 5000)
  return state
}

/** 일치 위치들 (문서 전체) */
function matchesOf(doc: string, text: string, caseSensitive = false) {
  const state = stateOf(doc)
  const q = makeQuery(text, caseSensitive)
  const out: { from: number; to: number }[] = []
  let at = findMatch(state, q, 0, 1, true)
  while (at && !out.some((m) => m.from === at!.from)) {
    out.push(at)
    at = findMatch(state, q, at.from, 1)
  }
  return out
}

/** 일치한 글자들 */
const hitsOf = (doc: string, text: string, caseSensitive = false) =>
  matchesOf(doc, text, caseSensitive).map(({ from, to }) => doc.slice(from, to))

/** 서버 검색(mock/server.mjs listNotes)과 같은 판정: NFC 검색어를 toLowerCase해 toLowerCase한 원문에서 부분 일치 */
const serverFinds = (body: string, q: string) =>
  body.toLowerCase().includes(q.normalize('NFC').toLowerCase())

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
    const state = stateOf('a b a')
    const q = makeQuery('a', false)
    const selected = state.update(applyQuerySpec(state, q, 0).spec).state
    const tr = selected.update(replaceOneSpec(selected, q, '가'.normalize('NFD'))!)
    expect(tr.state.doc.toString()).toBe('가 b a')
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
    const q = makeQuery('인덱스', false)
    const count = countMatches(state, q)
    expect(count).toEqual({ count: 3, capped: false })
    expect(matchesOf(doc, '인덱스')).toEqual([
      { from: 0, to: 3 },
      { from: 6, to: 9 },
      { from: 12, to: 15 },
    ])
    expect(countLabel(count, matchIndex(state, q, { from: 6, to: 9 }, count))).toBe('3개 중 2번째')
    expect(countLabel(count, matchIndex(state, q, { from: 4, to: 5 }, count))).toBe('3개')
    expect(countLabel(countMatches(state, makeQuery('없는 말', false)), 0)).toBe('일치하는 곳 없음')
  })

  it('대소문자 구분을 고를 수 있다', () => {
    const state = stateOf('Retry retry RETRY')
    expect(countMatches(state, makeQuery('retry', false)).count).toBe(3)
    expect(countMatches(state, makeQuery('retry', true)).count).toBe(1)
    expect(matchesOf('Retry retry RETRY', 'retry', true)).toEqual([{ from: 6, to: 11 }])
  })

  it('상한을 넘으면 거기서 멈추고 "이상"을 붙인다. 센 범위 밖의 일치는 순번을 보이지 않는다', () => {
    const state = stateOf('ab'.repeat(10))
    const q = makeQuery('a', false)
    const count = countMatches(state, q, { limit: 4 })
    expect(count).toEqual({ count: 4, capped: true })
    expect(countLabel(count, 2)).toBe('4개 이상 중 2번째')
    expect(matchIndex(state, q, { from: 2, to: 3 }, count)).toBe(2)
    expect(matchIndex(state, q, { from: 10, to: 11 }, count)).toBe(0)
    // 정확히 상한만큼이면 "이상"을 붙이지 않는다
    expect(countMatches(stateOf('ab'.repeat(4)), q, { limit: 4 })).toEqual({
      count: 4,
      capped: false,
    })
  })

  it('시간 상한을 넘으면 거기까지 센 수로 멈춘다', () => {
    let t = 0
    const count = countMatches(stateOf('가'.repeat(1000)), makeQuery('가', false), {
      limit: 10_000,
      budgetMs: 25,
      now: () => (t += 10),
    })
    expect(count.capped).toBe(true)
    expect(count.count).toBeLessThan(1000)
  })

  it('5만 자 노트에서 흔한 글자를 세도 정해 둔 시간 안에 끝난다', () => {
    const line = '네트워크의 재시도 정책은 멱등성을 전제로 한다. 인덱스는 다르다.\n'
    const doc = line.repeat(Math.ceil(50_000 / line.length)).slice(0, 50_000)
    const state = stateOf(doc)
    const started = performance.now()
    const count = countMatches(state, makeQuery('다', false))
    const elapsed = performance.now() - started
    expect(count.count).toBeLessThanOrEqual(COUNT_LIMIT)
    expect(count.capped).toBe(true)
    expect(elapsed).toBeLessThan(100)
  })
})

describe('일치기: 원문을 코드 단위로 견주고 서버 검색과 같은 규칙을 쓴다', () => {
  it('한글 음절의 앞부분에 맞지 않는다 (NFKD로 풀지 않는다)', () => {
    expect(hitsOf('한국 하늘 하', '하')).toEqual(['하', '하'])
    expect(matchesOf('한국 하늘 하', '하')).toEqual([
      { from: 3, to: 4 },
      { from: 6, to: 7 },
    ])
    expect(hitsOf('한 할 합', '하')).toEqual([])
    expect(hitsOf('각 가 각', '가')).toEqual(['가'])
    // 호환 자모 ㅏ는 음절 "가"의 일부가 아니다
    expect(hitsOf('가나다', 'ㅏ')).toEqual([])
    expect(hitsOf('모음 ㅏ', 'ㅏ')).toEqual(['ㅏ'])
  })

  it('호환 문자를 풀지 않는다: "g"는 "㎏"에, "1"은 "①"에 맞지 않는다', () => {
    expect(hitsOf('무게 5㎏', 'g')).toEqual([])
    expect(hitsOf('무게 5㎏', 'kg')).toEqual([])
    expect(hitsOf('무게 5㎏', '㎏')).toEqual(['㎏'])
    expect(hitsOf('① 첫째', '1')).toEqual([])
    expect(hitsOf('① 첫째 1', '1')).toEqual(['1'])
  })

  it('대소문자 무시는 toLowerCase로 견준다', () => {
    expect(hitsOf('Retry RETRY retry', 'rEtRy')).toEqual(['Retry', 'RETRY', 'retry'])
    expect(hitsOf('ΑΒΓ αβγ', 'αβγ')).toEqual(['ΑΒΓ', 'αβγ'])
    expect(hitsOf('Retry retry', 'Retry', true)).toEqual(['Retry'])
  })

  it('그리스어 끝 시그마(ς)도 σ와 같게 접는다', () => {
    expect(foldCase('ΟΣΑ ΟΔΟΣ')).toBe('οσα οδοσ')
    expect(hitsOf('ΟΣΑ', 'ΟΣ')).toEqual(['ΟΣ'])
    expect(hitsOf('ΟΔΟΣ οδος', 'σ')).toEqual(['Σ', 'ς'])
    expect(hitsOf('οδος', 'ΟΔΟΣ')).toEqual(['οδος'])
    // 대소문자를 구분하면 접지 않는다
    expect(hitsOf('ΟΔΟΣ οδος', 'ς', true)).toEqual(['ς'])
  })

  it('toLowerCase로 길이가 달라지는 글자(İ)는 접지 않아 뒤 글자의 위치가 원문과 같다', () => {
    expect(foldCase('İstanbul ABC')).toHaveLength('İstanbul ABC'.length)
    expect(foldCase('İstanbul ABC')).toBe('İstanbul abc')
    const doc = 'İİİ Retry'
    expect(matchesOf(doc, 'retry')).toEqual([{ from: 4, to: 9 }])
    expect(hitsOf(doc, 'İ')).toEqual(['İ', 'İ', 'İ'])
    expect(hitsOf('Ab İ', 'ab i')).toEqual([])
  })

  it('서로게이트 쌍(이모지·확장 한자)도 원문 위치 그대로 찾는다', () => {
    const doc = '😀 재시도 𠀀 😀재시도'
    expect(matchesOf(doc, '😀')).toEqual([
      { from: 0, to: 2 },
      { from: 10, to: 12 },
    ])
    expect(hitsOf(doc, '재시도')).toEqual(['재시도', '재시도'])
    expect(matchesOf(doc, '𠀀')).toEqual([{ from: 7, to: 9 }])
    // 대소문자가 있는 서로게이트 글자 (Deseret)
    expect(hitsOf('𐐀 𐐨', '𐐨')).toEqual(['𐐀', '𐐨'])
  })

  it('일치는 앞에서부터 겹치지 않게 센다 ("aaa"에서 "aa"는 한 번, 바꾸기와 같은 수)', () => {
    expect(matchesOf('aaa', 'aa')).toEqual([{ from: 0, to: 2 }])
    expect(matchesOf('aaaa', 'aa')).toEqual([
      { from: 0, to: 2 },
      { from: 2, to: 4 },
    ])
    const state = stateOf('aaa')
    const q = makeQuery('aa', false)
    expect(countMatches(state, q).count).toBe(1)
    expect(state.update(replaceAllSpec(state, q, 'X')!).state.doc.toString()).toBe('Xa')
  })

  it('일치가 있는지는 서버 검색(NFC + toLowerCase + 부분 일치)과 같다', () => {
    const bodies = [
      '한국 하늘 하',
      '한 할 합',
      '무게 5㎏와 ①',
      'Idempotent **재시도**는 $\\alpha_1$ 와 `Retry-After`',
      '😀 이모지 𠀀',
      '간한 정책'.normalize('NFC'),
      'aaa ΑΒΓ',
    ]
    const queries = [
      '하',
      '하늘',
      'g',
      '1',
      '①',
      'IDEMPOTENT',
      '**재시도**',
      'retry-after',
      '😀',
      '간한'.normalize('NFD'),
      'aa',
      'αβγ',
      '가',
    ]
    for (const body of bodies)
      for (const q of queries) {
        const ours = countMatches(stateOf(body), makeQuery(q, false)).count > 0
        expect(ours, `${body} / ${q}`).toBe(serverFinds(body, q))
      }
  })

  it('같은 문서·검색어의 일치 목록은 한 번 만든 것을 다시 쓴다 (다음·이전·순번이 처음부터 훑지 않는다)', () => {
    const line = '재시도 정책\n'
    const doc = line.repeat(5000)
    const state = stateOf(doc)
    const q = makeQuery('재시도', false)
    countMatches(state, q)
    const started = performance.now()
    let at = state.selection.main.from
    for (let i = 0; i < 2000; i++) at = findMatch(state, q, at, 1)!.from
    for (let i = 0; i < 200; i++) at = findMatch(state, q, at, -1)!.from
    expect(performance.now() - started).toBeLessThan(200)
    expect(at).toBe(1800 * line.length)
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
    expect(getFindQuery(state).search).toBe('재시도')
    for (const dir of [1, 1, -1, 1] as const) {
      const tr = state.update(stepSpec(state, q, dir)!)
      expect(tr.docChanged).toBe(false)
      state = tr.state
    }
    expect(state.doc.toString()).toBe(doc)
  })

  it('하나 바꾸기는 고른 일치만 바꾸고 다음 일치를 고른다', () => {
    let state = stateOf(doc)
    const q = makeQuery('재시도', false)
    state = state.update(applyQuerySpec(state, q, 0).spec).state
    const tr = state.update(replaceOneSpec(state, q, '다시 시도')!)
    expect(tr.docChanged).toBe(true)
    expect(tr.state.doc.toString()).toBe(doc.replace('재시도', '다시 시도'))
    const next = tr.state.selection.main
    expect(tr.state.sliceDoc(next.from, next.to)).toBe('재시도')
    expect(next.from).toBe(doc.indexOf('재시도', 1) + 2)
  })

  it('모두 바꾸기', () => {
    const state = stateOf(doc)
    const tr = state.update(replaceAllSpec(state, makeQuery('재시도', false), '다시 시도')!)
    expect(tr.state.doc.toString()).toBe(doc.replaceAll('재시도', '다시 시도'))
  })

  it('찾은 음절만 바꾼다: "하"를 모두 바꾸면 "한"·"할"은 그대로다', () => {
    const state = stateOf('한국 하늘 하')
    const tr = state.update(replaceAllSpec(state, makeQuery('하', false), 'X')!)
    expect(tr.state.doc.toString()).toBe('한국 X늘 X')
    expect(replaceAllSpec(stateOf('한 할 합'), makeQuery('하', false), 'X')).toBeNull()
  })

  it('하나 바꾸기도 찾은 음절만 바꾼다', () => {
    let state = stateOf('한국 하늘 하')
    const q = makeQuery('하', false)
    state = state.update(applyQuerySpec(state, q, 0).spec).state
    expect(state.selection.main).toMatchObject({ from: 3, to: 4 })
    state = state.update(replaceOneSpec(state, q, 'X')!).state
    expect(state.doc.toString()).toBe('한국 X늘 하')
    expect(state.selection.main).toMatchObject({ from: 6, to: 7 })
    state = state.update(replaceOneSpec(state, q, 'X')!).state
    expect(state.doc.toString()).toBe('한국 X늘 X')
    // "한"을 골라 두었으면 일치가 아니라 바꾸지 않는다
    const wrong = stateOf('한국').update({ selection: EditorSelection.single(0, 1) }).state
    expect(replaceOneSpec(wrong, q, 'X')).toBeNull()
  })

  it('모두 바꾸기는 세기의 상한과 상관없이 전부 바꾼다', () => {
    const doc = 'a '.repeat(COUNT_LIMIT + 500)
    const state = stateOf(doc)
    const q = makeQuery('a', false)
    expect(countMatches(state, q).capped).toBe(true)
    const tr = state.update(replaceAllSpec(state, q, 'b')!)
    expect(tr.state.doc.toString()).toBe('b '.repeat(COUNT_LIMIT + 500))
  })

  it('대소문자를 무시한 바꾸기는 대소문자가 다른 일치도 바꾼다 (İ 뒤의 위치도 맞다)', () => {
    const state = stateOf('İ Retry RETRY')
    const tr = state.update(replaceAllSpec(state, makeQuery('retry', false), '재시도')!)
    expect(tr.state.doc.toString()).toBe('İ 재시도 재시도')
  })

  it('읽기 전용 노트에서는 바꾸기 명령이 막힌다', () => {
    const state = stateOf(doc, [EditorState.readOnly.of(true)])
    const q = makeQuery('재시도', false)
    const selected = state.update(applyQuerySpec(state, q, 0).spec).state
    expect(replaceOneSpec(selected, q, '다시 시도')).toBeNull()
    expect(replaceAllSpec(selected, q, '다시 시도')).toBeNull()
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
    expect(findOpen(state)).toBe(false)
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

  it('Esc와 F3은 창이 닫혀 있으면 지금과 같다: Esc 바인딩을 더하지 않고, F3은 기본 동작을 늘 막지 않는다', () => {
    const find = inNoteFind(() => ({ dom: {} as HTMLElement }))
    const all = (state: EditorState) =>
      (state.facet(keymap) as readonly (readonly KeyBinding[])[]).flat()
    const off = EditorState.create({ doc: '본문', extensions: editorExtensions(options) })
    const on = EditorState.create({
      doc: '본문',
      extensions: editorExtensions({ ...options, find }),
    })
    const escapes = (state: EditorState) => all(state).filter((b) => b.key === 'Escape')
    expect(escapes(on)).toEqual(escapes(off))
    expect(escapes(on).some((b) => b.stopPropagation)).toBe(false)
    const f3 = all(on).filter((b) => b.key === 'F3' || b.key === 'Mod-g')
    expect(f3).toHaveLength(2)
    expect(f3.some((b) => b.preventDefault || b.stopPropagation)).toBe(false)
  })

  it('창이 닫혀 있으면 다음·이전 명령은 처리하지 않는다 (브라우저 기본 동작으로 간다)', () => {
    const find = inNoteFind(() => ({ dom: {} as HTMLElement }))
    const f3 = EditorState.create({
      doc: '본문',
      extensions: editorExtensions({ ...options, find }),
    })
    const binding = (f3.facet(keymap) as readonly (readonly KeyBinding[])[])
      .flat()
      .find((b) => b.key === 'F3')!
    const view = { state: f3, dispatch: () => {} } as unknown as Parameters<Command>[0]
    expect(binding.run!(view)).toBe(false)
    expect(binding.shift!(view)).toBe(false)
  })
})

describe('사이드바 검색 결과에서 잇기', () => {
  const doc = '# 제목\n\nRetry 정책은 멱등성이 필요하다. retry는 몇 번 한다.\n\n끝에도 RETRY'

  it('문서 처음부터 첫 일치로 가고 창이 쓸 검색어를 만든다 (문서는 바꾸지 않는다)', () => {
    // 커서가 뒤쪽에 있어도 처음부터 찾는다
    const state = stateOf(doc, [], doc.length)
    const jump = planFoundJump(state, 'retry')!
    expect(jump.match).toEqual({ from: doc.indexOf('Retry'), to: doc.indexOf('Retry') + 5 })
    const tr = state.update(jump.spec)
    expect(tr.docChanged).toBe(false)
    expect(getFindQuery(tr.state)).toEqual({ search: 'retry', caseSensitive: false })
    expect(tr.state.selection.main).toMatchObject(jump.match)
    expect(tr.state.field(findReveal)).toEqual(jump.match)
  })

  it('찾기 창에서 대소문자 구분을 켜 두었어도 서버 검색처럼 구분하지 않는다', () => {
    const sticky = (text: string) =>
      stateOf(text).update({ effects: setFindQuery.of(makeQuery('x', true)) }).state
    const state = sticky(doc)
    expect(getFindQuery(state).caseSensitive).toBe(true)
    const jump = planFoundJump(state, 'RETRY')!
    const after = state.update(jump.spec).state
    expect(getFindQuery(after).caseSensitive).toBe(false)
    expect(jump.match.from).toBe(doc.indexOf('Retry'))
    expect(countMatches(after, getFindQuery(after)).count).toBe(3)
    // 구분을 따랐다면 서버가 찾은 노트에서 일치가 0이 되었을 경우
    const only = 'Retry만 있는 노트'
    expect(countMatches(sticky(only), makeQuery('retry', true)).count).toBe(0)
    expect(planFoundJump(sticky(only), 'retry')).not.toBeNull()
  })

  it('자모가 풀린 검색어도 NFC로 맞춰 원문(NFC)에서 찾는다', () => {
    const state = stateOf('재시도 간한 정책')
    const jump = planFoundJump(state, '간한'.normalize('NFD'))!
    expect(getFindQuery(state.update(jump.spec).state).search).toBe('간한')
    expect(jump.match).toEqual({ from: 4, to: 6 })
  })

  it('본문에 일치가 없으면(제목만 일치) null이라 창을 열지 않는다', () => {
    expect(planFoundJump(stateOf('본문에는 다른 말만 있다'), '재시도')).toBeNull()
    expect(planFoundJump(stateOf(doc), '')).toBeNull()
    // 서버가 찾지 않는 음절 앞부분 일치로 창을 열지 않는다
    expect(planFoundJump(stateOf('한국'), '하')).toBeNull()
  })

  it('사이드바 검색(서버)이 찾는 것은 모두 찾는다: 대소문자, 한글, 마크다운 기호, 수식', () => {
    const body = 'Idempotent **재시도**는 $\\alpha_1$ 와 `Retry-After` 헤더를 쓴다'
    const hits = ['IDEMPOTENT', '재시도', '**재시도**', '\\alpha_1', 'retry-after', '는 $']
    for (const q of hits) {
      expect(body.normalize('NFC').toLowerCase().includes(q.toLowerCase())).toBe(true)
      expect(planFoundJump(stateOf(body), q), q).not.toBeNull()
    }
  })

  it('찾은 자리가 그려진 표 안이면 원문으로 펼친다', () => {
    const table = '앞\n\n| 이름 | 값 |\n| --- | --- |\n| 멱등성 | 1 |\n\n뒤'
    const state = stateOf(table)
    const next = state.update(planFoundJump(state, '멱등성')!.spec).state
    ensureSyntaxTree(next, table.length, 5000)
    let widgets = 0
    buildTableDecorations(next, false).between(0, table.length, (_f, _t, deco) => {
      if ((deco.spec as { widget?: unknown }).widget) widgets++
    })
    expect(widgets).toBe(0)
  })
})

describe('찾기 창을 닫은 뒤 (초점은 편집기로 돌아간다)', () => {
  const doc = '앞\n\n| 이름 | 값 |\n| --- | --- |\n| 멱등성 | 1 |\n\n뒤'
  const widgets = (state: EditorState, focused: boolean) => {
    let n = 0
    buildTableDecorations(state, focused).between(0, doc.length, (_f, _t, deco) => {
      if ((deco.spec as { widget?: unknown }).widget) n++
    })
    return n
  }

  it('창이 펼친 구간은 비워진다. 커서가 닿은 표는 평소 편집처럼 초점이 있는 동안 원문이고, 커서가 나가면 다시 그린다', () => {
    const opened = revealed(doc, '멱등성')
    const closed = opened.update({ effects: setFindReveal.of(null) }).state
    expect(closed.facet(revealRanges)).toEqual([])
    // 선택은 고른 일치에 그대로 있다
    const sel = closed.selection.main
    expect(closed.sliceDoc(sel.from, sel.to)).toBe('멱등성')
    // 편집기에 초점이 돌아온 상태에서 커서가 표 안: 평소 편집과 같이 원문
    expect(widgets(closed, true)).toBe(0)
    // 초점이 없으면 (예전 동작과 달리 초점을 놓는 일이 없다) 그려진다
    expect(widgets(closed, false)).toBe(1)
    // 커서가 표 밖으로 나가면 초점이 있어도 다시 그린다
    const moved = closed.update({ selection: EditorSelection.cursor(doc.length) }).state
    expect(widgets(moved, true)).toBe(1)
  })
})

describe('펼친 구간은 지금 고른 일치일 때만 남는다', () => {
  const doc = '앞\n\n| 이름 | 값 |\n| --- | --- |\n| 멱등성 | 1 |\n\n뒤 멱등성'
  const at = doc.indexOf('멱등성')

  it('편집기의 다른 곳을 누르면 비운다', () => {
    const state = revealed(doc, '멱등성')
    expect(state.facet(revealRanges)).toEqual([{ from: at, to: at + 3 }])
    const clicked = state.update({ selection: EditorSelection.cursor(0) }).state
    expect(clicked.facet(revealRanges)).toEqual([])
  })

  it('일치 자리에 입력하면 비운다', () => {
    const state = revealed(doc, '멱등성')
    const typed = state.update({
      changes: { from: at, to: at + 3, insert: '가' },
      selection: EditorSelection.cursor(at + 1),
    }).state
    expect(typed.facet(revealRanges)).toEqual([])
  })

  it('되돌리기로 선택이 바뀌면 비운다', () => {
    const state = revealed(doc, '멱등성')
    const undone = state.update({
      changes: { from: 0, insert: 'x' },
      selection: EditorSelection.cursor(0),
      userEvent: 'undo',
    }).state
    expect(undone.facet(revealRanges)).toEqual([])
  })

  it('다음 일치로 가면 새 일치로 바뀐다', () => {
    const state = revealed(doc, '멱등성')
    const next = state.update(stepSpec(state, makeQuery('멱등성', false), 1)!).state
    const second = doc.indexOf('멱등성', at + 1)
    expect(next.facet(revealRanges)).toEqual([{ from: second, to: second + 3 }])
  })

  it('찾기 창을 닫으면 비운다', () => {
    const state = revealed(doc, '멱등성')
    const closed = state.update({ effects: toggleFind.of(false) }).state
    expect(closed.facet(revealRanges)).toEqual([])
    expect(findSnapshot(closed, true)).toBeNull()
    expect(findSnapshot(state, false)).toEqual({
      query: makeQuery('멱등성', false),
      from: at,
      focused: false,
    })
  })
})

describe('찾기 창 안의 키', () => {
  const key = (
    k: string,
    mods: Partial<Record<'shiftKey' | 'altKey' | 'ctrlKey' | 'metaKey', boolean>> = {},
  ) => ({
    key: k,
    shiftKey: false,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    ...mods,
  })

  it('맥에서는 ⌘만 받는다 (Ctrl+F는 한 글자 앞으로라 그대로 둔다)', () => {
    expect(panelKeyAction(key('f', { metaKey: true }), true)).toBe('focus')
    expect(panelKeyAction(key('f', { ctrlKey: true }), true)).toBeNull()
    expect(panelKeyAction(key('g', { metaKey: true }), true)).toBe('next')
    expect(panelKeyAction(key('G', { metaKey: true, shiftKey: true }), true)).toBe('previous')
    expect(panelKeyAction(key('g', { ctrlKey: true }), true)).toBeNull()
  })

  it('맥이 아니면 Ctrl만 받는다', () => {
    expect(panelKeyAction(key('f', { ctrlKey: true }), false)).toBe('focus')
    expect(panelKeyAction(key('f', { metaKey: true }), false)).toBeNull()
    expect(panelKeyAction(key('g', { ctrlKey: true }), false)).toBe('next')
    expect(panelKeyAction(key('G', { ctrlKey: true, shiftKey: true }), false)).toBe('previous')
  })

  it('F3·Shift+F3, Esc', () => {
    expect(panelKeyAction(key('F3'), true)).toBe('next')
    expect(panelKeyAction(key('F3', { shiftKey: true }), false)).toBe('previous')
    expect(panelKeyAction(key('Escape'), true)).toBe('close')
    expect(panelKeyAction(key('f'), true)).toBeNull()
    expect(panelKeyAction(key('f', { metaKey: true, altKey: true }), true)).toBeNull()
  })
})
