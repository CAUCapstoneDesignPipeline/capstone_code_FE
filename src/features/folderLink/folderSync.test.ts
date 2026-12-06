import { afterEach, describe, expect, it } from 'vitest'
import type { NoteLink, NoteLinkSync, NoteLinkSyncFile, NoteLinkSyncFileResults } from '../../api'
import { startMock, type MockApi } from '../../test/mockSeed'
import {
  canPickFolder,
  collectFolder,
  decodeBody,
  fileSha256,
  sha256Hex,
  packBatches,
  pickFolder,
  runFolderSync,
  type FolderFileHandle,
  type FolderHandle,
  type FolderSyncApi,
} from './folderSync'
import { Sha256 } from './sha256'

// 지어낸 폴더: 파일 이름과 본문은 모두 시험용이다
const MODIFIED = Date.parse('2026-03-02T09:00:00Z')

function file(
  name: string,
  content: string | Uint8Array<ArrayBuffer>,
  lastModified = MODIFIED,
): FolderFileHandle {
  const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content
  return { kind: 'file', name, getFile: async () => new File([bytes], name, { lastModified }) }
}

function dir(name: string, children: (FolderFileHandle | FolderHandle)[]): FolderHandle {
  return {
    kind: 'directory',
    name,
    values: async function* () {
      yield* children
    },
  }
}

/** shasum -a 256으로 따로 낸 값 */
const SHA_MEMO = '191f7e1d8a7e306b134304ae1d9f3b19067a8d85b46183acb9aebc5198793a71'
const SHA_BOM_BODY = '0d804338c145ecfcc09b80066c094060325d1211ac0916e150770833eda5d213'

describe('폴더 읽기', () => {
  it('지원하는 형식만 읽고 점으로 시작하는 폴더·파일은 들어가지 않는다', async () => {
    const root = dir('강의 노트', [
      file('메모.md', '# 메모'),
      file('그림.png', 'x'),
      dir('.obsidian', [file('설정.md', '비밀 아님')]),
      file('.숨김.md', '숨김'),
      dir('운영체제', [
        file('스케줄링.markdown', '선점'),
        dir('메모리', [file('페이징.txt', '쪽')]),
      ]),
    ])
    const got = await collectFolder(root)
    expect(got.files.map((f) => f.path)).toEqual([
      '메모.md',
      '운영체제/메모리/페이징.txt',
      '운영체제/스케줄링.markdown',
    ])
    expect(got.ignoredCount).toBe(1)
    expect(got.files[0]).toMatchObject({
      sha256: SHA_MEMO,
      modifiedAt: '2026-03-02T09:00:00.000Z',
    })
  })

  it('해시는 BOM을 포함한 원본 바이트로 내고, 본문은 BOM을 뗀다', async () => {
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('본문')])
    const got = await collectFolder(dir('r', [file('a.md', bytes)]))
    expect(got.files[0]!.sha256).toBe(SHA_BOM_BODY)
    expect(decodeBody(bytes.buffer)).toEqual({ ok: true, text: '본문' })
    expect(decodeBody(new Uint8Array([0xff, 0xfe]).buffer)).toEqual({
      ok: false,
      reason: 'not_utf8',
    })
  })

  it('경로 형식 검사에 걸릴 이름은 보내지 않고 넘긴다 (요청 전체가 400이 되지 않게)', async () => {
    const got = await collectFolder(dir('r', [file('a\\b.md', 'x'), file('ok.md', 'y')]))
    expect(got.files.map((f) => f.path)).toEqual(['ok.md'])
    expect(got.skipped).toEqual([{ path: 'a\\b.md', reason: 'invalid_name' }])
  })

  it('서버가 받지 않는 글자(C1 제어 문자, 줄 구분자, 폭 없는 공백, 방향 덮어쓰기)가 든 이름은 넘기고 ZWJ는 받는다', async () => {
    const got = await collectFolder(
      dir('r', [
        file('a\u0085.md', 'x'),
        file('b\u2028.md', 'x'),
        dir('c\u200b', [file('d.md', 'x')]),
        file('e\u202e.md', 'x'),
        file('가족\u200d.md', 'x'),
      ]),
    )
    expect(got.files.map((f) => f.path)).toEqual(['가족\u200d.md'])
    expect(got.skipped.map((s) => s.reason)).toEqual([
      'invalid_name',
      'invalid_name',
      'invalid_name',
      'invalid_name',
    ])
  })

  it('NFC로 맞추면 같아지는 이름이 둘이면 뒤의 것을 넘긴다 (한 요청에 같은 경로가 실리지 않게)', async () => {
    const nfc = '한글.md'
    const nfd = nfc.normalize('NFD')
    const got = await collectFolder(dir('r', [file(nfc, 'x'), file(nfd, 'y')]))
    expect(got.files.map((f) => f.path)).toEqual([nfc])
    expect(got.skipped).toEqual([{ path: nfc, reason: 'invalid_name' }])
  })

  it('큰 파일은 통째로 읽지 않고 조각씩 읽어 같은 해시를 낸다', async () => {
    const bytes = new Uint8Array(1000).map((_, i) => (i * 31) % 256)
    class WholeReadForbidden extends File {
      override arrayBuffer(): Promise<ArrayBuffer> {
        throw new Error('통째로 읽으면 안 된다')
      }
    }
    const big: FolderFileHandle = {
      kind: 'file',
      name: '긴 기록.txt',
      getFile: async () => new WholeReadForbidden([bytes], '긴 기록.txt'),
    }
    const got = await collectFolder(dir('r', [big]), { hashInMemoryMax: 100, hashChunkBytes: 64 })
    expect(got.skipped).toEqual([])
    expect(got.files[0]!.sha256).toBe(await sha256Hex(bytes.buffer))
  })

  it('조각으로 낸 SHA-256은 알려진 값, 한꺼번에 낸 값과 같다', async () => {
    expect(new Sha256().hex()).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    )
    expect(new Sha256().update(new TextEncoder().encode('abc')).hex()).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    )
    expect(await fileSha256(new Blob([new TextEncoder().encode('# 메모')]), 0, 3)).toBe(SHA_MEMO)
    const bytes = new Uint8Array(1000).map((_, i) => (i * 7 + 3) % 256)
    const expected = await sha256Hex(bytes.buffer)
    for (const size of [1, 55, 56, 63, 64, 65, 128, 999]) {
      const hash = new Sha256()
      for (let i = 0; i < bytes.length; i += size) hash.update(bytes.subarray(i, i + size))
      expect(hash.hex()).toBe(expected)
    }
  })

  it('폴더를 고를 수 없는 브라우저를 가린다. 고르기를 취소하면 null이다', async () => {
    expect(canPickFolder({})).toBe(false)
    const abort = {
      showDirectoryPicker: async () => {
        throw new DOMException('취소', 'AbortError')
      },
    }
    expect(canPickFolder(abort)).toBe(true)
    expect(await pickFolder(abort)).toBeNull()
  })
})

describe('묶음 나누기', () => {
  const entry = (path: string, body?: string): NoteLinkSyncFile => ({
    path,
    modifiedAt: '2026-03-02T09:00:00Z',
    sha256: 'a'.repeat(64),
    ...(body !== undefined && { body }),
  })
  const size = (files: NoteLinkSyncFile[]) =>
    new TextEncoder().encode(JSON.stringify({ files })).length

  it('파일 수 한도로 나눈다', () => {
    const files = Array.from({ length: 5 }, (_, i) => entry(`${i}.md`))
    const { batches } = packBatches(files, { maxFilesPerRequest: 2, maxRequestBytes: 1 << 20 })
    expect(batches.map((b) => b.length)).toEqual([2, 2, 1])
  })

  it('요청 크기 한도를 넘지 않게 나누고, 혼자서도 넘는 파일은 따로 뺀다', () => {
    const files = [
      entry('a.md', '가'.repeat(30)),
      entry('b.md', '나'.repeat(30)),
      entry('c.md', '다'.repeat(400)),
    ]
    const limit = size([files[0]!]) + 10
    const { batches, tooLarge } = packBatches(files, {
      maxFilesPerRequest: 200,
      maxRequestBytes: limit,
    })
    expect(batches.map((b) => b.map((f) => f.path))).toEqual([['a.md'], ['b.md']])
    expect(tooLarge.map((f) => f.path)).toEqual(['c.md'])
    for (const b of batches) expect(size(b)).toBeLessThanOrEqual(limit)
  })

  it('딱 맞는 크기는 한 요청에 싣는다', () => {
    const files = [entry('a.md', 'x'), entry('b.md', 'y')]
    const { batches } = packBatches(files, {
      maxFilesPerRequest: 200,
      maxRequestBytes: size(files),
    })
    expect(batches).toHaveLength(1)
  })
})

describe('동기화 흐름 (모의 서버)', () => {
  let api: MockApi | null = null
  afterEach(async () => {
    await api?.close()
    api = null
  })

  function syncApi(
    mock: MockApi,
    onSend?: (files: NoteLinkSyncFile[]) => void,
  ): FolderSyncApi & { sent: NoteLinkSyncFile[][]; finished: number } {
    const sent: NoteLinkSyncFile[][] = []
    const client = {
      sent,
      finished: 0,
      start: (linkId: string) => mock.call<NoteLinkSync>('POST', `/note-links/${linkId}/syncs`),
      send: (linkId: string, syncId: string, files: NoteLinkSyncFile[]) => {
        onSend?.(files)
        sent.push(files)
        return mock.call<NoteLinkSyncFileResults>(
          'POST',
          `/note-links/${linkId}/syncs/${syncId}/files`,
          { files },
        )
      },
      finish: (linkId: string, syncId: string) => {
        client.finished++
        return mock.call<NoteLink>('POST', `/note-links/${linkId}/syncs/${syncId}/finish`)
      },
    }
    return client
  }

  it('처음에는 목록만 보내고 needs_body인 파일만 본문을 실으며, 다시 연결하면 바뀐 것만 반영한다', async () => {
    api = await startMock({ folderLink: true, syncLimits: { maxFilesPerRequest: 2 } })
    const link = await api.call<NoteLink>('POST', '/note-links', {
      kind: 'folder',
      name: '강의 노트',
    })
    const first = dir('강의 노트', [
      file('메모.md', '처음 메모'),
      dir('운영체제', [file('스케줄링.md', '선점형'), file('교착.md', '네 조건')]),
    ])
    const client = syncApi(api)
    const one = await runFolderSync(client, link.id, await collectFolder(first))
    expect(one.created.sort()).toEqual(['메모.md', '운영체제/교착.md', '운영체제/스케줄링.md'])
    expect(one.analyzeNoteIds).toHaveLength(3)
    expect(one.link?.lastSyncedAt).not.toBeNull()
    // 목록 묶음은 본문이 없고 파일 수 한도(2)를 지킨다
    expect(client.sent.every((b) => b.length <= 2)).toBe(true)
    expect(client.sent[0]!.every((f) => f.body === undefined)).toBe(true)

    // 하나는 고치고 하나는 지운 폴더로 다시 연결한다
    const second = dir('강의 노트', [
      file('메모.md', '처음 메모'),
      dir('운영체제', [file('스케줄링.md', '선점형과 비선점형')]),
    ])
    client.sent.length = 0
    const two = await runFolderSync(client, link.id, await collectFolder(second))
    expect(two).toMatchObject({ created: [], updated: ['운영체제/스케줄링.md'], unchangedCount: 1 })
    expect(two.missingCount).toBe(1)
    expect(two.analyzeNoteIds).toHaveLength(1)
    // 본문은 바뀐 파일 하나만 실었다
    expect(
      client.sent
        .flat()
        .filter((f) => f.body !== undefined)
        .map((f) => f.path),
    ).toEqual(['운영체제/스케줄링.md'])

    // 들어온 노트는 읽기 전용이고 출처가 붙는다. 고치면 409 NOTE_READ_ONLY다
    const notes = await api.call<{ notes: { id: string; title: string; readOnly?: boolean }[] }>(
      'GET',
      '/notes',
    )
    const note = notes.notes.find((n) => n.title === '스케줄링')!
    expect(note.readOnly).toBe(true)
    await expect(
      api.call('PUT', `/notes/${note.id}`, { title: '바꿈', body: 'x', version: 1 }),
    ).rejects.toThrow(/409.*NOTE_READ_ONLY/)
  })

  it('한 요청에 못 싣는 파일은 본문을 보내지 않고 너무 큰 파일로 보이며, 사라진 것으로 치지 않는다', async () => {
    api = await startMock({ folderLink: true, syncLimits: { maxRequestBytes: 600 } })
    const link = await api.call<NoteLink>('POST', '/note-links', { kind: 'folder', name: 'r' })
    const folder = dir('r', [file('짧음.md', '짧다'), file('긺.md', '길다'.repeat(300))])
    const summary = await runFolderSync(syncApi(api), link.id, await collectFolder(folder))
    expect(summary.created).toEqual(['짧음.md'])
    expect(summary.skipped).toEqual([{ path: '긺.md', reason: 'request_too_large' }])
    expect(summary.missingCount).toBe(0)
  })

  it('본문은 한 묶음씩 읽어 보내고, 한 요청보다 큰 파일은 본문을 읽지 않는다', async () => {
    const limit = 600
    api = await startMock({ folderLink: true, syncLimits: { maxRequestBytes: limit } })
    const link = await api.call<NoteLink>('POST', '/note-links', { kind: 'folder', name: 'r' })
    const log: string[] = []
    let watching = false
    class Watched extends File {
      override async arrayBuffer(): Promise<ArrayBuffer> {
        if (watching) log.push(`read ${this.name}`)
        return super.arrayBuffer()
      }
    }
    const watched = (name: string, content: string): FolderFileHandle => ({
      kind: 'file',
      name,
      getFile: async () => new Watched([content], name, { lastModified: MODIFIED }),
    })
    const names = ['1.md', '2.md', '3.md', '4.md', '5.md', '6.md']
    const folder = dir('r', [
      ...names.map((n) => watched(n, `${n} `.repeat(30))),
      watched('큰 기록.txt', 'x'.repeat(limit + 1)),
    ])
    const collected = await collectFolder(folder)
    watching = true
    const client = syncApi(api, (files) => {
      if (files.some((f) => f.body !== undefined)) log.push(`send ${files.length}`)
    })
    const summary = await runFolderSync(client, link.id, collected)

    expect(summary.created.sort()).toEqual(names)
    expect(summary.skipped).toEqual([{ path: '큰 기록.txt', reason: 'request_too_large' }])
    expect(log).not.toContain('read 큰 기록.txt')
    // 묶음이 찰 때마다 보낸다: 보내기 전에 읽어 둔 본문은 그 묶음과 다음 묶음의 첫 파일뿐이다
    const sends = log.filter((e) => e.startsWith('send'))
    expect(sends.length).toBeGreaterThan(1)
    let reads = 0
    for (const event of log) {
      if (event.startsWith('read')) reads++
      else {
        const n = Number(event.split(' ')[1])
        expect(reads).toBeLessThanOrEqual(n + 1)
        reads -= n
      }
    }
    expect(log.indexOf(sends[0]!)).toBeLessThan(log.lastIndexOf(`read ${names.at(-1)}`))
    for (const files of client.sent) {
      expect(new TextEncoder().encode(JSON.stringify({ files })).length).toBeLessThanOrEqual(limit)
    }
  })

  it('읽지 못한 파일이 있으면 끝내지 않아, 있던 노트가 사라진 것으로 표시되지 않는다', async () => {
    api = await startMock({ folderLink: true })
    const link = await api.call<NoteLink>('POST', '/note-links', { kind: 'folder', name: 'r' })
    await runFolderSync(
      syncApi(api),
      link.id,
      await collectFolder(dir('r', [file('a.md', '가'), file('b.md', '나')])),
    )
    const locked: FolderFileHandle = {
      kind: 'file',
      name: 'b.md',
      getFile: async () => {
        throw new DOMException('잠김', 'NotReadableError')
      },
    }
    const client = syncApi(api)
    const summary = await runFolderSync(
      client,
      link.id,
      await collectFolder(dir('r', [file('a.md', '가나'), locked])),
    )
    expect(client.finished).toBe(0)
    expect(summary).toMatchObject({ link: null, missingCount: null, unreadCount: 1 })
    expect(summary.updated).toEqual(['a.md'])
    expect(summary.skipped).toEqual([{ path: 'b.md', reason: 'read_failed' }])
    const links = await api.call<{ links: NoteLink[] }>('GET', '/note-links')
    expect(links.links.find((l) => l.id === link.id)?.missingCount).toBe(0)
  })

  it('서버가 넘긴 파일은 이유와 함께 요약에 남는다', async () => {
    api = await startMock({ folderLink: true, syncLimits: { maxAnalyzableChars: 5 } })
    const link = await api.call<NoteLink>('POST', '/note-links', { kind: 'folder', name: 'r' })
    const folder = dir('r', [file('긴 글.md', '분석 한도를 넘는 본문'), file('짧.md', '짧')])
    const summary = await runFolderSync(syncApi(api), link.id, await collectFolder(folder))
    expect(summary.created.sort()).toEqual(['긴 글.md', '짧.md'])
    expect(summary.tooLongToAnalyze).toEqual(['긴 글.md'])
    expect(summary.analyzeNoteIds).toHaveLength(1)
  })

  it('폴더가 서버의 단계 한도를 넘는 파일은 보내지 않고 너무 깊은 파일로 보인다 (요청이 400이 되지 않는다)', async () => {
    api = await startMock({ folderLink: true, syncLimits: { maxFolderDepth: 2 } })
    const link = await api.call<NoteLink>('POST', '/note-links', { kind: 'folder', name: 'r' })
    const folder = dir('r', [
      file('위.md', '1'),
      dir('가', [dir('나', [file('둘.md', '2'), dir('다', [file('셋.md', '3')])])]),
    ])
    const client = syncApi(api)
    const summary = await runFolderSync(client, link.id, await collectFolder(folder))
    expect(summary.created.sort()).toEqual(['가/나/둘.md', '위.md'])
    expect(summary.skipped).toEqual([{ path: '가/나/다/셋.md', reason: 'too_deep' }])
    expect(client.sent.flat().map((f) => f.path)).not.toContain('가/나/다/셋.md')
    expect(summary.link).not.toBeNull()
  })

  it('한 요청에 새 폴더(주제)를 한도만큼만 실어 나눠 보낸다 (413이 되지 않는다)', async () => {
    api = await startMock({ folderLink: true, syncLimits: { maxNewTopicsPerRequest: 3 } })
    const link = await api.call<NoteLink>('POST', '/note-links', { kind: 'folder', name: 'r' })
    // 과목 넷에 하위 폴더 하나씩: 새 주제 8개. 같은 폴더의 파일은 한 번만 센다
    const subjects = ['가', '나', '다', '라'].map((s) =>
      dir(s, [
        file('요약.md', `${s} 요약`),
        dir('주차', [file('1.md', `${s} 1`), file('2.md', `${s} 2`)]),
      ]),
    )
    const client = syncApi(api)
    const summary = await runFolderSync(client, link.id, await collectFolder(dir('r', subjects)))
    expect(summary.created).toHaveLength(12)
    const bodies = client.sent.filter((b) => b.some((f) => f.body !== undefined))
    expect(bodies.length).toBeGreaterThan(1)
    const seen = new Set<string>()
    for (const files of bodies) {
      const fresh = new Set<string>()
      for (const f of files) {
        const parts = f.path.split('/').slice(0, -1)
        parts.forEach((_, i) => {
          const folder = parts.slice(0, i + 1).join('/')
          if (!seen.has(folder)) fresh.add(folder)
        })
      }
      expect(fresh.size).toBeLessThanOrEqual(3)
      fresh.forEach((f) => seen.add(f))
    }
  })

  it('계정의 주제 수 한도에 닿으면 413으로 멈추고 끝내지 않는다', async () => {
    api = await startMock({ folderLink: true, syncLimits: { maxTopics: 1 } })
    const link = await api.call<NoteLink>('POST', '/note-links', { kind: 'folder', name: 'r' })
    const client = syncApi(api)
    const folder = dir('r', [dir('가', [file('1.md', '1')]), dir('나', [file('2.md', '2')])])
    await expect(runFolderSync(client, link.id, await collectFolder(folder))).rejects.toThrow(
      /413.*UPLOAD_LIMIT_EXCEEDED/,
    )
    expect(client.finished).toBe(0)
  })

  it('본문에 저장할 수 없는 글자가 있는 파일은 서버가 넘기고, 빈 파일은 분석에 맡기지 않는다', async () => {
    api = await startMock({ folderLink: true })
    const link = await api.call<NoteLink>('POST', '/note-links', { kind: 'folder', name: 'r' })
    const folder = dir('r', [
      file('utf16.txt', 'a\u0000b\u0000'),
      file('빈.md', '  \n'),
      file('정상.md', '정상'),
    ])
    const summary = await runFolderSync(syncApi(api), link.id, await collectFolder(folder))
    expect(summary.created.sort()).toEqual(['빈.md', '정상.md'])
    expect(summary.skipped).toEqual([{ path: 'utf16.txt', reason: 'unsupported_type' }])
    expect(summary.analyzeNoteIds).toHaveLength(1)
  })

  it('플래그가 꺼진 계정은 동기화를 시작하지 못한다 (404)', async () => {
    api = await startMock()
    await expect(api.call('POST', '/note-links', { kind: 'folder', name: 'r' })).rejects.toThrow(
      /404/,
    )
  })
})
