import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, type NoteLink } from '../../api'
import { keys } from '../../data/queries'
import { findAll, findButton, type AnyElement } from '../../test/elementTree'
import { AuthContext } from '../auth/authContext'
import {
  DELETE_ACCOUNT_DESCRIPTION,
  DISCONNECT_CHOICES,
  deleteAccountErrorMessage,
  disconnectDoneText,
  disconnectErrorMessage,
  exportErrorMessage,
  isDeleteConfirmation,
} from './accountText'
import { DeleteAccountDialog, DeleteAccountDialogView } from './DeleteAccountDialog'
import { DisconnectLinkDialog, DisconnectLinkDialogView } from './DisconnectLinkDialog'
import { ExportDialog, ExportDialogView } from './ExportDialog'
import { LinkedFoldersDialog } from './LinkedFoldersDialog'

const link: NoteLink = {
  id: '11111111-1111-4111-8111-111111111111',
  kind: 'folder',
  name: '강의 노트',
  noteCount: 12,
  missingCount: 0,
  createdAt: '2026-03-02T00:00:00Z',
  lastSyncedAt: '2026-03-03T00:00:00Z',
}

const apiError = (code: string) => new ApiError(code as never, '서버 문구', 400)

afterEach(() => vi.unstubAllGlobals())

/** 이 안에서는 서버로 나가는 요청이 없어야 한다 */
function stubFetch() {
  const fetchSpy = vi.fn(async () => new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', fetchSpy)
  return fetchSpy
}

function inApp(node: React.ReactNode, links: NoteLink[] = [link]) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  qc.setQueryData(keys.noteLinks, links)
  return (
    <QueryClientProvider client={qc}>
      <AuthContext.Provider
        value={{
          user: { id: 'u1', email: 'fixture@example.test' } as never,
          logout: async () => {},
          accountDeleted: () => {},
        }}
      >
        {node}
      </AuthContext.Provider>
    </QueryClientProvider>
  )
}

describe('탈퇴 확인 창', () => {
  const view = (typed: string, over: { pending?: boolean } = {}) => {
    const onConfirm = vi.fn()
    const tree = DeleteAccountDialogView({
      typed,
      onTypedChange: () => {},
      pending: over.pending ?? false,
      error: null,
      onConfirm,
      onCancel: () => {},
    })
    return { tree, onConfirm }
  }

  it('확인 문구를 맞게 입력해야 버튼이 켜진다 (앞뒤 공백과 분해된 글자는 서버처럼 같게 본다)', () => {
    for (const typed of ['', '삭제', '계정삭제', '계정 삭제하기', '계정  삭제']) {
      expect(findButton(view(typed).tree, '탈퇴').props.disabled).toBe(true)
    }
    for (const typed of ['계정 삭제', ' 계정 삭제 ', '계정 삭제'.normalize('NFD')]) {
      expect(findButton(view(typed).tree, '탈퇴').props.disabled).toBe(false)
    }
    expect(isDeleteConfirmation('계정 삭제')).toBe(true)
    expect(isDeleteConfirmation('계정 삭제.')).toBe(false)
  })

  it('버튼을 누르거나 Enter를 눌러도 문구가 틀리면 요청으로 이어지지 않는다', () => {
    const { tree, onConfirm } = view('계정삭제')
    ;(findButton(tree, '탈퇴').props.onClick as () => void)()
    const form = findAll(tree, (el) => el.type === 'form')[0]!
    const preventDefault = vi.fn()
    ;(form.props.onSubmit as (e: unknown) => void)({ preventDefault })
    expect(preventDefault).toHaveBeenCalled()
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('문구가 맞아도 요청 중이면 다시 보내지 않고, 맞고 요청 중이 아니면 한 번 보낸다', () => {
    const busy = view('계정 삭제', { pending: true })
    ;(findButton(busy.tree, '탈퇴').props.onClick as () => void)()
    expect(busy.onConfirm).not.toHaveBeenCalled()

    const ready = view('계정 삭제')
    ;(findButton(ready.tree, '탈퇴').props.onClick as () => void)()
    expect(ready.onConfirm).toHaveBeenCalledTimes(1)
  })

  it('되돌릴 수 없다는 안내와 입력칸을 보인다', () => {
    const html = renderToStaticMarkup(view('').tree as React.ReactElement)
    expect(html).toContain('계정과 모든 노트를 삭제할까요?')
    expect(html).toContain('되돌릴 수 없습니다')
    expect(DELETE_ACCOUNT_DESCRIPTION).toContain('"계정 삭제"')
    expect(html).toContain('aria-label="확인 문구"')
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>탈퇴<\/button>/)
  })

  it('창을 열기만 해서는 요청이 나가지 않는다', () => {
    const fetchSpy = stubFetch()
    renderToStaticMarkup(inApp(<DeleteAccountDialog onClose={() => {}} />))
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('오류는 error.code로 가른다', () => {
    expect(deleteAccountErrorMessage(apiError('VALIDATION_FAILED'))).toContain('맞지 않습니다')
    expect(deleteAccountErrorMessage(apiError('UNAUTHENTICATED'))).toContain('로그인')
    expect(deleteAccountErrorMessage(apiError('INTERNAL'))).toContain('계정은 그대로입니다')
  })
})

describe('연결 끊기 확인 창', () => {
  const view = (notes: 'keep' | 'delete', pending = false) => {
    const onConfirm = vi.fn()
    const onNotesChange = vi.fn()
    const tree = DisconnectLinkDialogView({
      link,
      notes,
      onNotesChange,
      pending,
      error: null,
      onConfirm,
      onCancel: () => {},
    }) as AnyElement
    return { tree, onConfirm, onNotesChange }
  }

  it('노트와 분석 결과를 남길지 지울지 고르게 하고, 지우기는 되돌릴 수 없다고 알린다', () => {
    const html = renderToStaticMarkup(view('keep').tree)
    expect(html).toContain('&#x27;강의 노트&#x27; 연결을 끊을까요?')
    expect(html).toContain('노트와 분석 결과 남기기')
    expect(html).toContain('노트와 분석 결과 지우기')
    expect(html).toContain('읽기 전용으로 남고')
    expect(html).toContain('되돌릴 수 없고')
    expect(html).toMatch(/role="radio" aria-checked="true"[^>]*>.*?남기기/)
    // 고르지 않은 쪽은 점이 아니라 빈 동그라미라 선택 표시로 읽히지 않는다
    expect(html).not.toContain('Icon/dot')
    expect(html.match(/Icon\/check/g)).toHaveLength(1)
  })

  it('처음에는 남기는 쪽이 골라져 있고, 고른 처리에 따라 버튼 문구가 바뀐다', () => {
    expect(view('keep').tree.props.confirmLabel).toBe('연결 끊기')
    expect(view('delete').tree.props.confirmLabel).toBe('연결 끊고 지우기')
  })

  it('선택지를 누르면 고른 값이 바뀔 뿐 요청 핸들러는 부르지 않는다', () => {
    const { tree, onConfirm, onNotesChange } = view('keep')
    const radios = findAll(tree, (el) => el.props.role === 'radio')
    expect(radios).toHaveLength(DISCONNECT_CHOICES.length)
    ;(radios[1]!.props.onClick as () => void)()
    expect(onNotesChange).toHaveBeenCalledWith('delete')
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('끊는 버튼(확인)을 눌러야 요청 핸들러가 불린다', () => {
    const { tree, onConfirm } = view('delete')
    expect(onConfirm).not.toHaveBeenCalled()
    ;(tree.props.onConfirm as () => void)()
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('창을 열거나 목록 창을 그리기만 해서는 요청이 나가지 않는다', () => {
    const fetchSpy = stubFetch()
    renderToStaticMarkup(inApp(<DisconnectLinkDialog link={link} onClose={() => {}} />))
    renderToStaticMarkup(inApp(<LinkedFoldersDialog onClose={() => {}} />))
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('목록 창은 연결마다 끊기 버튼을 두고, 연결이 없으면 없다고 알린다', () => {
    const html = renderToStaticMarkup(inApp(<LinkedFoldersDialog onClose={() => {}} />))
    expect(html).toContain('강의 노트')
    expect(html).toContain('노트 12개')
    expect(html).toContain('연결 끊기</button>')
    const empty = renderToStaticMarkup(inApp(<LinkedFoldersDialog onClose={() => {}} />, []))
    expect(empty).toContain('연결한 폴더가 없습니다.')
    expect(empty).not.toContain('연결 끊기</button>')
  })

  it('끝난 뒤 안내와 오류를 문구로 보인다', () => {
    expect(disconnectDoneText(link, 'keep')).toContain('읽기 전용으로 남겼습니다')
    expect(disconnectDoneText(link, 'delete')).toContain('분석 결과를 지웠습니다')
    expect(disconnectErrorMessage(apiError('NOT_FOUND'))).toContain('이미 끊어졌거나')
    expect(disconnectErrorMessage(apiError('INTERNAL'))).toContain('연결을 끊지 못했습니다')
  })
})

describe('내보내기 창', () => {
  const view = (over: Partial<Parameters<typeof ExportDialogView>[0]> = {}) => {
    const onConfirm = vi.fn()
    const onIncludeLinkedChange = vi.fn()
    const tree = ExportDialogView({
      includeLinked: false,
      onIncludeLinkedChange,
      pending: false,
      error: null,
      onConfirm,
      onCancel: () => {},
      ...over,
    }) as AnyElement
    return { tree, onConfirm, onIncludeLinkedChange }
  }

  it('연결한 노트를 넣을지 고르게 하고 기본은 넣지 않는다', () => {
    const html = renderToStaticMarkup(view().tree)
    expect(html).toContain('연결한 폴더에서 읽어 온 노트도 넣기')
    expect(html).toContain('기본으로는 넣지 않습니다')
    expect(html).not.toContain('checked=""')
    expect(renderToStaticMarkup(view({ includeLinked: true }).tree)).toContain('checked=""')
  })

  it('받는 동안에는 진행 안내를 보이고, 실패하면 이유와 다시 내려받기를 보인다', () => {
    const pending = renderToStaticMarkup(view({ pending: true }).tree)
    expect(pending).toContain('노트를 묶는 중입니다')
    const failed = view({ error: exportErrorMessage(apiError('INTERNAL')) })
    expect(renderToStaticMarkup(failed.tree)).toContain('노트를 내보내지 못했습니다')
    expect(failed.tree.props.confirmLabel).toBe('다시 내려받기')
  })

  it('내려받기를 눌러야 요청 핸들러가 불리고, 열기만 해서는 요청이 나가지 않는다', () => {
    const { tree, onConfirm } = view()
    expect(onConfirm).not.toHaveBeenCalled()
    ;(tree.props.onConfirm as () => void)()
    expect(onConfirm).toHaveBeenCalledTimes(1)

    const fetchSpy = stubFetch()
    renderToStaticMarkup(inApp(<ExportDialog onClose={() => {}} />))
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('네트워크 오류와 만료를 error.code로 가른다', () => {
    expect(
      exportErrorMessage(new ApiError('NETWORK_ERROR', '서버에 연결할 수 없습니다.', 0)),
    ).toContain('연결하지 못했습니다')
    // 받기 시작한 뒤 끊겼다 (서버가 zip을 쓰다 실패하면 오류 본문 없이 끊는다)
    expect(
      exportErrorMessage(new ApiError('NETWORK_ERROR', '받는 도중 연결이 끊겼습니다.', 200)),
    ).toContain('내려받는 도중 연결이 끊겨')
    expect(exportErrorMessage(apiError('UNAUTHENTICATED'))).toContain('로그인')
  })
})
