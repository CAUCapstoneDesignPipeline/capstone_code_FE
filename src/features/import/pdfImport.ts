// PDF 가져오기 (docs #63 제안: PDF 텍스트 변환). 기존 가져오기 계약(올리기 → 변환 → 결과 확인 → 확정)을 그대로 쓴다.
// 화면에 쓰는 문구, 오류 분기(error.code), 쪽 상태 묶기, 확정 요청을 이곳에 모은다.
import {
  isApiError,
  pageLimitDetails,
  validationFields,
  type ConversionConfirmation,
  type ConversionConfirmed,
  type ConversionJob,
  type ConversionPage,
  type ConversionProgress,
  type ConversionResult,
  type ConversionUsage,
} from '../../api'
import { conversionPollGaveUp } from '../../data/queries'
import { checkName, NOTE_TITLE_MAX, normalizeName, UNTITLED } from '../../lib/names'
import { Sha256 } from '../folderLink/sha256'
import { numberedTitle } from './markdownImport'

/** 올릴 수 있는 크기 (30MiB = 31,457,280바이트)와 쪽 수 (docs #73에서 10MiB·20쪽에서 올렸다). 서버가 같은 한도로 413 UPLOAD_LIMIT_EXCEEDED를 낸다 */
export const PDF_MAX_BYTES = 30 * 1024 * 1024
export const PDF_MAX_PAGES = 60
/** 확정할 수 있는 본문 길이 (코드 포인트) */
export const PDF_TEXT_MAX = 50_000

export const PDF_ACCEPT = '.pdf,application/pdf'
export const PDF_UNSUPPORTED_LINE = '손글씨나 스캔한 PDF는 글자를 읽지 못해 지원하지 않습니다.'
/** 필기 변환을 쓸 수 있는 계정(손으로 쓴 내용이 있나요? 질문이 보이는 계정)의 고정 문구. 손글씨는 질문으로 옮기고 스캔한 인쇄물만 남는다 */
export const PDF_UNSUPPORTED_LINE_HANDWRITING =
  '인쇄물을 스캔한 PDF는 글자를 읽지 못해 지원하지 않습니다.'
export const PDF_LIMIT_LINE = `한 번에 파일 하나, 30MB와 ${PDF_MAX_PAGES}쪽까지`
export const PDF_SEND_NOTICE = '분석할 때 노트의 문장이 외부 AI 모델 제공 회사로 전송됩니다.'

/** 파일을 고를 때 걸러 낸다. 통과하면 null, 아니면 화면에 보일 이유 (서버도 같은 검사를 한다) */
export function pdfFileProblem(file: { name: string; type: string; size: number }): string | null {
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
  if (!isPdf) return 'PDF 파일만 올릴 수 있습니다.'
  if (file.size === 0) return '빈 파일입니다.'
  if (file.size > PDF_MAX_BYTES) return '파일이 30MB를 넘어 올릴 수 없습니다.'
  return null
}

/** 파일 이름에서 확장자를 뗀 것을 노트 제목의 처음 값으로 한다 */
export function pdfTitle(fileName: string): string {
  const title = normalizeName(fileName.replace(/\.pdf$/i, '').replaceAll('/', '-'))
  if (!title) return UNTITLED
  const chars = [...title]
  return chars.length <= NOTE_TITLE_MAX ? title : chars.slice(0, NOTE_TITLE_MAX).join('').trim()
}

/** 서버가 거절한 이유를 화면 문구로 (올리기·변환 시작). error.code로 가른다. handwritten은 필기 변환으로 시작한 요청인지다 */
export function pdfUploadErrorMessage(e: unknown, handwritten = false): string {
  // details가 계약 모양인 거절은 올리기 화면이 pageLimitHit로 먼저 받아 따로 알린다. 여기 오는 것은 details를 읽을 수 없는 경우다
  if (isApiError(e, 'CONVERSION_PAGE_LIMIT_EXCEEDED'))
    return '이번 달 남은 쪽을 넘는 파일입니다. 다음 달에 다시 시도해 주세요.'
  if (isHandwritingGone(e)) return '필기 변환을 더는 쓸 수 없습니다.'
  // 413은 값을 박아 말하지 않는다: 옛 서버(10MiB·20쪽)와 만나는 동안에는 서버의 한도가 이 앱의 상수와 다르다
  if (isApiError(e, 'UPLOAD_LIMIT_EXCEEDED'))
    return '파일이 한도를 넘었습니다. 파일을 나눠서 올려 주세요.'
  if (isApiError(e, 'UNSUPPORTED_FILE_TYPE'))
    return '읽을 수 없는 파일입니다. PDF가 아니거나 파일이 손상되었을 수 있습니다.'
  if (isApiError(e, 'CONVERSION_UNAVAILABLE'))
    return handwritten
      ? '지금은 필기 변환을 쓸 수 없습니다. 나중에 다시 시도하거나 "없음"으로 올려 주세요.'
      : '지금은 PDF를 가져올 수 없습니다. 잠시 뒤 다시 시도해 주세요.'
  if (isApiError(e, 'NETWORK_ERROR')) return '서버에 닿지 못했습니다. 연결을 확인해 주세요.'
  return `올리지 못했습니다. ${e instanceof Error ? e.message : ''}`.trim()
}

/** 변환이 실패했을 때의 안내. 제목과 설명을 따로 둔다 */
export interface PdfFailure {
  title: string
  description: string
}

/**
 * 작업이 failed·cancelled로 끝났을 때의 안내 (errorCode로 가른다).
 * handwritingOffered는 이 창이 필기 여부를 물었는지다: 글자 층만 읽은 작업의 NO_TEXT를 "손글씨는 지원하지 않는다"고 안내하면 사실과 어긋난다
 */
export function pdfFailure(
  job: Pick<ConversionJob, 'status' | 'errorCode' | 'handwritten'>,
  handwritingOffered = false,
): PdfFailure {
  const code = job.status === 'cancelled' ? 'CANCELLED' : job.errorCode
  switch (code) {
    case 'NO_TEXT':
      if (job.handwritten === true)
        return {
          title: '글자를 읽을 수 없는 파일입니다',
          description: '모든 쪽에서 글을 찾지 못했습니다. 파일을 확인해 다시 올려 주세요.',
        }
      return {
        title: '글자를 읽을 수 없는 파일입니다',
        description: handwritingOffered
          ? '글자 층이 없는 PDF입니다. 손으로 쓴 내용이 있으면 "있음"을 골라 다시 올려 주세요.'
          : `${PDF_UNSUPPORTED_LINE} 글자를 선택할 수 있는 PDF를 올려 주세요.`,
      }
    case 'TEXT_LIMIT':
      return {
        title: '글이 너무 깁니다',
        description: `글자 수가 한도(${PDF_TEXT_MAX.toLocaleString('ko-KR')}자)를 넘었습니다. PDF를 나눠서 올려 주세요.`,
      }
    case 'TIMEOUT':
      return {
        title: '시간이 너무 오래 걸렸습니다',
        description: '변환이 끝나지 않아 멈췄습니다. 쪽 수를 줄여 다시 올려 주세요.',
      }
    case 'UNAVAILABLE':
      return {
        title: '지금은 변환할 수 없습니다',
        description: '변환 서버가 바쁩니다. 잠시 뒤 다시 시도해 주세요.',
      }
    case 'CANCELLED':
      return { title: '변환이 취소되었습니다', description: '다른 파일로 다시 시도할 수 있습니다.' }
    default:
      return {
        title: 'PDF에서 글을 뽑지 못했습니다',
        description: '파일에 문제가 있거나 서버에 일이 생겼습니다. 다시 시도해 주세요.',
      }
  }
}

/** 변환 상태 조회 자체가 실패했을 때 */
export function pdfPollErrorMessage(e: unknown): string {
  if (isApiError(e, 'NOT_FOUND'))
    return '변환 작업을 찾을 수 없습니다. 보관 기간이 지났을 수 있으니 다시 올려 주세요.'
  if (isApiError(e, 'NETWORK_ERROR')) return '서버에 닿지 못했습니다. 연결을 확인해 주세요.'
  return `변환 상태를 확인하지 못했습니다. ${e instanceof Error ? e.message : ''}`.trim()
}

/** 끝난 변환의 결과를 받지 못했을 때 */
export function pdfResultErrorMessage(e: unknown): string {
  if (isApiError(e, 'CONVERSION_CONFLICT') || isApiError(e, 'NOT_FOUND'))
    return '변환 결과를 찾을 수 없습니다. 보관 기간이 지났을 수 있으니 다시 올려 주세요.'
  if (isApiError(e, 'NETWORK_ERROR')) return '서버에 닿지 못했습니다. 연결을 확인해 주세요.'
  return `뽑은 글을 불러오지 못했습니다. ${e instanceof Error ? e.message : ''}`.trim()
}

/** 쪽을 같은 상태끼리 이어서 묶은 한 줄: "1–4쪽 글을 뽑았습니다" */
export interface PageRun {
  from: number
  to: number
  status: ConversionPage['status']
  errorCode: string | null
}

/** 쪽 번호 순서대로 같은 상태(와 오류 코드)가 이어지는 쪽을 한 줄로 묶는다 */
export function groupPages(pages: readonly ConversionPage[]): PageRun[] {
  const runs: PageRun[] = []
  for (const p of [...pages].sort((a, b) => a.page - b.page)) {
    const last = runs.at(-1)
    if (
      last &&
      last.status === p.status &&
      last.errorCode === p.errorCode &&
      last.to + 1 === p.page
    )
      last.to = p.page
    else runs.push({ from: p.page, to: p.page, status: p.status, errorCode: p.errorCode })
  }
  return runs
}

/** "3쪽", "1–4쪽" */
export function pageRange(run: Pick<PageRun, 'from' | 'to'>): string {
  return run.from === run.to ? `${run.from}쪽` : `${run.from}–${run.to}쪽`
}

/**
 * 쪽 묶음의 설명. handwritten은 필기 변환 작업인지다: 모델이 쪽 이미지를 보고 옮긴 쪽이라 "뽑았다" 대신 "옮겼다"로 적고,
 * 빈 쪽(unreadable)과 옮기지 못한 쪽(failed)을 글자 층이 없다는 말로 뭉뚱그리지 않는다 (rules.md "필기 변환")
 */
export function pageRunLabel(run: PageRun, handwritten = false): string {
  if (run.errorCode === 'TEXT_LIMIT' && run.status !== 'converted')
    return '글자 수 한도를 넘어 넣지 못했습니다'
  if (handwritten) {
    if (run.status === 'converted') return '모델이 옮겼습니다'
    if (run.status === 'unreadable') return '빈 쪽이라 넣지 않았습니다'
    return '옮기지 못했습니다'
  }
  if (run.status === 'converted') return '글을 뽑았습니다'
  if (run.errorCode === 'NO_TEXT' || run.status === 'unreadable')
    return '글자가 없어 넣지 않았습니다'
  return '글을 뽑지 못했습니다'
}

/** 뽑은 글에 들어가지 못한 쪽에 대한 안내. 모두 들어갔으면 null. handwritten이면 빈 쪽과 옮기지 못한 쪽을 나눠 말한다 */
export function pageProblemNotice(
  pages: readonly ConversionPage[],
  handwritten = false,
): string | null {
  const limit = pages.filter((p) => p.errorCode === 'TEXT_LIMIT')
  const missing = pages.filter((p) => p.status !== 'converted' && p.errorCode !== 'TEXT_LIMIT')
  const lines: string[] = []
  if (limit.length > 0) {
    const first = Math.min(...limit.map((p) => p.page))
    lines.push(
      `글자 수 한도(${PDF_TEXT_MAX.toLocaleString('ko-KR')}자)를 넘어 ${first}쪽부터는 넣지 못했습니다. 나머지는 PDF를 나눠 다시 올려 주세요.`,
    )
  }
  if (handwritten) {
    if (missing.some((p) => p.status === 'failed'))
      lines.push('옮기지 못한 쪽은 초안에 없습니다. 원본을 보고 채워 주세요.')
    if (missing.some((p) => p.status === 'unreadable')) lines.push('빈 쪽은 넣지 않았습니다.')
  } else if (missing.length > 0) lines.push('글자가 없는 쪽은 넣지 않았습니다.')
  return lines.length > 0 ? lines.join(' ') : null
}

/** "20쪽 중 18쪽에서 글을 뽑았습니다" */
export function pageSummary(pages: readonly ConversionPage[]): string {
  const read = pages.filter((p) => p.status === 'converted').length
  return `${pages.length}쪽 중 ${read}쪽에서 글을 뽑았습니다`
}

// --- 필기 변환의 확인 단계 (docs #73, 제안서 5.5 "확인"): 원본 쪽과 초안을 나란히 보인다 ---

/** 확인 단계 위쪽의 안내. 모델이 옮긴 글은 틀릴 수 있고, 확인하지 않고 확정하면 틀린 글이 노트가 된다는 한계를 화면에 적는다 */
export const HANDWRITING_REVIEW_TITLE = '모델이 쪽 이미지를 보고 옮긴 글입니다'
export const HANDWRITING_REVIEW_LINE =
  '원본과 견주어 확인해 주세요. 확인하지 않고 노트를 만들면 틀린 글이 노트에 남을 수 있습니다.'
/** 원본을 받지 못했을 때(만료·삭제·오류, 알 수 없는 형식) 초안만 보이며 알리는 한 줄 */
export const SOURCE_UNAVAILABLE_LINE = '원본을 불러오지 못해 뽑은 글만 보입니다.'

/** 모델이 읽지 못한 자리에 쓰는 표시 (수식 안에서는 \text{[읽지 못함]}이라 같은 글자를 찾으면 둘 다 잡힌다) */
export const UNKNOWN_MARK = '[읽지 못함]'

/** 원본과 초안을 나란히 두는 확인 단계인가: 필기 결과의 확인 단계만이다. 이때만 대화 상자를 넓힌다 (다른 단계와 글자 층 결과는 지금 크기 그대로) */
export function isSideBySideReview(phase: PdfPhase): boolean {
  return phase.kind === 'review' && phase.handwritten === true
}

/** 원본의 쪽 수: 결과의 쪽 줄 가운데 가장 큰 쪽 번호 (쪽마다 한 줄이 있다). 없으면 1 */
export function sourcePageCount(pages: readonly Pick<ConversionPage, 'page'>[]): number {
  return pages.reduce((max, p) => Math.max(max, p.page), 1)
}

/** 쪽 넘기기: 지금 쪽에서 delta만큼 옮기되 1~total을 벗어나지 않는다 */
export function stepPage(current: number, delta: number, total: number): number {
  return Math.min(Math.max(1, current + delta), Math.max(1, total))
}

/** "3 / 20쪽" */
export function pagerLabel(page: number, total: number): string {
  return `${page} / ${total}쪽`
}

/** 쪽 넘기기 키: ←·PageUp은 이전 쪽, →·PageDown은 다음 쪽, Home·End는 처음과 끝. 그 밖의 키는 null */
export function pagerKeyTarget(key: string, current: number, total: number): number | null {
  switch (key) {
    case 'ArrowLeft':
    case 'PageUp':
      return stepPage(current, -1, total)
    case 'ArrowRight':
    case 'PageDown':
      return stepPage(current, 1, total)
    case 'Home':
      return 1
    case 'End':
      return Math.max(1, total)
    default:
      return null
  }
}

/** 읽지 못한 곳을 쪽별로 묶은 것. 쪽 번호 순서, 쪽 안에서는 결과에 온 순서 그대로다 */
export interface UnknownRegionGroup {
  page: number
  items: { reason: string; hint: string | null }[]
}

/**
 * 읽지 못한 곳(unknownRegions)을 쪽별로 묶는다. 빈 hint는 null이다.
 * 모델이 낸 목록이라 모양을 믿지 않는다: page가 숫자가 아니거나 reason이 글이 아니거나 hint가 있는데 글이 아닌 항목,
 * 이유와 설명이 모두 빈 항목은 버리고, page는 1~total 쪽으로 자른다. 배열이 아니면 빈 목록이다
 */
export function groupUnknownRegions(regions: unknown, total: number): UnknownRegionGroup[] {
  const groups = new Map<number, UnknownRegionGroup>()
  const last = Math.max(1, Math.trunc(total) || 1)
  for (const r of Array.isArray(regions) ? (regions as unknown[]) : []) {
    if (typeof r !== 'object' || r === null) continue
    const { page: rawPage, reason: rawReason, hint: rawHint } = r as Record<string, unknown>
    if (typeof rawPage !== 'number' || !Number.isFinite(rawPage)) continue
    if (typeof rawReason !== 'string') continue
    if (rawHint !== undefined && rawHint !== null && typeof rawHint !== 'string') continue
    const reason = rawReason.trim()
    const hint = (typeof rawHint === 'string' && rawHint.trim()) || null
    if (!reason && !hint) continue
    const page = Math.min(Math.max(1, Math.trunc(rawPage)), last)
    let group = groups.get(page)
    if (!group) groups.set(page, (group = { page, items: [] }))
    group.items.push({ reason, hint })
  }
  return [...groups.values()].sort((a, b) => a.page - b.page)
}

/** "읽지 못한 곳 3곳" */
export function unknownRegionsLabel(count: number): string {
  return `읽지 못한 곳 ${count.toLocaleString('ko-KR')}곳`
}

/** 초안에 남은 [읽지 못함] 표시의 수 */
export function countUnknownMarks(text: string): number {
  return text.split(UNKNOWN_MARK).length - 1
}

/**
 * from(커서 자리) 뒤의 첫 [읽지 못함] 표시. 뒤에 없으면 처음부터 다시 찾는다. 없으면 null.
 * 계약은 표시와 unknownRegions의 순서·수가 맞는다고 보장하지 않는다(rules.md "필기 변환"). 그래서 목록의 항목과 표시를 짝짓지 않고 표시만 차례로 찾는다
 */
export function nextUnknownMark(text: string, from: number): { start: number; end: number } | null {
  let start = text.indexOf(UNKNOWN_MARK, from)
  if (start < 0) start = text.indexOf(UNKNOWN_MARK)
  return start < 0 ? null : { start, end: start + UNKNOWN_MARK.length }
}

/** 원본이 PDF인가 (받은 본문은 application/octet-stream이라 처음 몇 바이트 %PDF-로 가른다). 이 창은 PDF만 올리므로 그 밖의 형식은 그리지 않는다 */
export function isPdfSource(head: Uint8Array): boolean {
  return [0x25, 0x50, 0x44, 0x46, 0x2d].every((b, i) => head[i] === b)
}

/**
 * 이 브라우저가 원본 PDF를 어떻게 보일 수 있나.
 * - none: 내장 PDF 보기가 없다(pdfViewerEnabled가 false). iframe이 내려받기를 일으킬 수 있어 원본을 그리지 않고 초안만 보인다
 * - single: PDF는 그리지만 #page로 쪽을 여는지 확인하지 못한 브라우저(Chromium 계열이 아님). 쪽 넘기기 없이 PDF 한 벌만 띄운다
 * - paged: Chromium 계열. #page=N으로 쪽을 넘긴다
 */
export type PdfViewerMode = 'none' | 'single' | 'paged'

export function pdfViewerMode(
  nav:
    | {
        pdfViewerEnabled?: boolean
        userAgent?: string
        userAgentData?: { brands?: readonly { brand: string }[] }
      }
    | undefined,
): PdfViewerMode {
  if (!nav || nav.pdfViewerEnabled === false) return 'none'
  const brands = nav.userAgentData?.brands
  const chromium = brands
    ? brands.some((b) => b.brand === 'Chromium')
    : /\b(?:Chrome|Chromium)\/\d/.test(nav.userAgent ?? '')
  if (nav.pdfViewerEnabled !== true) return chromium ? 'paged' : 'none'
  return chromium ? 'paged' : 'single'
}

/**
 * PDF를 브라우저가 그 쪽부터 그리게 하는 주소. #page=N과 navpanes=0(쪽 썸네일 칸을 닫는다)은 PDF 열기 매개변수이고,
 * 지원하지 않는 브라우저는 무시하고 첫 쪽부터 보인다. 이미 열린 PDF에서 #page만 바꾸면 Chrome이 쪽을 옮기지 않아 화면은 쪽마다 새로 연다
 */
export function sourcePageUrl(url: string, page: number): string {
  return `${url}#page=${page}&navpanes=0`
}

/**
 * 필기 여부를 묻는 데 필요한 값 (docs #73, rules.md "필기 변환"). 질문은 이 계정에 convertHandwritingEnabled가 켜져 있고
 * 사용량 응답에 externalProvider가 있을 때만 보인다. 없으면 서버가 필기 변환을 받지 않는 상태(503)라 묻지 않는다
 */
export interface HandwritingOffer {
  /** 쪽 이미지를 받는 외부 모델 회사의 식별자 */
  provider: string
  /** 이번 달 남은 쪽 수. 한도가 없으면(limitPages 0) null이라 보이지 않는다 */
  remainingPages: number | null
  /** 달이 바뀌어 쪽 수가 다시 채워지는 시각 */
  resetAt: string
}

/** 남은 쪽 수 = limitPages - usedPages - pendingPages (0 미만은 0). 한도가 0이면 한도 없음이라 null */
export function remainingPages(
  usage: Pick<ConversionUsage, 'limitPages' | 'usedPages' | 'pendingPages'>,
): number | null {
  if (usage.limitPages <= 0) return null
  return Math.max(0, usage.limitPages - usage.usedPages - usage.pendingPages)
}

/** 필기 여부를 물을지. 묻지 않으면 null이고 창은 이 기능이 없을 때와 같다 */
export function handwritingOffer(
  enabled: boolean,
  usage: ConversionUsage | undefined,
): HandwritingOffer | null {
  const provider = usage?.externalProvider?.trim()
  if (!enabled || !usage || !provider) return null
  return { provider, remainingPages: remainingPages(usage), resetAt: usage.resetAt }
}

/** 고르기 단계 아래의 고정 문구: 필기 여부를 묻는 계정이면 손글씨 대신 스캔한 인쇄물만 지원하지 않는다고 적는다 */
export function pdfUnsupportedLine(handwritingAsked: boolean): string {
  return handwritingAsked ? PDF_UNSUPPORTED_LINE_HANDWRITING : PDF_UNSUPPORTED_LINE
}

/** "이번 달 남은 쪽은 50쪽입니다." 한도가 없으면 null. 남은 쪽이 없으면 "이번 달 남은 쪽이 없습니다. 1월 1일에 다시 채워집니다." */
export function remainingPagesLine(
  offer: Pick<HandwritingOffer, 'remainingPages'> & Partial<Pick<HandwritingOffer, 'resetAt'>>,
): string | null {
  if (offer.remainingPages === null) return null
  if (offer.remainingPages <= 0) {
    const reset = offer.resetAt ? pageResetLine({ resetAt: offer.resetAt }) : null
    return ['이번 달 남은 쪽이 없습니다.', reset].filter(Boolean).join(' ')
  }
  return `이번 달 남은 쪽은 ${offer.remainingPages.toLocaleString('ko-KR')}쪽입니다.`
}

/** "있음"으로 올릴 수 없는가: 한도가 있고 이번 달 남은 쪽이 없다 (서버도 409로 거절한다. 올리기 전에 막는다) */
export function handwritingExhausted(
  offer: Pick<HandwritingOffer, 'remainingPages'> | null,
  handwritten: boolean,
): boolean {
  return handwritten && offer !== null && offer.remainingPages !== null && offer.remainingPages <= 0
}

/** 쪽 수가 다시 채워지는 날: "1월 1일" (Asia/Seoul 기준). 읽을 수 없으면 null */
export function resetDayLabel(resetAt: string): string | null {
  const at = new Date(resetAt)
  if (Number.isNaN(at.getTime())) return null
  return at.toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric' })
}

/** 서버가 쪽 수 한도로 거절한 요청 (409 CONVERSION_PAGE_LIMIT_EXCEEDED의 details) */
export interface PageLimitHit {
  /** 이 파일의 쪽 수 */
  requestedPages: number
  remainingPages: number
  resetAt: string
}

/** 쪽 수 한도로 거절당했으면 그 내용, 아니면(details가 계약 모양이 아닌 경우도) null */
export function pageLimitHit(e: unknown): PageLimitHit | null {
  if (!isApiError(e, 'CONVERSION_PAGE_LIMIT_EXCEEDED')) return null
  const details = pageLimitDetails(e)
  if (!details) return null
  return {
    requestedPages: details.requestedPages,
    remainingPages: Math.max(0, details.limitPages - details.usedPages - details.pendingPages),
    resetAt: details.resetAt,
  }
}

/** "남은 쪽은 30쪽인데 이 파일은 45쪽입니다." */
export function pageLimitSummary(hit: PageLimitHit): string {
  return `남은 쪽은 ${hit.remainingPages.toLocaleString('ko-KR')}쪽인데 이 파일은 ${hit.requestedPages.toLocaleString('ko-KR')}쪽입니다.`
}

/** "1월 1일에 다시 채워집니다." 날짜를 읽을 수 없으면 null */
export function pageResetLine(hit: Pick<PageLimitHit, 'resetAt'>): string | null {
  const day = resetDayLabel(hit.resetAt)
  return day ? `${day}에 다시 채워집니다.` : null
}

/** 필기 변환 플래그가 그 사이 꺼졌다: handwritten: true가 400 VALIDATION_FAILED(field handwritten)다 */
export function isHandwritingGone(e: unknown): boolean {
  return (
    isApiError(e, 'VALIDATION_FAILED') && validationFields(e).some((f) => f.field === 'handwritten')
  )
}

/** 필기 변환 작업의 진행 한 줄: "20쪽 중 7쪽 변환함". 쪽 수를 알 수 없으면 null */
export function pdfProgressLine(progress: ConversionProgress | undefined): string | null {
  if (!progress || !(progress.totalPages > 0)) return null
  const done = Math.min(Math.max(0, progress.finishedPages), progress.totalPages)
  return `${progress.totalPages}쪽 중 ${done}쪽 변환함`
}

const encoder = new TextEncoder()

/** 확정할 본문의 SHA-256. 서버가 NFC로 맞춘 본문과 대조하므로 같은 NFC 글을 해시한다 */
export function markdownSha256(markdown: string): string {
  return new Sha256().update(encoder.encode(markdown.normalize('NFC'))).hex()
}

export function textLength(text: string): number {
  let n = 0
  for (const _ of text.normalize('NFC')) n++
  return n
}

/** 노트를 만들기 전에 입력을 검사한다. 맞으면 null */
export function checkPdfNoteInput(title: string, markdown: string): string | null {
  const titleProblem = checkName(title, '제목', NOTE_TITLE_MAX)
  if (titleProblem) return titleProblem
  if (markdown.trim() === '') return '본문이 비어 있습니다.'
  if (textLength(markdown) > PDF_TEXT_MAX)
    return `본문은 ${PDF_TEXT_MAX.toLocaleString('ko-KR')}자까지 쓸 수 있습니다.`
  return null
}

/** 확정 요청의 실패를 화면 문구로. 제목이 겹친 것은 field로 구분한다 */
export function pdfConfirmError(e: unknown): { field: 'title' | null; message: string } {
  if (isApiError(e, 'NOTE_TITLE_TAKEN'))
    return {
      field: 'title',
      message: '같은 주제에 같은 제목의 노트가 있습니다. 제목을 바꿔 주세요.',
    }
  if (isApiError(e, 'CONVERSION_CONFLICT'))
    return {
      field: null,
      message:
        '변환 결과가 바뀌었거나 이미 노트가 만들어졌을 수 있습니다. 노트 목록을 확인한 뒤 필요하면 처음부터 다시 시도해 주세요.',
    }
  if (isApiError(e, 'NOT_FOUND'))
    return {
      field: null,
      message: '변환 결과나 주제를 찾을 수 없습니다. 보관 기간이 지났을 수 있습니다.',
    }
  if (isApiError(e, 'VALIDATION_FAILED'))
    return { field: null, message: '제목이나 본문이 올바르지 않습니다. 확인해 주세요.' }
  if (isApiError(e, 'NETWORK_ERROR'))
    return { field: null, message: '서버에 닿지 못했습니다. 연결을 확인해 주세요.' }
  return {
    field: null,
    message: `노트를 만들지 못했습니다. ${e instanceof Error ? e.message : ''}`.trim(),
  }
}

/** 같은 제목을 그 사이 다른 곳에서 만들었을 때 다음 번호로 다시 시도하는 횟수 */
const TITLE_RETRIES = 3

export interface ConfirmDeps {
  /** 주제(null이면 미분류)에 있는 노트 제목들 */
  fetchTitles: (topicId: string | null) => Promise<ReadonlySet<string>>
  confirm: (conversionId: string, input: ConversionConfirmation) => Promise<ConversionConfirmed>
  /** 요청마다 새 멱등 키 */
  newKey: () => string
  /** 확정 요청을 보내기 직전에 부른다. 응답을 못 받았을 때 같은 요청을 다시 보내려고 기억해 둔다 */
  onSend?: (sent: ConfirmSent) => void
}

/** 보낸 확정 요청: 같은 내용으로 다시 보낼 때 같은 제목과 멱등 키를 쓴다 */
export interface ConfirmSent {
  title: string
  idempotencyKey: string
}

export interface PdfNoteInput {
  conversionId: string
  resultRevision: number
  title: string
  topicId: string | null
  markdown: string
}

/**
 * 확정 요청이 서버에서 어떻게 되었는지 모르는가: 응답을 받지 못했거나 서버 오류다.
 * 서버가 이유를 밝히며 거절한 오류(제목 겹침, 결과 바뀜, 검증 실패, 없음)는 아니다
 */
export function confirmOutcomeUnknown(e: unknown): boolean {
  if (!isApiError(e)) return true
  return e.code === 'NETWORK_ERROR' || e.status >= 500
}

/**
 * 변환 결과로 노트를 만든다. 같은 주제에 같은 제목이 있으면 " (1)", " (2)"를 붙이고(여러 파일 가져오기와 같다),
 * 그 사이 겹치면 다음 번호로 다시 보낸다. 번호를 붙였으면 renamed가 true다. 다른 오류는 그대로 던진다.
 * previous가 있으면(같은 내용으로 보냈는데 응답을 못 받았다) 번호를 다시 정하지 않고 그 제목과 키로 먼저 다시 보낸다.
 * 서버는 같은 키와 같은 내용이면 이미 만든 노트를 그대로 돌려준다
 */
export async function createNoteFromConversion(
  deps: ConfirmDeps,
  input: PdfNoteInput,
  previous?: ConfirmSent,
): Promise<{ confirmed: ConversionConfirmed; title: string; renamed: boolean }> {
  const base = normalizeName(input.title)
  const markdown = input.markdown.normalize('NFC')
  let taken: Set<string> | null = null
  for (let attempt = 0; ; attempt++) {
    let title: string
    let idempotencyKey: string
    if (previous && attempt === 0) {
      ;({ title, idempotencyKey } = previous)
    } else {
      taken ??= new Set(await deps.fetchTitles(input.topicId))
      title = numberedTitle(base, taken)
      idempotencyKey = deps.newKey()
    }
    deps.onSend?.({ title, idempotencyKey })
    try {
      const confirmed = await deps.confirm(input.conversionId, {
        expectedResultRevision: input.resultRevision,
        idempotencyKey,
        title,
        topicId: input.topicId,
        markdown,
        expectedMarkdownSha256: markdownSha256(markdown),
      })
      return { confirmed, title, renamed: title !== base }
    } catch (e) {
      if (isApiError(e, 'NOTE_TITLE_TAKEN') && attempt < TITLE_RETRIES) {
        taken ??= new Set(await deps.fetchTitles(input.topicId))
        taken.add(title)
        continue
      }
      throw e
    }
  }
}

/** 닫기 전에 한 번 묻는 확인 창의 내용 */
export interface CloseConfirmation {
  title: string
  description: string
  confirmLabel: string
  cancelLabel: string
}

/**
 * 창을 닫기 전에 물을지. 필기 변환 작업이 도는 중이거나 확인 단계일 때만 묻는다:
 * 닫으면 작업이 멈추고 올린 원본과 고친 초안이 사라져, 다시 하려면 쪽 수를 또 쓴다. 글자 층 작업과 다른 단계는 묻지 않는다(null)
 */
export function closeConfirmation(
  phase: PdfPhase['kind'],
  handwrittenJob: boolean,
): CloseConfirmation | null {
  if (!handwrittenJob) return null
  if (phase === 'converting' || phase === 'loadingResult')
    return {
      title: '필기 변환을 멈출까요?',
      description: '창을 닫으면 변환을 멈추고 올린 원본을 지웁니다.',
      confirmLabel: '멈추고 닫기',
      cancelLabel: '계속 기다리기',
    }
  if (phase === 'review')
    return {
      title: '노트를 만들지 않고 닫을까요?',
      description:
        '옮긴 글과 고친 내용이 사라지고 올린 원본을 지웁니다. 다시 올리면 이번 달 쪽 수를 다시 씁니다.',
      confirmLabel: '버리고 닫기',
      cancelLabel: '계속 확인',
    }
  return null
}

/** 노트를 만든 결과 */
export interface PdfDone {
  noteId: string
  title: string
  /** 같은 제목이 있어 번호를 붙였는지 */
  renamed: boolean
  topicName: string
}

/** 화면이 지금 어느 단계인지. 훅이 모은 상태에서 정한다 */
export type PdfPhase =
  | { kind: 'pick'; error: string | null }
  | { kind: 'uploading' }
  | {
      kind: 'converting'
      status: 'queued' | 'running'
      /** 필기 변환 작업이 알려 주는 쪽 단위 진행. 글자 층 작업에는 없다 */
      progress?: ConversionProgress
    }
  | { kind: 'failed'; failure: PdfFailure }
  | { kind: 'pollError'; message: string }
  | { kind: 'loadingResult' }
  | {
      kind: 'review'
      result: ConversionResult
      /** 필기 변환으로 시작한 작업이다 (글자 층 작업이면 필드가 없다) */
      handwritten?: true
    }
  | ({ kind: 'done' } & PdfDone)

export interface PdfFlowState {
  /** 파일을 올리고 변환을 시작하는 중 */
  uploading: boolean
  /** 올리기·시작의 실패 문구 */
  uploadError: string | null
  conversionId: string | null
  /** failures: 상태 조회가 연달아 실패한 횟수 (한 번의 실패는 넘기고, 되풀이되면 알린다) */
  job: { data: ConversionJob | undefined; error: unknown; failures?: number }
  result: { data: ConversionResult | undefined; error: unknown }
  done: PdfDone | null
  /** 이 창이 필기 여부를 묻고 있다 (실패 안내가 글자 층 작업의 NO_TEXT를 손글씨 미지원으로 말하지 않게) */
  handwritingOffered?: boolean
}

export function pdfPhase(s: PdfFlowState): PdfPhase {
  if (s.done) return { kind: 'done', ...s.done }
  if (s.uploading) return { kind: 'uploading' }
  if (s.conversionId === null) return { kind: 'pick', error: s.uploadError }
  const job = s.job.data
  const inProgress = job?.status === 'queued' || job?.status === 'running'
  if (
    s.job.error &&
    (!job || (inProgress && conversionPollGaveUp(s.job.error, s.job.failures ?? 0)))
  )
    return { kind: 'pollError', message: pdfPollErrorMessage(s.job.error) }
  const progress = job?.handwritten === true ? job.progress : undefined
  if (!job || job.status === 'queued')
    return { kind: 'converting', status: 'queued', ...(progress && { progress }) }
  if (job.status === 'running')
    return { kind: 'converting', status: 'running', ...(progress && { progress }) }
  if (job.status === 'failed' || job.status === 'cancelled')
    return { kind: 'failed', failure: pdfFailure(job, s.handwritingOffered) }
  if (s.result.data)
    return {
      kind: 'review',
      result: s.result.data,
      ...(job.handwritten === true && { handwritten: true as const }),
    }
  if (s.result.error) return { kind: 'pollError', message: pdfResultErrorMessage(s.result.error) }
  return { kind: 'loadingResult' }
}

/**
 * 오류 화면의 "다시 확인". 변환은 끝났는데 결과를 받지 못했으면 결과를, 아니면 작업 상태를 다시 요청한다
 * (작업 상태가 succeeded 그대로면 상태만 다시 받아서는 결과 요청이 다시 가지 않는다)
 */
export function retryPdfCheck(s: {
  job: { data: ConversionJob | undefined; refetch: () => unknown }
  result: { error: unknown; refetch: () => unknown }
}): void {
  if (s.job.data?.status === 'succeeded' && s.result.error) void s.result.refetch()
  else void s.job.refetch()
}
