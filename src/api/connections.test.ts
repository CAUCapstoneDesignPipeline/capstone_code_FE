import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { exportAccountNotes, deleteAccount } from './account'
import { getAnalysisProgress, requestAnalysisBatch } from './analysis'
import { setSession } from './client'
import { confirmConversion, startConversion, uploadSourceFile } from './conversions'
import { ApiError } from './errors'
import { deleteExampleNotes, installExampleNotes } from './exampleNotes'
import {
  createNoteLink,
  deleteNoteLink,
  finishNoteLinkSync,
  listNoteLinks,
  sendNoteLinkSyncFiles,
  startNoteLinkSync,
} from './noteLinks'

const fetchMock = vi.fn()
beforeEach(() => {
  vi.stubEnv('VITE_API_BASE_URL', 'http://api.test/api')
  vi.stubGlobal('fetch', fetchMock)
  setSession({ accessToken: 'tok', expiresIn: 900 } as never)
})
afterEach(() => {
  setSession(null)
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  fetchMock.mockReset()
})

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const call = () => {
  const [raw, options] = fetchMock.mock.calls[0]
  return { url: String(raw), options: options as RequestInit }
}
const sentBody = () => JSON.parse(String(call().options.body))

const PROGRESS = {
  noteCount: 4,
  analyzedCount: 1,
  runningCount: 1,
  waitingCount: 1,
  failedCount: 0,
  excludedCount: 1,
}

describe('분석 진행 현황과 일괄 접수', () => {
  it('진행 현황을 GET으로 읽는다', async () => {
    fetchMock.mockResolvedValue(json(PROGRESS))
    expect(await getAnalysisProgress()).toEqual(PROGRESS)
    expect(call().url).toBe('http://api.test/api/analysis/progress')
    expect(call().options.method).toBe('GET')
  })

  it('noteIds 없이 보내면 본문이 없고, 주면 noteIds만 보낸다', async () => {
    fetchMock.mockResolvedValue(json({ accepted: 3, progress: PROGRESS }, 202))
    expect((await requestAnalysisBatch()).accepted).toBe(3)
    expect(call().url).toBe('http://api.test/api/analysis/batch')
    expect(call().options.method).toBe('POST')
    expect(call().options.body).toBeUndefined()

    fetchMock.mockReset()
    fetchMock.mockResolvedValue(json({ accepted: 1, progress: PROGRESS }, 202))
    await requestAnalysisBatch(['a', 'b'])
    expect(sentBody()).toEqual({ noteIds: ['a', 'b'] })
  })

  it('오류는 error.code로 가른다', async () => {
    fetchMock.mockResolvedValue(
      json({ error: { code: 'AI_UNAVAILABLE', message: '꺼져 있습니다.' } }, 503),
    )
    await expect(requestAnalysisBatch()).rejects.toMatchObject({
      code: 'AI_UNAVAILABLE',
      status: 503,
    })
  })
})

describe('예시 노트', () => {
  it('넣기는 POST, 지우기는 DELETE이고 204면 아무것도 돌려주지 않는다', async () => {
    fetchMock.mockResolvedValue(json({ noteCount: 6 }, 201))
    expect(await installExampleNotes()).toEqual({ noteCount: 6 })
    expect(call().url).toBe('http://api.test/api/example-notes')
    expect(call().options.method).toBe('POST')

    fetchMock.mockReset()
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }))
    expect(await deleteExampleNotes()).toBeUndefined()
    expect(call().options.method).toBe('DELETE')
  })
})

describe('폴더 연결', () => {
  it('목록은 links 배열만 돌려준다', async () => {
    fetchMock.mockResolvedValue(json({ links: [{ id: 'l1' }] }))
    expect(await listNoteLinks()).toEqual([{ id: 'l1' }])
    expect(call().url).toBe('http://api.test/api/note-links')
  })

  it('만들기는 kind와 name을 보낸다', async () => {
    fetchMock.mockResolvedValue(json({ id: 'l1' }, 201))
    await createNoteLink({ kind: 'folder', name: '강의' })
    expect(call().options.method).toBe('POST')
    expect(sentBody()).toEqual({ kind: 'folder', name: '강의' })
  })

  it('끊기는 notes를 쿼리로 보낸다', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }))
    await deleteNoteLink('l 1', 'keep')
    expect(call().url).toBe('http://api.test/api/note-links/l%201?notes=keep')
    expect(call().options.method).toBe('DELETE')
  })

  it('동기화 세 요청은 경로의 id를 인코딩해 보낸다', async () => {
    fetchMock.mockResolvedValue(json({ id: 's1' }, 201))
    await startNoteLinkSync('l1')
    expect(call().url).toBe('http://api.test/api/note-links/l1/syncs')

    fetchMock.mockReset()
    fetchMock.mockResolvedValue(json({ results: [] }))
    const files = [{ path: 'a/b.md', modifiedAt: '2026-11-20T08:14:00Z', sha256: 'x'.repeat(64) }]
    await sendNoteLinkSyncFiles('l1', 's/1', files)
    expect(call().url).toBe('http://api.test/api/note-links/l1/syncs/s%2F1/files')
    expect(sentBody()).toEqual({ files })

    fetchMock.mockReset()
    fetchMock.mockResolvedValue(json({ id: 'l1' }))
    await finishNoteLinkSync('l1', 's1')
    expect(call().url).toBe('http://api.test/api/note-links/l1/syncs/s1/finish')
    expect(call().options.method).toBe('POST')
  })

  it('동기화 충돌은 NOTE_LINK_SYNC_CONFLICT 코드로 온다', async () => {
    fetchMock.mockResolvedValue(
      json({ error: { code: 'NOTE_LINK_SYNC_CONFLICT', message: '다시 시작하세요.' } }, 409),
    )
    const error = await finishNoteLinkSync('l1', 's1').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ code: 'NOTE_LINK_SYNC_CONFLICT', status: 409 })
  })
})

describe('내보내기와 탈퇴', () => {
  it('내보내기는 파일과 Content-Disposition의 파일 이름을 돌려준다', async () => {
    fetchMock.mockResolvedValue(
      new Response('zip', {
        headers: {
          'Content-Type': 'application/zip',
          'Content-Disposition': 'attachment; filename="capstone-notes-20261206.zip"',
        },
      }),
    )
    const file = await exportAccountNotes(true)
    expect(call().url).toBe('http://api.test/api/account/export?includeLinked=true')
    expect((call().options.headers as Record<string, string>).Accept).toContain('application/zip')
    expect(file.filename).toBe('capstone-notes-20261206.zip')
    expect(await file.blob.text()).toBe('zip')
  })

  it('기본은 includeLinked=false이고 UTF-8 파일 이름도 읽는다', async () => {
    fetchMock.mockResolvedValue(
      new Response('zip', {
        headers: { 'Content-Disposition': "attachment; filename*=UTF-8''%EB%85%B8%ED%8A%B8.zip" },
      }),
    )
    const file = await exportAccountNotes()
    expect(call().url).toBe('http://api.test/api/account/export?includeLinked=false')
    expect(file.filename).toBe('노트.zip')
  })

  it('받는 도중 끊기면 잘린 파일을 돌려주지 않고 받은 상태를 담은 NETWORK_ERROR로 던진다', async () => {
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('PK'))
        controller.error(new TypeError('network error'))
      },
    })
    fetchMock.mockResolvedValue(new Response(body, { status: 200 }))
    await expect(exportAccountNotes()).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
      status: 200,
    })
  })

  it('서버에 닿지 못하면 상태 0의 NETWORK_ERROR다', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    await expect(exportAccountNotes()).rejects.toMatchObject({ code: 'NETWORK_ERROR', status: 0 })
  })

  it('내보내기 실패는 JSON 오류로 던진다', async () => {
    fetchMock.mockResolvedValue(
      json({ error: { code: 'VALIDATION_FAILED', message: '잘못' } }, 400),
    )
    await expect(exportAccountNotes()).rejects.toMatchObject({ code: 'VALIDATION_FAILED' })
  })

  it('탈퇴는 확인 문구를 그대로 보낸다', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }))
    expect(await deleteAccount('계정 삭제')).toBeUndefined()
    expect(call().url).toBe('http://api.test/api/account/delete')
    expect(sentBody()).toEqual({ confirm: '계정 삭제' })
  })
})

describe('가져오기 변환', () => {
  it('파일 올리기는 multipart로 보내고 Content-Type을 직접 정하지 않는다', async () => {
    fetchMock.mockResolvedValue(json({ fileId: 'f1' }, 201))
    await uploadSourceFile(new Blob(['%PDF-'], { type: 'application/pdf' }), '강의.pdf')
    expect(call().url).toBe('http://api.test/api/source-files')
    const { body, headers } = call().options
    expect(body).toBeInstanceOf(FormData)
    expect((body as FormData).get('file')).toBeInstanceOf(Blob)
    expect(((body as FormData).get('file') as File).name).toBe('강의.pdf')
    expect(headers as Record<string, string>).not.toHaveProperty('Content-Type')
  })

  it('변환 시작과 확정은 JSON으로 보낸다', async () => {
    fetchMock.mockResolvedValue(json({ id: 'c1' }, 202))
    await startConversion('f1', 'key-1')
    expect(call().url).toBe('http://api.test/api/conversions')
    expect(sentBody()).toEqual({ fileId: 'f1', idempotencyKey: 'key-1' })

    fetchMock.mockReset()
    fetchMock.mockResolvedValue(json({ noteId: 'n1' }, 201))
    const input = {
      expectedResultRevision: 1,
      idempotencyKey: 'k',
      title: '제목',
      topicId: null,
      markdown: '본문',
      expectedMarkdownSha256: 'a'.repeat(64),
    }
    await confirmConversion('c1', input)
    expect(call().url).toBe('http://api.test/api/conversions/c1/confirm')
    expect(sentBody()).toEqual(input)
  })
})
