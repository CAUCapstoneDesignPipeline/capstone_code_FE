import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { createMockServer } from './server.mjs'

// --convert-handwriting (필기 변환, docs #73 제안). 옵션이 없으면 응답이 그대로인 것, 판정 순서, 진행, 결과, 쪽 수 한도.

let server: ReturnType<typeof createMockServer> | undefined
let base = ''
let token = ''

async function start(options: Parameters<typeof createMockServer>[0] = {}, runMs = 30) {
  server = createMockServer({ ...options, analysis: { debounceMs: 10_000, runMs } })
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  token = (
    (await (await fetch(`${base}/auth/dev/token`, { method: 'POST' })).json()) as {
      accessToken: string
    }
  ).accessToken
}

afterEach(async () => {
  if (server) await new Promise<void>((resolve) => server!.close(() => resolve()))
  server = undefined
})

async function call<T = any>(method: string, path: string, body?: unknown) {
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const res = await fetch(base + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  return { status: res.status, data: (text ? JSON.parse(text) : undefined) as T }
}

const code = (r: { data: any }) => r.data?.error?.code

async function upload(bytes: string | Uint8Array, name: string, type = 'application/pdf') {
  const form = new FormData()
  form.append('file', new Blob([bytes], { type }), name)
  const res = await fetch(`${base}/source-files`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  })
  return { status: res.status, data: JSON.parse(await res.text()) }
}

const LONG = '이것은 지어낸 문장입니다. '.repeat(10)
/** 쪽마다 `/Type /Page`가 있는 지어낸 PDF */
const pdf = (pages: number) =>
  `%PDF-1.4\n${Array.from({ length: pages }, () => `<< /Type /Page >>\n(${LONG}) Tj\n`).join('')}%%EOF`
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])

async function fileOf(pages: number, name = '필기.pdf') {
  return (await upload(pdf(pages), name)).data.fileId as string
}

const begin = (fileId: string, idempotencyKey: string, handwritten?: boolean) =>
  call('POST', '/conversions', {
    fileId,
    idempotencyKey,
    ...(handwritten !== undefined && { handwritten }),
  })

async function settle(conversionId: string) {
  for (let i = 0; i < 300; i++) {
    const job = (await call('GET', `/conversions/${conversionId}`)).data
    if (job.status === 'succeeded' || job.status === 'failed' || job.status === 'cancelled')
      return job
    await new Promise((r) => setTimeout(r, 10))
  }
  throw new Error('변환이 끝나지 않았다')
}

const plain = { graphV2Enabled: false, graphV2StarfieldEnabled: false, graphV2SandEnabled: false }

describe('옵션이 없으면', () => {
  it('GET /features는 그대로이고 새 경로는 404다', async () => {
    await start()
    expect((await call('GET', '/features')).data).toEqual(plain)
    expect((await call('GET', '/conversion-usage')).status).toBe(404)
    expect((await call('GET', '/developer/features')).status).toBe(403)
  })

  it('--conversion만 있으면 가져오기는 지금과 같고 필기 변환의 필드·경로는 없다', async () => {
    await start({ conversion: true })
    const features = (await call('GET', '/features')).data
    expect(features).toEqual({ ...plain, conversionEnabled: true })
    expect((await call('GET', '/conversion-usage')).status).toBe(404)

    const fileId = await fileOf(3)
    const job = (await begin(fileId, 'k1')).data
    expect(job).not.toHaveProperty('handwritten')
    expect(job).not.toHaveProperty('progress')
    const done = await settle(job.id)
    expect(done).not.toHaveProperty('progress')
    const result = (await call('GET', `/conversions/${job.id}/result`)).data
    expect(result).not.toHaveProperty('unknownRegions')
    for (const page of result.pages) expect(page).not.toHaveProperty('route')

    // 플래그가 없는 계정은 handwritten: true가 400이다 (false는 보내도 지금과 같이 글자 층이다)
    const rejected = await begin(fileId, 'k2', true)
    expect([rejected.status, code(rejected)]).toEqual([400, 'VALIDATION_FAILED'])
    expect((await begin(fileId, 'k3', false)).status).toBe(202)
  })
})

describe('--convert-handwriting', () => {
  it('GET /features에 convertHandwritingEnabled가 오고 파일 변환도 함께 켜진다', async () => {
    await start({ convertHandwriting: true })
    expect((await call('GET', '/features')).data).toEqual({
      ...plain,
      conversionEnabled: true,
      convertHandwritingEnabled: true,
    })
  })

  it('개발자 플래그 목록과 PUT에 in_note_find·convert_handwriting 줄이 있다 (audience 세 단계)', async () => {
    await start({ convertHandwriting: true, inNoteFind: true })
    const rows = (await call('GET', '/developer/features')).data.features
    expect(rows.map((r: { key: string }) => r.key)).toEqual(['in_note_find', 'convert_handwriting'])
    expect(rows[1]).toMatchObject({ enabled: true, audience: 'developers', updatedBy: null })

    const all = await call('PUT', '/developer/features/convert_handwriting', {
      enabled: true,
      audience: 'all',
    })
    expect(all.data).toMatchObject({ key: 'convert_handwriting', enabled: true, audience: 'all' })
    // 끄면 audience는 developers로 되돌아가고 /features에서 두 필드가 사라진다
    const off = await call('PUT', '/developer/features/convert_handwriting', { enabled: false })
    expect(off.data).toMatchObject({ enabled: false, audience: 'developers' })
    expect((await call('PUT', '/developer/features/in_note_find', { enabled: false })).status).toBe(
      200,
    )
    expect((await call('GET', '/features')).data).toEqual({ ...plain, conversionEnabled: true })
    const bad = await call('PUT', '/developer/features/convert_handwriting', {
      enabled: true,
      audience: 'everyone',
    })
    expect([bad.status, code(bad)]).toEqual([400, 'VALIDATION_FAILED'])
  })

  it('--in-note-find만 있어도 플래그 줄이 있고 끄면 inNoteFindEnabled가 없다', async () => {
    await start({ inNoteFind: true })
    expect((await call('GET', '/features')).data).toEqual({ ...plain, inNoteFindEnabled: true })
    const rows = (await call('GET', '/developer/features')).data.features
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ key: 'in_note_find', enabled: true, audience: 'developers' })
    await call('PUT', '/developer/features/in_note_find', { enabled: false })
    expect((await call('GET', '/features')).data).toEqual(plain)
  })

  it('필기 변환은 쪽마다 진행하고 route handwriting 쪽, [읽지 못함], unknownRegions, 실패한 쪽이 섞인다', async () => {
    // 4쪽 작업은 runMs × 3 동안 돈다. 중간 값을 볼 수 있게 넉넉히 둔다 (느린 CI에서 폴링 한 번이 늦어도 중간을 지나치지 않게)
    await start({ convertHandwriting: true }, 400)
    const fileId = await fileOf(4)
    const started = (await begin(fileId, 'h1', true)).data
    expect(started).toMatchObject({
      handwritten: true,
      status: 'queued',
      progress: { totalPages: 4, finishedPages: 0 },
    })
    const seen = new Set<number>()
    let job = started
    for (let i = 0; i < 1000 && job.status !== 'succeeded'; i++) {
      job = (await call('GET', `/conversions/${started.id}`)).data
      seen.add(job.progress.finishedPages)
      await new Promise((r) => setTimeout(r, 10))
    }
    expect(job).toMatchObject({
      status: 'succeeded',
      handwritten: true,
      progress: { totalPages: 4, finishedPages: 4 },
    })
    // 중간 값이 있다: 한꺼번에 0에서 4가 되지 않는다
    expect([...seen].some((n) => n > 0 && n < 4)).toBe(true)

    const result = (await call('GET', `/conversions/${started.id}/result`)).data
    expect(result.pages).toEqual([
      { page: 1, status: 'converted', errorCode: null, route: 'handwriting' },
      { page: 2, status: 'converted', errorCode: null, route: 'handwriting' },
      { page: 3, status: 'failed', errorCode: 'UNAVAILABLE', route: 'handwriting' },
      { page: 4, status: 'converted', errorCode: null, route: 'handwriting' },
    ])
    expect(result.markdown).toContain('[읽지 못함]')
    expect(result.markdown).toContain('\\text{[읽지 못함]}')
    expect(result.unknownRegions.map((r: { page: number }) => r.page)).toEqual([1, 4])
    expect(result.unknownRegions[0]).toMatchObject({ page: 1, reason: expect.any(String) })

    // 확정: 본문을 고치지 않아도 mappingStatus는 unverified다
    const confirmed = await call('POST', `/conversions/${started.id}/confirm`, {
      expectedResultRevision: 1,
      idempotencyKey: 'c1',
      title: '필기 정리',
      topicId: null,
      markdown: result.markdown,
      expectedMarkdownSha256: result.markdownSha256,
    })
    expect([confirmed.status, confirmed.data.mappingStatus]).toEqual([201, 'unverified'])
  })

  it('쪽이 하나면 실패한 쪽 없이 모두 옮긴다. 이름에 실패가 있으면 작업이 실패한다', async () => {
    await start({ convertHandwriting: true })
    const image = (await upload(PNG, '칠판.png', 'image/png')).data.fileId
    const one = await settle((await begin(image, 'i1', true)).data.id)
    expect(one.status).toBe('succeeded')
    const result = (await call('GET', `/conversions/${one.id}/result`)).data
    expect(result.pages).toEqual([
      { page: 1, status: 'converted', errorCode: null, route: 'handwriting' },
    ])

    const failing = await settle((await begin(await fileOf(2, '실패.pdf'), 'i2', true)).data.id)
    expect(failing).toMatchObject({ status: 'failed', errorCode: 'CONVERSION_FAILED' })
    expect(failing.handwritten).toBe(true)
  })

  it('글자 층 변환은 같은 서버에서 지금과 같다 (handwritten을 안 보내면)', async () => {
    await start({ convertHandwriting: true })
    const job = await settle((await begin(await fileOf(2), 't1')).data.id)
    expect(job).not.toHaveProperty('handwritten')
    const result = (await call('GET', `/conversions/${job.id}/result`)).data
    expect(result).not.toHaveProperty('unknownRegions')
    expect(result.markdown).not.toContain('[읽지 못함]')
  })
})

describe('판정 순서 (rules.md "길을 고르는 규칙")', () => {
  const missing = '00000000-0000-4000-8000-000000000000'

  it('1 → 2: 플래그가 꺼진 채 handwritten: true면 없는 파일이어도 400이고, 켜져 있으면 404다', async () => {
    await start({ convertHandwriting: true })
    const ok = await begin(missing, 'a', true)
    expect([ok.status, code(ok)]).toEqual([404, 'NOT_FOUND'])
    await call('PUT', '/developer/features/convert_handwriting', { enabled: false })
    const off = await begin(missing, 'b', true)
    expect([off.status, code(off)]).toEqual([400, 'VALIDATION_FAILED'])
    expect(off.data.error.details.fields).toEqual([{ field: 'handwritten', reason: 'invalid' }])
    expect((await begin(missing, 'c')).status).toBe(404)
  })

  it('handwritten이 불린이 아니면 400이다', async () => {
    await start({ convertHandwriting: true })
    const bad = await call('POST', '/conversions', {
      fileId: await fileOf(1),
      idempotencyKey: 'x',
      handwritten: 'yes',
    })
    expect([bad.status, code(bad)]).toEqual([400, 'VALIDATION_FAILED'])
  })

  it('2 → 3: 외부 모델 회사 식별자가 없으면 파일이 있을 때만 503이고 사용량에 externalProvider가 없다', async () => {
    await start({ convertHandwriting: true, conversionNoProvider: true })
    expect((await begin(missing, 'a', true)).status).toBe(404)
    const fileId = await fileOf(1)
    const unavailable = await begin(fileId, 'b', true)
    expect([unavailable.status, code(unavailable)]).toEqual([503, 'CONVERSION_UNAVAILABLE'])
    const usage = (await call('GET', '/conversion-usage')).data
    expect(usage).not.toHaveProperty('externalProvider')
    // 글자 층 변환은 그대로 받는다
    expect((await begin(fileId, 'c')).status).toBe(202)
  })

  it('같은 멱등 키는 fileId나 handwritten이 다르면 409, 같으면 앞 작업이다 (한도도 다시 따지지 않는다)', async () => {
    await start({ convertHandwriting: true, conversionPageLimit: 4 })
    const a = await fileOf(4, 'a.pdf')
    const b = await fileOf(1, 'b.pdf')
    const first = (await begin(a, 'k', true)).data
    expect((await begin(a, 'k', true)).data.id).toBe(first.id)
    const sameKeyOtherFile = await begin(b, 'k', true)
    expect([sameKeyOtherFile.status, code(sameKeyOtherFile)]).toEqual([409, 'CONVERSION_CONFLICT'])
    const sameKeyOtherRoute = await begin(a, 'k')
    expect([sameKeyOtherRoute.status, code(sameKeyOtherRoute)]).toEqual([
      409,
      'CONVERSION_CONFLICT',
    ])
  })

  it('다른 키로 같은 파일에 진행 중인 필기 변환이 있으면 길이 같을 때만 그 작업에 붙고, 한도도 따지지 않는다', async () => {
    await start({ convertHandwriting: true, conversionPageLimit: 4 }, 600)
    const fileId = await fileOf(4)
    const first = (await begin(fileId, 'k1', true)).data
    const again = await begin(fileId, 'k2', true)
    expect([again.status, again.data.id]).toEqual([202, first.id])
    const other = await begin(fileId, 'k3')
    expect([other.status, code(other)]).toEqual([409, 'CONVERSION_CONFLICT'])
  })
})

describe('쪽 수 한도와 사용량', () => {
  it('GET /conversion-usage는 시작값·한도·다음 달 시작·externalProvider를 준다', async () => {
    await start({ convertHandwriting: true, conversionPageLimit: 200, conversionUsedPages: 37 })
    const usage = (await call('GET', '/conversion-usage')).data
    expect(usage).toMatchObject({
      usedPages: 37,
      pendingPages: 0,
      limitPages: 200,
      externalProvider: 'google',
    })
    expect(usage.resetAt).toMatch(/^\d{4}-\d{2}-\d{2}T15:00:00Z$/)
    expect(new Date(usage.resetAt).getTime()).toBeGreaterThan(Date.now())
    // 한도를 안 주면 0(한도 없음)이다
    await server!.close()
    await start({ convertHandwriting: true })
    expect((await call('GET', '/conversion-usage')).data.limitPages).toBe(0)
  })

  it('플래그를 끄면 GET /conversion-usage는 404 NOT_FOUND다', async () => {
    await start({ convertHandwriting: true })
    await call('PUT', '/developer/features/convert_handwriting', { enabled: false })
    const off = await call('GET', '/conversion-usage')
    expect([off.status, code(off)]).toEqual([404, 'NOT_FOUND'])
  })

  it('진행 중인 작업은 쪽을 잡아 두고, 한도를 넘게 되면 409와 details를 주고 작업을 만들지 않는다', async () => {
    await start({ convertHandwriting: true, conversionPageLimit: 5 }, 600)
    const four = await fileOf(4, 'four.pdf')
    const two = await fileOf(2, 'two.pdf')
    expect((await begin(four, 'k1', true)).status).toBe(202)
    expect((await call('GET', '/conversion-usage')).data).toMatchObject({
      usedPages: 0,
      pendingPages: 4,
    })
    const over = await begin(two, 'k2', true)
    expect([over.status, code(over)]).toEqual([409, 'CONVERSION_PAGE_LIMIT_EXCEEDED'])
    expect(over.data.error.details).toEqual({
      usedPages: 0,
      pendingPages: 4,
      limitPages: 5,
      requestedPages: 2,
      resetAt: expect.any(String),
    })
    // 글자 층 변환은 한도와 무관하다
    expect((await begin(two, 'k3')).status).toBe(202)
    // 작업을 만들지 않았으므로 잡아 둔 쪽은 그대로다
    expect((await call('GET', '/conversion-usage')).data.pendingPages).toBe(4)
  })

  it('끝나면 옮긴 쪽만 쓴 쪽으로 세고, 취소하면 쪽을 돌려받는다', async () => {
    await start({ convertHandwriting: true, conversionPageLimit: 5, conversionUsedPages: 1 })
    const four = await fileOf(4, 'four.pdf')
    const done = await settle((await begin(four, 'k1', true)).data.id)
    expect(done.status).toBe('succeeded')
    // 4쪽 가운데 실패한 3쪽을 뺀 3쪽 + 시작값 1쪽
    expect((await call('GET', '/conversion-usage')).data).toMatchObject({
      usedPages: 4,
      pendingPages: 0,
    })
    // 4 + 2 > 5라 넘고, 한 쪽이면 들어간다
    const over = await begin(await fileOf(2, 'two.pdf'), 'k2', true)
    expect(code(over)).toBe('CONVERSION_PAGE_LIMIT_EXCEEDED')
    expect((await begin(await fileOf(1, 'one.pdf'), 'k3', true)).status).toBe(202)
  })

  it('취소한 작업은 잡아 둔 쪽을 돌려주고 쓴 쪽으로 세지 않는다', async () => {
    await start({ convertHandwriting: true, conversionPageLimit: 4 }, 600)
    const job = (await begin(await fileOf(4), 'k1', true)).data
    expect((await call('GET', '/conversion-usage')).data.pendingPages).toBe(4)
    expect((await call('DELETE', `/conversions/${job.id}`)).status).toBe(204)
    expect((await call('GET', '/conversion-usage')).data).toMatchObject({
      usedPages: 0,
      pendingPages: 0,
    })
    expect((await call('GET', `/conversions/${job.id}`)).data.status).toBe('cancelled')
  })

  it('한도가 0이면 막지 않는다 (이미 쓴 쪽이 많아도)', async () => {
    await start({ convertHandwriting: true, conversionUsedPages: 100_000 })
    expect((await begin(await fileOf(5), 'k1', true)).status).toBe(202)
    expect((await call('GET', '/conversion-usage')).data).toMatchObject({
      usedPages: 100_000,
      limitPages: 0,
    })
  })

  it('플래그를 끄고 나서도 켜져 있을 때 시작한 작업의 조회와 결과는 그대로 온다', async () => {
    await start({ convertHandwriting: true })
    const job = await settle((await begin(await fileOf(2), 'k1', true)).data.id)
    await call('PUT', '/developer/features/convert_handwriting', { enabled: false })
    const again = (await call('GET', `/conversions/${job.id}`)).data
    expect(again).toMatchObject({ handwritten: true, progress: { totalPages: 2 } })
    expect((await call('GET', `/conversions/${job.id}/result`)).data.pages[0].route).toBe(
      'handwriting',
    )
  })
})
