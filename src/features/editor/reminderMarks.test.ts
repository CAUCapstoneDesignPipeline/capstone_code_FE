import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { EditorState } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { mathSyntax } from './mathPreview'
import {
  locateReminders,
  opensReminder,
  reminderMarking,
  reminderMarks,
  removeReminderMark,
  setReminderMarks,
  type ReminderMarkInput,
} from './reminderMarks'

/** 편집기와 같은 마크다운 문법(수식 포함)과 표시 확장을 넣은 상태 */
function stateOf(doc: string) {
  return EditorState.create({
    doc,
    extensions: [
      markdown({ base: markdownLanguage, extensions: [mathSyntax] }),
      reminderMarking(() => {}),
    ],
  })
}

/** 알림 하나 (위치는 알림이 기준으로 삼은 본문의 것) */
function item(surface: string, startOffset = 0, keywordKey = surface.toLowerCase()) {
  return { keywordKey, surface, startOffset, endOffset: startOffset + surface.length }
}

/** 찾은 곳들을 [키, 시작 위치] 로 */
function locate(
  doc: string,
  items: ReminderMarkInput[],
  noteVersion: number | null = 3,
  docVersion: number | undefined = 3,
) {
  return locateReminders(stateOf(doc), items, noteVersion, docVersion).map((m) => [
    m.keywordKey,
    m.from,
  ])
}

/** 표시를 그린 상태 */
function marked(doc: string, items: ReminderMarkInput[]) {
  const state = stateOf(doc)
  return state.update({ effects: setReminderMarks.of(locateReminders(state, items, 3, 3)) }).state
}

const texts = (state: EditorState) =>
  reminderMarks(state).map((m) => state.doc.sliceString(m.from, m.to))

describe('표시 위치 (계약 Reminder)', () => {
  const doc = '캐시 메모리 개요\n\n이번에는 캐시 메모리의 쓰기 정책을 본다.'
  const second = doc.lastIndexOf('캐시 메모리')

  it('version이 같고 그 위치의 글자가 surface와 같으면 그 위치를 그대로 쓴다', () => {
    expect(locate(doc, [item('캐시 메모리', second)])).toEqual([['캐시 메모리', second]])
  })

  it('version이 다르면 surface와 같은 첫 곳', () => {
    expect(locate(doc, [item('캐시 메모리', second)], 2, 3)).toEqual([['캐시 메모리', 0]])
  })

  it('version이 같아도 그 위치의 글자가 다르면 surface와 같은 첫 곳', () => {
    expect(locate(doc, [item('캐시 메모리', second + 1)])).toEqual([['캐시 메모리', 0]])
  })

  it('분석된 적이 없거나(noteVersion null) 지금 version을 모르면 첫 곳', () => {
    expect(locate(doc, [item('캐시 메모리', second)], null, 3)).toEqual([['캐시 메모리', 0]])
    const unknownVersion = locateReminders(
      stateOf(doc),
      [item('캐시 메모리', second)],
      3,
      undefined,
    )
    expect(unknownVersion.map((m) => m.from)).toEqual([0])
  })

  it('본문에 글자 그대로(대소문자 구별) 같은 곳이 없으면 표시하지 않는다', () => {
    expect(locate('round robin 방식', [item('Round Robin')])).toEqual([])
    expect(locate('라운드 로빈 방식', [item('Round Robin')])).toEqual([])
  })

  it('UTF-16 위치: 이모지(서로게이트 쌍) 뒤의 위치도 그대로 맞는다', () => {
    const text = '😀 캐시 메모리 😀 캐시 메모리'
    const at = text.lastIndexOf('캐시 메모리')
    expect(locate(text, [item('캐시 메모리', at)])).toEqual([['캐시 메모리', at]])
  })

  it('같은 키워드는 본문에 여러 번 나와도 한 곳에만 표시한다', () => {
    const text = '캐시 메모리, 캐시 메모리, 캐시 메모리'
    expect(locate(text, [item('캐시 메모리'), item('캐시 메모리', 8)])).toEqual([
      ['캐시 메모리', 0],
    ])
  })

  it('다른 키워드의 표시와 겹치면 그다음 곳에 표시한다', () => {
    const text = 'TCP 연결을 맺는다. TCP는 신뢰성 있는 전송이다.'
    expect(locate(text, [item('TCP 연결'), item('TCP')], null)).toEqual([
      ['tcp 연결', 0],
      ['tcp', text.lastIndexOf('TCP')],
    ])
  })
})

describe('보이지 않거나 위젯으로 바뀌는 구간은 건너뛴다', () => {
  const last = (text: string) => text.lastIndexOf('해시 테이블')
  const cases: [string, string][] = [
    ['코드 블록', '```js\nconst 해시 테이블 = new Map()\n```\n\n해시 테이블은 키로 찾는다.'],
    ['들여 쓴 코드 블록', '문단\n\n    해시 테이블 예시\n\n해시 테이블은 키로 찾는다.'],
    [
      'mermaid 블록',
      '```mermaid\ngraph LR\n  A[해시 테이블] --> B\n```\n\n해시 테이블은 키로 찾는다.',
    ],
    ['인라인 코드', '`해시 테이블` 줄과 해시 테이블 설명'],
    ['줄 안 수식', '$\\text{해시 테이블}$ 과 해시 테이블 설명'],
    ['블록 수식', '$$\n\\text{해시 테이블}\n$$\n\n해시 테이블은 키로 찾는다.'],
    [
      '표',
      '| 이름 | 뜻 |\n| --- | --- |\n| 해시 테이블 | 키로 찾음 |\n\n해시 테이블은 키로 찾는다.',
    ],
    ['링크 주소', '[자료](https://example.com/해시 테이블) 뒤의 해시 테이블'],
    ['이미지', '![해시 테이블](https://example.com/a.png) 뒤의 해시 테이블'],
    [
      '"새로 이해한 지식" 블록',
      '> **새로 이해한 지식**\n>\n> 해시 테이블은 평균 O(1)이다.\n\n해시 테이블은 키로 찾는다.',
    ],
  ]

  it.each(cases)('%s 안의 곳은 건너뛰고 그다음 곳에 표시한다', (_name, text) => {
    expect(locate(text, [item('해시 테이블')], null)).toEqual([['해시 테이블', last(text)]])
  })

  it('알림 위치가 건너뛸 구간 안이면 그 뒤의 곳에 표시한다', () => {
    const text = '해시 테이블 소개\n\n```\n해시 테이블\n```\n\n해시 테이블은 키로 찾는다.'
    const inCode = text.indexOf('해시 테이블', 5)
    expect(locate(text, [item('해시 테이블', inCode)])).toEqual([['해시 테이블', last(text)]])
  })

  it('건너뛸 구간에만 있으면 표시하지 않는다', () => {
    expect(locate('`해시 테이블`만 있다', [item('해시 테이블')])).toEqual([])
  })

  it('링크의 글자(보이는 부분)와 일반 인용에는 표시한다', () => {
    expect(locate('[해시 테이블](https://example.com)', [item('해시 테이블')])).toEqual([
      ['해시 테이블', 1],
    ])
    expect(locate('> 해시 테이블은 키로 찾는다.', [item('해시 테이블')])).toEqual([
      ['해시 테이블', 2],
    ])
  })
})

describe('표시 (StateField)', () => {
  const doc = '# 운영체제\n\n캐시 메모리와 Round Robin을 함께 본다.'
  const items = [item('캐시 메모리', 8), item('Round Robin', 16)]

  it('표시가 있어도 원문(doc)은 바뀌지 않는다', () => {
    const state = marked(doc, items)
    expect(state.doc.toString()).toBe(doc)
    expect(texts(state)).toEqual(['캐시 메모리', 'Round Robin'])
  })

  it('빈 목록이면 장식이 없다', () => {
    expect(reminderMarks(stateOf(doc))).toEqual([])
    expect(reminderMarks(marked(doc, []))).toEqual([])
    expect(locateReminders(stateOf(doc), [], 3, 3)).toEqual([])
  })

  it('앞에 입력하면 표시가 글과 함께 밀린다', () => {
    let state = marked(doc, items)
    state = state.update({ changes: { from: 8, insert: '먼저 ' } }).state
    expect(texts(state)).toEqual(['캐시 메모리', 'Round Robin'])
    expect(reminderMarks(state)[0].from).toBe(11)
  })

  it('표시된 글자를 고쳐 surface와 달라지면 그 표시만 사라진다', () => {
    let state = marked(doc, items)
    // "캐시 메모리"의 "메모리"를 "기억"으로 고친다
    state = state.update({ changes: { from: 11, to: 14, insert: '기억' } }).state
    expect(texts(state)).toEqual(['Round Robin'])
    // 표시된 글자를 모두 지워도 사라진다
    const robin = reminderMarks(state)[0]
    state = state.update({ changes: { from: robin.from, to: robin.to } }).state
    expect(reminderMarks(state)).toEqual([])
  })

  it('표시 바로 뒤에 입력해도 표시는 늘어나지 않는다', () => {
    let state = marked(doc, items)
    state = state.update({ changes: { from: 14, insert: '는' } }).state
    expect(texts(state)).toEqual(['캐시 메모리', 'Round Robin'])
  })

  it('그만 보기 뒤 그 표시만 빠진다', () => {
    const state = marked(doc, items).update({ effects: removeReminderMark.of('캐시 메모리') }).state
    expect(texts(state)).toEqual(['Round Robin'])
    expect(state.doc.toString()).toBe(doc)
  })

  it('다시 받은 목록으로 바꾸면 이전 표시를 모두 바꾼다', () => {
    const state = marked(doc, items)
    const next = state.update({
      effects: setReminderMarks.of(locateReminders(state, [items[1]], 3, 3)),
    }).state
    expect(texts(next)).toEqual(['Round Robin'])
  })
})

describe('표시를 눌러 작은 창을 여는 클릭', () => {
  const click = (
    mods: Partial<Record<'meta' | 'ctrl' | 'shift' | 'alt', boolean>> = {},
    button = 0,
  ) => ({
    button,
    metaKey: mods.meta ?? false,
    ctrlKey: mods.ctrl ?? false,
    shiftKey: mods.shift ?? false,
    altKey: mods.alt ?? false,
  })

  it('왼쪽 버튼을 수정 키 없이 누르고 고른 글이 없으면 연다', () => {
    expect(opensReminder(click(), true)).toBe(true)
  })

  it('글을 고르는 중이면 열지 않는다', () => {
    expect(opensReminder(click(), false)).toBe(false)
  })

  it.each(['meta', 'ctrl', 'shift', 'alt'] as const)('%s를 함께 누르면 열지 않는다', (mod) => {
    expect(opensReminder(click({ [mod]: true }), true)).toBe(false)
  })

  it.each([1, 2])('왼쪽이 아닌 버튼(%i)은 열지 않는다', (button) => {
    expect(opensReminder(click({}, button), true)).toBe(false)
  })
})
