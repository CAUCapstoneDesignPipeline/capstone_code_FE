// 폴더에서 읽어 온 노트의 읽기 전용 (docs #63 "노트의 출처와 읽기 전용"). 지어낸 노트만 쓴다
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ApiError, type Note } from '../../api'
import { keys } from '../../data/queries'
import { moveNoteErrorMessage, NOTE_READ_ONLY_MESSAGE } from '../../lib/errorMessages'
import { READ_ONLY_INSERT_MESSAGE } from '../../lib/recommendations'
import type { InsertTarget } from '../recommend/insertBridge'
import { canInsertInto } from '../recommend/insertFlow'
import { LinkedNoteNotice } from './NoteEditor'
import { TopicDropdown } from './TopicDropdown'

const manual: Note = {
  id: 'n1',
  topicId: null,
  title: '스케줄링',
  body: '선점형',
  version: 1,
  createdAt: '2026-03-02T00:00:00Z',
  updatedAt: '2026-03-02T00:00:00Z',
}
const linked: Note = {
  ...manual,
  source: 'folder',
  linkId: '11111111-1111-4111-8111-111111111111',
  externalPath: '운영체제/스케줄링.md',
  externalModifiedAt: '2026-03-01T00:00:00Z',
  readOnly: true,
}

describe('읽기 전용 노트의 안내', () => {
  it('출처(폴더 경로)와 원래 앱에서 고친다는 안내를 보인다', () => {
    const html = renderToStaticMarkup(<LinkedNoteNotice note={linked} />)
    expect(html).toContain('폴더에서 읽어 온 노트입니다')
    expect(html).toContain('운영체제/스케줄링.md')
    expect(html).toContain('원래 쓰던 앱에서 고친 뒤 다시 연결하면 반영됩니다')
  })

  it('바깥에서 사라진 노트와 연결을 끊고 남긴 노트를 알린다', () => {
    expect(
      renderToStaticMarkup(<LinkedNoteNotice note={{ ...linked, externalMissing: true }} />),
    ).toContain('연결한 폴더에서 이 파일이 보이지 않습니다')
    const { linkId: _, ...kept } = linked
    expect(renderToStaticMarkup(<LinkedNoteNotice note={kept} />)).toContain(
      '연결을 끊고 남긴 노트입니다',
    )
  })
})

describe('읽기 전용 노트의 주제 옮기기', () => {
  function render(note: Note, readOnly?: boolean) {
    const qc = new QueryClient()
    qc.setQueryData(keys.topics, { topics: [], unassignedNoteCount: 1 })
    qc.setQueryData(keys.note(note.id), note)
    return renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <TopicDropdown noteId={note.id} readOnly={readOnly} />
      </QueryClientProvider>,
    )
  }

  it('읽기 전용이면 주제 선택 상자를 막는다', () => {
    const html = render(linked, true)
    expect(html).toMatch(/<button[^>]*disabled=""/)
    expect(html).toContain('옮길 수 없음')
    // 열리지 않는 선택 상자에는 펼침 화살표를 두지 않는다
    expect(html).not.toContain('chevron-down')
  })

  it('직접 쓴 노트의 주제 선택 상자는 그대로다', () => {
    expect(render(manual)).toBe(render(manual, false))
    expect(render(manual)).not.toMatch(/disabled=""/)
    expect(render(manual)).toContain('다른 주제로 옮기기')
    expect(render(manual)).toContain('chevron-down')
  })

  it('서버가 409 NOTE_READ_ONLY를 주면 원래 앱에서 고치라고 안내한다', () => {
    expect(moveNoteErrorMessage(new ApiError('NOTE_READ_ONLY', '서버 문구', 409))).toBe(
      NOTE_READ_ONLY_MESSAGE,
    )
  })
})

describe('추천 카드를 읽기 전용 노트에 넣기', () => {
  const target = (readOnly?: boolean): InsertTarget => ({
    noteId: 'n1',
    ...(readOnly && { readOnly }),
    boundaries: () => [0],
    describe: () => null,
    showIndicator: () => {},
    insert: async () => ({ ok: true }),
    save: async () => ({ ok: true }),
  })

  it('읽기 전용 노트에는 넣지 않고(끌기 막음) 직접 쓴 노트에는 그대로 넣는다', () => {
    expect(canInsertInto(target(true), 'n1')).toBe(false)
    expect(canInsertInto(target(), 'n1')).toBe(true)
    expect(READ_ONLY_INSERT_MESSAGE).toContain('버튼으로 답해')
  })
})
