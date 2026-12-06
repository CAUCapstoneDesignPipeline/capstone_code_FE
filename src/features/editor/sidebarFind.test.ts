import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { EditorState } from '@codemirror/state'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { startMock, type MockApi } from '../../test/mockSeed'
import { applyQuerySpec, inNoteFind, makeQuery, planFoundJump, stepSpec } from './inNoteFind'

// 사이드바 검색(GET /notes?q=, docs F-SRCH-01)과 노트 안에서 찾기(FE #171)가 같은 노트에서 어긋나지 않는지 본다.
// 서버가 찾은 노트는 제목만 일치하는 노트가 아니면 노트 안에서도 일치가 있어야 하고, 제목만 일치하면 창을 열지 않는다.
let api: MockApi
beforeEach(async () => {
  api = await startMock({ inNoteFind: true })
})
afterEach(() => api.close())

const editorOf = (body: string) =>
  EditorState.create({
    doc: body,
    extensions: [
      markdown({ base: markdownLanguage }),
      inNoteFind(() => ({ dom: {} as HTMLElement })),
    ],
  })

async function searchBodies(q: string) {
  const { notes } = await api.call<{ notes: { id: string; title: string }[] }>(
    'GET',
    `/notes?q=${encodeURIComponent(q)}`,
  )
  const out: { title: string; body: string }[] = []
  for (const n of notes) {
    const note = await api.call<{ title: string; body: string }>('GET', `/notes/${n.id}`)
    out.push({ title: note.title, body: note.body })
  }
  return out
}

it('서버가 본문에서 찾은 노트는 노트 안에서도 첫 일치가 있고, 제목만 일치하는 노트는 없다', async () => {
  await api.call('POST', '/notes', { title: '재시도 정책', body: '본문에는 다른 말만 있다' })
  await api.call('POST', '/notes', { title: '네트워크', body: '## 재시도\n\n멱등성이 필요하다' })
  await api.call('POST', '/notes', { title: '무관', body: '관계없는 내용' })

  const found = await searchBodies('재시도')
  expect(found.map((n) => n.title).sort()).toEqual(['네트워크', '재시도 정책'])
  const open = found
    .map((n) => [n.title, planFoundJump(editorOf(n.body), '재시도') !== null] as const)
    .sort()
  expect(open).toEqual([
    ['네트워크', true],
    ['재시도 정책', false],
  ])
})

it('서버 검색의 대소문자·NFC·앞뒤 공백 규칙과 노트 안 찾기가 어긋나지 않는다', async () => {
  const body = 'Idempotent API와 `Retry-After` 헤더, 간한 정책'
  await api.call('POST', '/notes', { title: '메모', body })
  // 서버가 찾는 검색어(앞뒤 공백, 대소문자 다름, 자모가 풀린 한글)는 모두 노트 안에서도 첫 일치가 있다
  for (const q of ['IDEMPOTENT api', ' retry-after ', '간한'.normalize('NFD')]) {
    const sent = q.normalize('NFC').trim()
    expect(await searchBodies(q), q).toHaveLength(1)
    expect(planFoundJump(editorOf(body), sent), q).not.toBeNull()
  }
})

it('서버가 찾지 않는 노트에서는 노트 안에서도 일치가 없다 (음절 앞부분·호환 문자)', async () => {
  await api.call('POST', '/notes', { title: '메모', body: '한국 할 합, 5㎏, ①' })
  for (const q of ['하', 'g', '1']) {
    expect(await searchBodies(q), q).toHaveLength(0)
    expect(planFoundJump(editorOf('한국 할 합, 5㎏, ①'), q), q).toBeNull()
  }
})

it('서버는 검색어의 앞뒤 공백을 지우고 찾는다', async () => {
  await api.call('POST', '/notes', { title: '메모', body: '재시도 정책' })
  expect(await searchBodies('  재시도  ')).toHaveLength(1)
})

it('찾기만 한 뒤 저장된 본문을 다시 받아 견주면 글자 하나 바뀌지 않았다 (제안서 8.3 원문 보존)', async () => {
  const body =
    '# 제목\n\n| 이름 | 값 |\n| --- | --- |\n| 멱등성 | $x^2$ |\n\n재시도와 [링크](https://example.com) 그리고 재시도\n'
  const created = await api.call<{ id: string; version: number }>('POST', '/notes', {
    title: '메모',
    body,
  })
  const saved = await api.call<{ body: string; version: number }>('GET', `/notes/${created.id}`)
  let state = editorOf(saved.body)
  let changed = false
  const q = makeQuery('재시도', false)
  for (const spec of [
    applyQuerySpec(state, q, 0).spec,
    stepSpec(state, q, 1),
    stepSpec(state, q, -1),
  ]) {
    if (!spec) continue
    const tr = state.update(spec)
    changed ||= tr.docChanged
    state = tr.state
  }
  // 찾기는 문서를 바꾸지 않으므로 저장 요청도 가지 않는다. 다시 받은 본문과 version이 같다
  expect(changed).toBe(false)
  const again = await api.call<{ body: string; version: number }>('GET', `/notes/${created.id}`)
  expect(state.doc.toString()).toBe(again.body)
  expect(again).toMatchObject({ body: saved.body, version: saved.version })
})
