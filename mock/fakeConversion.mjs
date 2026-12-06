// @ts-check
// 가져오기 변환(PDF 텍스트, docs #63 제안)의 가짜 서버. `npm run mock -- --conversion`일 때만 쓴다.
// 계약은 docs `api/openapi.yaml`의 /source-files, /conversions, 규칙은 `api/rules.md`의 "PDF 텍스트 변환"이다.
//
// 이 옵션이 없으면 이 경로들은 404이고(지금의 가짜 서버와 같다) GET /features에 conversionEnabled도 없다.
// 옵션이 있으면 GET /features에 conversionEnabled: true가 오고 아래처럼 동작한다.
//   - 올리기: PNG·JPEG·PDF만 받는다(파일 첫 바이트로 가린다. 아니면 415 UNSUPPORTED_FILE_TYPE). 10MiB·20쪽을 넘으면 413 UPLOAD_LIMIT_EXCEEDED.
//     쪽 수는 PDF 안의 `/Type /Page` 개수다(없으면 1쪽).
//   - 쪽 객체가 압축 안에 있는 실제 PDF는 쪽 트리의 `/Count`로 쪽 수를 센다. 글은 읽지 못해 아래 예시 글을 쓴다.
//   - 실패: 파일 이름에 "실패"·"fail"이 있으면 작업이 CONVERSION_FAILED로, "시간초과"·"timeout"이 있으면 TIMEOUT으로 실패한다(결과 없음).
//   - 글: PNG·JPEG는 글자 층이 없어 늘 NO_TEXT다. PDF는 쪽마다 `(글) Tj`로 적힌 글을 읽는다. 하나도 없으면 파일 이름에 "스캔"·"scan"이 들어 있을 때만
//     NO_TEXT이고 그 밖에는 쪽마다 예시 글을 만들어 쓴다(실제 PDF를 올려 흐름을 볼 수 있게).
//   - 공백을 뺀 글자의 쪽당 평균이 80자 미만이면 작업이 failed + errorCode NO_TEXT이고 결과가 없다. 글이 없는 쪽은 pages에서 unreadable + NO_TEXT다.
//     글이 50,000자를 넘으면 넘치는 쪽부터 failed + TEXT_LIMIT이고 그 앞 쪽까지만 markdown에 넣는다.
//   - 작업은 runMs 동안 queued → running을 거쳐 끝난다(조회할 때 시각으로 정한다). 같은 idempotencyKey·같은 파일이면 같은 작업이다.
//   - 확정: 응답의 noteId가 직접 쓴 노트다. 본문을 고쳤으면 mappingStatus가 unverified다. 같은 idempotencyKey로 다시 보내면 같은 응답이다.

import { createHash, randomUUID } from 'node:crypto'
import { sha256Hex } from './fakeConnections.mjs'
import { HttpError, invalid, notFound } from './httpError.mjs'

const FILE_MAX_BYTES = 10 * 1024 * 1024
const PAGE_MAX = 20
const TEXT_MAX_CHARS = 50_000
/** 공백을 뺀 글자의 쪽당 평균이 이보다 적으면 글자를 읽을 수 없는 파일이다 */
const MIN_AVERAGE_CHARS = 80
const KEY_MAX = 80
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** @typedef {'image/png' | 'image/jpeg' | 'application/pdf'} MediaType */

/** @param {Buffer} data @returns {MediaType | null} */
function sniff(data) {
  if (data.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf'
  if (data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return 'image/png'
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg'
  return null
}

/**
 * PDF에서 쪽마다의 글을 읽는다: `/Type /Page`로 쪽을 나누고 쪽 안의 `(글) Tj`를 이어 붙인다 (가짜 서버용 단순한 읽기)
 * @param {Buffer} data @returns {string[]}
 */
function pdfPages(data) {
  const text = data.toString('utf8')
  const starts = [...text.matchAll(/\/Type\s*\/Page(?![s\w])/g)].map((m) => m.index ?? 0)
  if (starts.length === 0) {
    // 쪽 객체가 압축 안에 있는 실제 PDF: 쪽 트리의 /Count로 쪽 수만 센다 (글은 읽지 못해 쪽마다 빈 글이다)
    const counts = [
      ...text.matchAll(
        /\/Type\s*\/Pages[^>]*?\/Count\s+(\d+)|\/Count\s+(\d+)[^>]*?\/Type\s*\/Pages/g,
      ),
    ]
      .map((m) => Number(m[1] ?? m[2]))
      .filter((n) => n >= 1)
    return counts.length > 0 ? Array.from({ length: Math.max(...counts) }, () => '') : [text]
  }
  return starts.map((start, i) => text.slice(start, starts[i + 1] ?? text.length))
}

/** @param {string} pageSource */
const textOf = (pageSource) =>
  [...pageSource.matchAll(/\(([^)]*)\)\s*Tj/g)]
    .map((m) => m[1])
    .join('\n')
    .trim()

/** 이 쪽 번호의 예시 글 (공백을 뺀 글자가 80자를 넘는다) @param {string} name @param {number} page */
const sampleText = (name, page) =>
  `${name}의 ${page}쪽 예시 글입니다. 가짜 서버가 실제 PDF를 읽지 않고 만든 글이며, 변환 결과를 미리 보고 고친 뒤 노트로 확정하는 흐름을 확인하는 데 씁니다. 쪽마다 다른 문장이 이어집니다.`

/** @param {string} text */
const compact = (text) => text.replace(/\s/g, '').length

/** @param {Buffer} body @param {string} contentType @returns {{ filename: string, data: Buffer } | null} */
export function parseMultipartFile(body, contentType) {
  const boundary = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType)
  const mark = boundary?.[1] ?? boundary?.[2]
  if (!mark) return null
  const text = body.toString('latin1')
  for (const part of text.split(`--${mark}`)) {
    const split = part.indexOf('\r\n\r\n')
    if (split < 0) continue
    const head = part.slice(0, split)
    if (!/name="file"/i.test(head)) continue
    const filename = /filename="([^"]*)"/i.exec(head)?.[1] ?? ''
    // 이름은 UTF-8로 온다 (latin1로 읽은 바이트를 되돌린다)
    const decoded = Buffer.from(filename, 'latin1').toString('utf8')
    const end = part.endsWith('\r\n') ? part.length - 2 : part.length
    return { filename: decoded, data: Buffer.from(part.slice(split + 4, end), 'latin1') }
  }
  return null
}

/**
 * @param {{
 *   now: () => string,
 *   runMs: number,
 *   createNote: (input: unknown) => { id: string, version: number },
 * }} deps
 */
export function createConversions(deps) {
  /** @type {Map<string, { id: string, name: string, mediaType: MediaType, sha256: string, byteSize: number, pageCount: number, data: Buffer }>} */
  const files = new Map()
  /**
   * @typedef {{ markdown: string, pages: { page: number, status: 'converted' | 'failed' | 'unreadable', errorCode: string | null }[] } | { errorCode: string }} Outcome
   * @type {Map<string, { id: string, fileId: string, key: string, startedAt: number, cancelled: boolean, outcome: Outcome }>}
   */
  const jobs = new Map()
  /** 확정 응답: 멱등 키 → { 요청, 응답, 변환 id } @type {Map<string, { request: string, response: unknown, jobId: string }>} */
  const confirmed = new Map()

  /** @param {string} id */
  const fileOr404 = (id) => {
    const file = UUID_RE.test(id) ? files.get(id) : undefined
    if (!file) throw notFound()
    return file
  }
  /** @param {string} id */
  const jobOr404 = (id) => {
    const job = UUID_RE.test(id) ? jobs.get(id) : undefined
    if (!job) throw notFound()
    return job
  }

  /** @param {{ id: string, name: string, mediaType: MediaType, data: Buffer, pageCount: number }} file @returns {Outcome} */
  function convert(file) {
    if (file.mediaType !== 'application/pdf') return { errorCode: 'NO_TEXT' }
    // 이름에 "실패"·"시간초과"가 든 파일은 변환이 그 이유로 실패한다 (화면의 실패 안내를 볼 수 있게)
    if (/실패|fail/i.test(file.name)) return { errorCode: 'CONVERSION_FAILED' }
    if (/시간초과|timeout/i.test(file.name)) return { errorCode: 'TIMEOUT' }
    let texts = pdfPages(file.data).map(textOf)
    if (texts.every((t) => t === '') && !/스캔|scan/i.test(file.name)) {
      const stem = file.name.replace(/\.[^.]*$/, '') || '파일'
      texts = Array.from({ length: file.pageCount }, (_, i) => sampleText(stem, i + 1))
    }
    const total = texts.reduce((n, t) => n + compact(t), 0)
    if (total / texts.length < MIN_AVERAGE_CHARS) return { errorCode: 'NO_TEXT' }
    /** @type {{ page: number, status: 'converted' | 'failed' | 'unreadable', errorCode: string | null }[]} */
    const pages = []
    /** @type {string[]} */
    const kept = []
    let length = 0
    let full = false
    texts.forEach((text, i) => {
      const page = i + 1
      if (full) return void pages.push({ page, status: 'failed', errorCode: 'TEXT_LIMIT' })
      if (text === '') return void pages.push({ page, status: 'unreadable', errorCode: 'NO_TEXT' })
      const next = length + [...text].length + (kept.length ? 2 : 0)
      if (next > TEXT_MAX_CHARS) {
        full = true
        return void pages.push({ page, status: 'failed', errorCode: 'TEXT_LIMIT' })
      }
      length = next
      kept.push(text)
      pages.push({ page, status: 'converted', errorCode: null })
    })
    return { markdown: kept.join('\n\n').normalize('NFC'), pages }
  }

  /** @param {NonNullable<ReturnType<typeof jobs.get>>} job */
  function jobView(job) {
    const elapsed = Date.now() - job.startedAt
    const done = elapsed >= deps.runMs
    /** @type {'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled'} */
    let status
    if (job.cancelled) status = 'cancelled'
    else if (!done) status = elapsed < deps.runMs / 3 ? 'queued' : 'running'
    else status = 'errorCode' in job.outcome ? 'failed' : 'succeeded'
    return {
      id: job.id,
      fileId: job.fileId,
      status,
      conversionRevision: 1,
      resultRevision: status === 'succeeded' ? 1 : null,
      errorCode:
        status === 'failed' ? /** @type {{ errorCode: string }} */ (job.outcome).errorCode : null,
    }
  }

  return {
    /** @param {{ filename: string, data: Buffer } | null} upload */
    upload(upload) {
      if (!upload) throw invalid('file', 'required', '파일이 필요합니다.')
      if (upload.data.length > FILE_MAX_BYTES)
        throw new HttpError(413, 'UPLOAD_LIMIT_EXCEEDED', '파일이 10MiB를 넘습니다.')
      const mediaType = sniff(upload.data)
      if (!mediaType)
        throw new HttpError(415, 'UNSUPPORTED_FILE_TYPE', 'PNG, JPEG, PDF만 올릴 수 있습니다.')
      const pageCount = mediaType === 'application/pdf' ? pdfPages(upload.data).length : 1
      if (pageCount > PAGE_MAX)
        throw new HttpError(413, 'UPLOAD_LIMIT_EXCEEDED', '20쪽을 넘는 파일은 올릴 수 없습니다.')
      const file = {
        id: randomUUID(),
        name: upload.filename,
        mediaType,
        sha256: createHash('sha256').update(upload.data).digest('hex'),
        byteSize: upload.data.length,
        pageCount,
        data: upload.data,
      }
      files.set(file.id, file)
      return {
        fileId: file.id,
        mediaType,
        contentSha256: file.sha256,
        byteSize: file.byteSize,
        pageCount,
      }
    },

    /** @param {string} fileId */
    download(fileId) {
      const file = fileOr404(fileId)
      return { contentType: file.mediaType, data: file.data, name: file.name }
    },

    /** @param {string} fileId */
    removeFile(fileId) {
      fileOr404(fileId)
      files.delete(fileId)
    },

    /** @param {unknown} body */
    start(body) {
      const input = asObject(body)
      if (typeof input.fileId !== 'string' || !UUID_RE.test(input.fileId))
        throw invalid('fileId', 'invalid', 'fileId가 올바르지 않습니다.')
      if (
        typeof input.idempotencyKey !== 'string' ||
        input.idempotencyKey.length < 1 ||
        input.idempotencyKey.length > KEY_MAX
      )
        throw invalid('idempotencyKey', 'invalid', 'idempotencyKey는 1~80자입니다.')
      const file = fileOr404(input.fileId)
      const same = [...jobs.values()].find((j) => j.key === input.idempotencyKey)
      if (same) {
        if (same.fileId !== file.id)
          throw new HttpError(
            409,
            'CONVERSION_CONFLICT',
            '같은 키로 다른 파일을 변환할 수 없습니다.',
          )
        return jobView(same)
      }
      const job = {
        id: randomUUID(),
        fileId: file.id,
        key: input.idempotencyKey,
        startedAt: Date.now(),
        cancelled: false,
        outcome: convert(file),
      }
      jobs.set(job.id, job)
      return jobView(job)
    },

    /** @param {string} id */
    get(id) {
      return jobView(jobOr404(id))
    },

    /** @param {string} id */
    cancel(id) {
      const job = jobOr404(id)
      const status = jobView(job).status
      if (status === 'succeeded' || status === 'failed')
        throw new HttpError(409, 'CONVERSION_CONFLICT', '이미 끝난 변환은 취소할 수 없습니다.')
      job.cancelled = true
    },

    /** @param {string} id */
    result(id) {
      const job = jobOr404(id)
      if (jobView(job).status !== 'succeeded' || 'errorCode' in job.outcome)
        throw new HttpError(409, 'CONVERSION_CONFLICT', '변환 결과가 아직 없습니다.')
      return {
        conversionId: job.id,
        resultRevision: 1,
        markdown: job.outcome.markdown,
        markdownSha256: sha256Hex(job.outcome.markdown),
        pages: job.outcome.pages,
      }
    },

    /** @param {string} id @param {unknown} body */
    confirm(id, body) {
      const job = jobOr404(id)
      const input = asObject(body)
      if (
        !Number.isInteger(input.expectedResultRevision) ||
        /** @type {number} */ (input.expectedResultRevision) < 1
      )
        throw invalid('expectedResultRevision', 'invalid', 'expectedResultRevision이 필요합니다.')
      if (
        typeof input.idempotencyKey !== 'string' ||
        input.idempotencyKey.length < 1 ||
        input.idempotencyKey.length > KEY_MAX
      )
        throw invalid('idempotencyKey', 'invalid', 'idempotencyKey는 1~80자입니다.')
      if (typeof input.title !== 'string') throw invalid('title', 'invalid', '제목이 필요합니다.')
      if (typeof input.markdown !== 'string')
        throw invalid('markdown', 'invalid', '본문이 필요합니다.')
      const markdown = input.markdown.normalize('NFC')
      if ([...markdown].length > TEXT_MAX_CHARS)
        throw invalid('markdown', 'too_long', '본문이 너무 깁니다.')
      if (
        typeof input.expectedMarkdownSha256 !== 'string' ||
        input.expectedMarkdownSha256 !== sha256Hex(markdown)
      )
        throw invalid('expectedMarkdownSha256', 'invalid', '본문의 해시가 맞지 않습니다.')
      if (input.topicId !== null && typeof input.topicId !== 'string')
        throw invalid('topicId', 'invalid', 'topicId가 올바르지 않습니다.')

      const request = JSON.stringify([id, input])
      const replay = confirmed.get(input.idempotencyKey)
      if (replay) {
        if (replay.request !== request)
          throw new HttpError(409, 'CONVERSION_CONFLICT', '같은 키로 다른 요청을 보냈습니다.')
        return replay.response
      }
      // 이미 확정된 변환은 다른 키로 다시 확정할 수 없다 (실제 서버도 409)
      for (const prior of confirmed.values())
        if (prior.jobId === id)
          throw new HttpError(409, 'CONVERSION_CONFLICT', '이미 확정된 변환입니다.')
      if (jobView(job).status !== 'succeeded' || 'errorCode' in job.outcome)
        throw new HttpError(409, 'CONVERSION_CONFLICT', '변환 결과가 아직 없습니다.')
      if (input.expectedResultRevision !== 1)
        throw new HttpError(409, 'CONVERSION_CONFLICT', '변환 결과가 바뀌었습니다.')

      const note = deps.createNote({ title: input.title, body: markdown, topicId: input.topicId })
      const response = {
        noteId: note.id,
        sourceFileId: job.fileId,
        conversionJobId: job.id,
        resultRevision: 1,
        noteVersion: note.version,
        mappingStatus: markdown === job.outcome.markdown ? 'verified' : 'unverified',
      }
      confirmed.set(input.idempotencyKey, { request, response, jobId: id })
      return response
    },

    /** 탈퇴: 올린 파일과 변환 기록을 모두 지운다 */
    reset() {
      files.clear()
      jobs.clear()
      confirmed.clear()
    },
  }
}

/** @param {unknown} body */
function asObject(body) {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new HttpError(400, 'VALIDATION_FAILED', '요청 본문이 JSON 객체가 아닙니다.')
  }
  return /** @type {Record<string, unknown>} */ (body)
}
