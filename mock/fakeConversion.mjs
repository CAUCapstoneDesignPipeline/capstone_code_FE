// @ts-check
// 가져오기 변환(PDF 텍스트, docs #63 제안)과 필기 변환(docs #73 제안)의 가짜 서버. `npm run mock -- --conversion`(필기 변환은 `--convert-handwriting`)일 때만 쓴다.
// 계약은 docs `api/openapi.yaml`의 /source-files, /conversions, /conversion-usage, 규칙은 `api/rules.md`의 "PDF 텍스트 변환"과 "필기 변환"이다.
//
// 이 옵션이 없으면 이 경로들은 404이고(지금의 가짜 서버와 같다) GET /features에 conversionEnabled도 없다.
// 옵션이 있으면 GET /features에 conversionEnabled: true가 오고 아래처럼 동작한다.
//   - 올리기: PNG·JPEG·PDF만 받는다(파일 첫 바이트로 가린다. 아니면 415 UNSUPPORTED_FILE_TYPE). 30MiB(31,457,280바이트)·60쪽을 넘으면 413 UPLOAD_LIMIT_EXCEEDED.
//     쪽 수는 PDF 안의 `/Type /Page` 개수다(없으면 1쪽).
//   - 쪽 객체가 압축 안에 있는 실제 PDF는 쪽 트리의 `/Count`로 쪽 수를 센다. 글은 읽지 못해 아래 예시 글을 쓴다.
//   - 실패: 파일 이름에 "실패"·"fail"이 있으면 작업이 CONVERSION_FAILED로, "시간초과"·"timeout"이 있으면 TIMEOUT으로 실패한다(결과 없음).
//   - 글: PNG·JPEG는 글자 층이 없어 늘 NO_TEXT다. PDF는 쪽마다 `(글) Tj`로 적힌 글을 읽는다. 하나도 없으면 파일 이름에 "스캔"·"scan"이 들어 있을 때만
//     NO_TEXT이고 그 밖에는 쪽마다 예시 글을 만들어 쓴다(실제 PDF를 올려 흐름을 볼 수 있게).
//   - 공백을 뺀 글자의 쪽당 평균이 80자 미만이면 작업이 failed + errorCode NO_TEXT이고 결과가 없다. 글이 없는 쪽은 pages에서 unreadable + NO_TEXT다.
//     글이 50,000자를 넘으면 넘치는 쪽부터 failed + TEXT_LIMIT이고 그 앞 쪽까지만 markdown에 넣는다.
//   - 작업은 runMs 동안 queued → running을 거쳐 끝난다(조회할 때 시각으로 정한다). 같은 idempotencyKey·같은 파일이면 같은 작업이다.
//   - 필기 변환(--convert-handwriting, 기능 플래그 convert_handwriting): `handwritten: true`로 시작한 작업은 모든 쪽을 필기의 길로 옮긴다.
//     작업에 handwritten·progress(totalPages, finishedPages: 시간에 따라 쪽마다 오른다. 길이는 runMs × (1 + 쪽 수 / 2))가 온다.
//     결과는 모든 쪽이 route handwriting이고, 1·4·7쪽처럼 (쪽 번호 - 1)이 3의 배수인 쪽 글에 `[읽지 못함]` 표시가 들어 있으며(unknownRegions는 그 쪽마다 하나),
//     쪽이 셋 이상이면 3쪽(둘이면 2쪽)이 failed + UNAVAILABLE이다(한 쪽짜리 파일은 모두 성공한다). 글은 지어낸 짧은 예시다. 이름에 "실패"·"시간초과"가 있으면 작업이 실패한다.
//     판정 순서는 rules.md "길을 고르는 규칙"과 같다: 400(본문 형식, 플래그가 꺼진 채 handwritten: true) → 404(파일) → 503(externalProvider 없음, 곧 서버가 필기의 길을 못 받음)
//     → 같은 멱등 키(fileId·handwritten이 다르면 409 CONVERSION_CONFLICT) → 같은 파일의 진행 중 작업(handwritten이 다르면 409, 같으면 그 작업. 필기 변환이 끼었을 때만)
//     → 쪽 수 한도(409 CONVERSION_PAGE_LIMIT_EXCEEDED, 한도 0이면 없음) → 202. 기존 작업을 돌려줄 때는 한도를 따지지 않는다.
//     GET /conversion-usage는 이번 달 쓴 쪽(옵션의 시작값 + 끝난 필기 작업에서 옮긴 쪽)·진행 중 작업이 잡아 둔 쪽·한도·resetAt·externalProvider를 준다. 플래그가 꺼져 있으면 404다.
//   - 확정: 응답의 noteId가 직접 쓴 노트다. 필기 변환 작업은 본문을 고치지 않아도 mappingStatus가 unverified다. 본문을 고쳤으면 mappingStatus가 unverified다. 같은 idempotencyKey로 다시 보내면 같은 응답이다.

import { createHash, randomUUID } from 'node:crypto'
import { sha256Hex } from './fakeConnections.mjs'
import { HttpError, invalid, notFound } from './httpError.mjs'

/** 올리는 파일의 한도 (docs #73에서 10MiB·20쪽에서 올렸다) */
const FILE_MAX_BYTES = 30 * 1024 * 1024
const PAGE_MAX = 60
const TEXT_MAX_CHARS = 50_000
/** 공백을 뺀 글자의 쪽당 평균이 이보다 적으면 글자를 읽을 수 없는 파일이다 */
const MIN_AVERAGE_CHARS = 80
const KEY_MAX = 80
const READ_FAIL_MARK = '[읽지 못함]'
/** 읽지 못한 곳의 이유와 자리 설명 (모델이 쓴 짧은 글이라 값 목록이 없다) */
const UNKNOWN_REASONS = ['흘려 씀', '겹쳐 씀', '흐림', '가려짐', '잘림']
const UNKNOWN_HINTS = ['오른쪽 여백 필기의 첫 줄', '둘째 식의 분모', '', '아래쪽 표의 마지막 칸']
/** Asia/Seoul은 UTC+9이고 서머타임이 없다 */
const SEOUL_OFFSET_MS = 9 * 60 * 60 * 1000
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
 * handwriting는 --convert-handwriting일 때만 있다: flag(기능 플래그 convert_handwriting), pageLimit(계정의 한 달 한도, 0이면 없음),
 * usedPages(이번 달에 이미 쓴 쪽의 시작값), provider(externalProvider, null이면 서버가 필기의 길을 받지 않는다)
 * @param {{
 *   now: () => string,
 *   runMs: number,
 *   createNote: (input: unknown) => { id: string, version: number },
 *   handwriting?: { flag: { on: () => boolean }, pageLimit: number, usedPages: number, provider: string | null } | null,
 * }} deps
 */
export function createConversions(deps) {
  const handwriting = deps.handwriting ?? null
  /** @type {Map<string, { id: string, name: string, mediaType: MediaType, sha256: string, byteSize: number, pageCount: number, data: Buffer }>} */
  const files = new Map()
  /**
   * @typedef {{ page: number, status: 'converted' | 'failed' | 'unreadable', errorCode: string | null, route?: 'handwriting' }} PageRow
   * @typedef {{ page: number, reason: string, hint?: string }} UnknownRegion
   * @typedef {{ markdown: string, pages: PageRow[], unknownRegions?: UnknownRegion[] } | { errorCode: string }} Outcome
   * @type {Map<string, { id: string, fileId: string, key: string, startedAt: number, cancelled: boolean, cancelledAt: number, handwritten: boolean, pageCount: number, outcome: Outcome }>}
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

  /**
   * 필기의 길로 옮긴 결과 (모든 쪽이 handwriting). 글은 지어낸 짧은 예시다
   * @param {{ name: string, pageCount: number }} file @returns {Outcome}
   */
  function convertHandwritten(file) {
    if (/실패|fail/i.test(file.name)) return { errorCode: 'CONVERSION_FAILED' }
    if (/시간초과|timeout/i.test(file.name)) return { errorCode: 'TIMEOUT' }
    const stem = file.name.replace(/\.[^.]*$/, '') || '파일'
    const failedPage = file.pageCount >= 3 ? 3 : file.pageCount === 2 ? 2 : 0
    /** @type {PageRow[]} */
    const pages = []
    /** @type {UnknownRegion[]} */
    const unknownRegions = []
    /** @type {string[]} */
    const kept = []
    for (let page = 1; page <= file.pageCount; page++) {
      if (page === failedPage) {
        pages.push({ page, status: 'failed', errorCode: 'UNAVAILABLE', route: 'handwriting' })
        continue
      }
      const lines = [
        `${stem} ${page}쪽 필기 예시입니다. 가짜 서버가 지어낸 글이며 실제 필기를 읽지 않았습니다.`,
      ]
      if ((page - 1) % 3 === 0) {
        const at = Math.floor((page - 1) / 3)
        lines.push(
          `오른쪽 여백의 메모는 ${READ_FAIL_MARK}.`,
          `$f(x) = \\text{${READ_FAIL_MARK}} + 3x$`,
        )
        const hint = UNKNOWN_HINTS[at % UNKNOWN_HINTS.length]
        unknownRegions.push({
          page,
          reason: UNKNOWN_REASONS[at % UNKNOWN_REASONS.length],
          ...(hint && { hint }),
        })
      }
      kept.push(lines.join('\n\n'))
      pages.push({ page, status: 'converted', errorCode: null, route: 'handwriting' })
    }
    return { markdown: kept.join('\n\n').normalize('NFC'), pages, unknownRegions }
  }

  /** 필기 변환 작업이 도는 시간. 쪽이 많을수록 길다 @param {{ handwritten: boolean, pageCount: number }} job */
  const durationOf = (job) =>
    job.handwritten ? Math.round(deps.runMs * (1 + job.pageCount / 2)) : deps.runMs

  /** @param {NonNullable<ReturnType<typeof jobs.get>>} job */
  function jobView(job) {
    const elapsed = Date.now() - job.startedAt
    const duration = durationOf(job)
    const done = elapsed >= duration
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
      ...(job.handwritten && { handwritten: true, progress: progressOf(job, elapsed, duration) }),
    }
  }

  /**
   * 쪽마다 조금씩 오른다: 줄 서 있는 동안(runMs의 3분의 1)은 0이고, 그 뒤 끝날 때까지 쪽 수만큼 고르게 오른다. 취소하면 그 시점에서 멈춘다
   * @param {{ cancelled: boolean, cancelledAt: number, startedAt: number, pageCount: number }} job @param {number} elapsed @param {number} duration
   */
  function progressOf(job, elapsed, duration) {
    const total = job.pageCount
    const queueMs = deps.runMs / 3
    const at = job.cancelled ? Math.min(elapsed, job.cancelledAt - job.startedAt) : elapsed
    const ratio = Math.max(0, Math.min(1, (at - queueMs) / Math.max(1, duration - queueMs)))
    return { totalPages: total, finishedPages: Math.floor(total * ratio) }
  }

  /** 다음 달이 시작하는 시각: Asia/Seoul 기준 1일 00:00을 UTC로 적은 값 */
  function nextResetAt() {
    const seoul = new Date(Date.now() + SEOUL_OFFSET_MS)
    const start = Date.UTC(seoul.getUTCFullYear(), seoul.getUTCMonth() + 1, 1) - SEOUL_OFFSET_MS
    return new Date(start).toISOString().replace(/\.\d{3}Z$/, 'Z')
  }

  /** 이번 달 필기 변환 쪽 수. 끝난 작업에서는 옮긴 쪽만 세고, 진행 중인 작업은 쪽 전부를 잡아 둔다. 취소한 작업은 세지 않는다 */
  function usageView() {
    let usedPages = handwriting?.usedPages ?? 0
    let pendingPages = 0
    for (const job of jobs.values()) {
      if (!job.handwritten) continue
      const status = jobView(job).status
      if (status === 'queued' || status === 'running') pendingPages += job.pageCount
      else if (status === 'succeeded' && 'pages' in job.outcome)
        usedPages += job.outcome.pages.filter((p) => p.status === 'converted').length
    }
    return {
      usedPages,
      pendingPages,
      limitPages: handwriting?.pageLimit ?? 0,
      resetAt: nextResetAt(),
      ...(handwriting?.provider && { externalProvider: handwriting.provider }),
    }
  }

  return {
    /** @param {{ filename: string, data: Buffer } | null} upload */
    upload(upload) {
      if (!upload) throw invalid('file', 'required', '파일이 필요합니다.')
      if (upload.data.length > FILE_MAX_BYTES)
        throw new HttpError(413, 'UPLOAD_LIMIT_EXCEEDED', '파일이 30MiB를 넘습니다.')
      const mediaType = sniff(upload.data)
      if (!mediaType)
        throw new HttpError(415, 'UNSUPPORTED_FILE_TYPE', 'PNG, JPEG, PDF만 올릴 수 있습니다.')
      const pageCount = mediaType === 'application/pdf' ? pdfPages(upload.data).length : 1
      if (pageCount > PAGE_MAX)
        throw new HttpError(413, 'UPLOAD_LIMIT_EXCEEDED', '60쪽을 넘는 파일은 올릴 수 없습니다.')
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
      if (input.handwritten !== undefined && typeof input.handwritten !== 'boolean')
        throw invalid('handwritten', 'invalid', 'handwritten은 true 또는 false입니다.')
      const handwritten = input.handwritten === true
      // 플래그가 이 계정에 꺼져 있으면 글자 층 변환으로 바꿔 받아 주지 않는다
      if (handwritten && !handwriting?.flag.on())
        throw invalid('handwritten', 'invalid', '필기 변환을 쓸 수 없습니다.')
      const file = fileOr404(input.fileId)
      // 서버에 필기의 길이 갖춰지지 않음 (외부 모델 회사의 식별자가 없다)
      if (handwritten && !handwriting?.provider)
        throw new HttpError(503, 'CONVERSION_UNAVAILABLE', '필기 변환을 받을 수 없는 서버입니다.')
      const same = [...jobs.values()].find((j) => j.key === input.idempotencyKey)
      if (same) {
        if (same.fileId !== file.id)
          throw new HttpError(
            409,
            'CONVERSION_CONFLICT',
            '같은 키로 다른 파일을 변환할 수 없습니다.',
          )
        if (same.handwritten !== handwritten)
          throw new HttpError(
            409,
            'CONVERSION_CONFLICT',
            '같은 키로 다른 길의 변환을 시작할 수 없습니다.',
          )
        return jobView(same)
      }
      // 같은 파일에 진행 중인 필기 변환이 있으면 길이 같을 때만 그 작업에 붙는다 (글자 층끼리는 지금처럼 새 작업이다)
      const running = [...jobs.values()].find(
        (j) =>
          j.fileId === file.id &&
          (j.handwritten || handwritten) &&
          ['queued', 'running'].includes(jobView(j).status),
      )
      if (running) {
        if (running.handwritten !== handwritten)
          throw new HttpError(
            409,
            'CONVERSION_CONFLICT',
            '이 파일에 다른 길의 변환이 진행 중입니다.',
          )
        return jobView(running)
      }
      if (handwritten && handwriting && handwriting.pageLimit > 0) {
        const usage = usageView()
        if (usage.usedPages + usage.pendingPages + file.pageCount > handwriting.pageLimit)
          throw new HttpError(
            409,
            'CONVERSION_PAGE_LIMIT_EXCEEDED',
            '이번 달 필기 변환 쪽 수 한도를 넘게 됩니다.',
            {
              usedPages: usage.usedPages,
              pendingPages: usage.pendingPages,
              limitPages: usage.limitPages,
              requestedPages: file.pageCount,
              resetAt: usage.resetAt,
            },
          )
      }
      const job = {
        id: randomUUID(),
        fileId: file.id,
        key: input.idempotencyKey,
        startedAt: Date.now(),
        cancelled: false,
        cancelledAt: 0,
        handwritten,
        pageCount: file.pageCount,
        outcome: handwritten ? convertHandwritten(file) : convert(file),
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
      job.cancelledAt = Date.now()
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
        ...(job.outcome.unknownRegions && { unknownRegions: job.outcome.unknownRegions }),
      }
    },

    /** 이번 달 필기 변환 쪽 수 (GET /conversion-usage). 플래그가 꺼져 있으면 404다 */
    usage() {
      if (!handwriting?.flag.on()) throw notFound()
      return usageView()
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
        mappingStatus:
          !job.handwritten && markdown === job.outcome.markdown ? 'verified' : 'unverified',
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
