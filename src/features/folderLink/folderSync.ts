// 폴더 연결의 동기화 (docs #63 "폴더 연결과 동기화", 팀 확인 전 제안).
//
// 브라우저가 고른 폴더를 읽어 파일 목록(상대 경로·수정 시각·원본 바이트의 sha256)을 보내고,
// 서버가 needs_body로 답한 파일만 본문을 실어 다시 보낸다. 묶음은 동기화를 시작할 때 받은 limits로 나눈다.
// 화면과 떨어진 순수한 흐름이라 API를 주입받는다 (테스트는 가짜 폴더와 모의 서버로 돌린다).
import type {
  NoteLink,
  NoteLinkSync,
  NoteLinkSyncFile,
  NoteLinkSyncFileResult,
  NoteLinkSyncFileResults,
  NoteLinkSyncLimits,
  NoteLinkSyncSkipReason,
} from '../../api'
import { Sha256 } from './sha256'

/** 폴더에서 읽는 형식 (가져오기와 같다) */
const SUPPORTED = /\.(md|markdown|txt)$/i
/** 경로 형식 검사와 같은 값 (docs: 한 요청이 통째로 400이 되지 않게 미리 거른다) */
const PATH_MAX = 1024
const SEGMENT_MAX = 255
/**
 * 경로에 쓸 수 없는 글자 (docs NoteLinkSyncFile.path): 제어 문자(C0·C1), 줄·문단 구분자, 짝 없는 서로게이트,
 * 형식 문자(방향 덮어쓰기, 폭 없는 공백 등). 형식 문자 가운데 이모지 조합에 쓰는 U+200C·U+200D는 받는다
 */
const FORBIDDEN = /[\p{Cc}\p{Cs}\u2028\u2029]|(?![\u200c\u200d])\p{Cf}/u
/** 이보다 큰 파일은 통째로 올리지 않고 조각씩 읽어 해시를 낸다 (메모리를 파일 크기만큼 쓰지 않게) */
const HASH_IN_MEMORY_MAX = 8 * 1024 * 1024
const HASH_CHUNK_BYTES = 4 * 1024 * 1024

/** 브라우저의 폴더 핸들 가운데 쓰는 부분 (File System Access API). 테스트는 같은 모양의 가짜를 넘긴다 */
export interface FolderEntry {
  kind: 'file' | 'directory'
  name: string
}
export interface FolderFileHandle extends FolderEntry {
  kind: 'file'
  getFile(): Promise<File>
}
export interface FolderHandle extends FolderEntry {
  kind: 'directory'
  values(): AsyncIterable<FolderFileHandle | FolderHandle>
}

type DirectoryPicker = (options?: { mode?: 'read' }) => Promise<FolderHandle>

/** 이 브라우저가 폴더를 통째로 읽을 수 있다 (Chrome 계열). 아니면 여러 파일 가져오기로 안내한다 */
export function canPickFolder(win: unknown = globalThis): boolean {
  return typeof (win as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function'
}

/** 폴더 고르기 창을 연다. 사용자가 취소하면 null */
export async function pickFolder(win: unknown = globalThis): Promise<FolderHandle | null> {
  const picker = (win as { showDirectoryPicker: DirectoryPicker }).showDirectoryPicker
  try {
    return await picker.call(win, { mode: 'read' })
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return null
    throw e
  }
}

/** 폴더에서 읽은 노트 파일 하나 */
export interface LocalFile {
  /** 연결한 폴더를 기준으로 한 상대 경로 (NFC, 구분자 /) */
  path: string
  modifiedAt: string
  /** 원본 바이트의 sha256 (소문자 16진수) */
  sha256: string
  file: File
}

/** 앱이 보내지 않고 넘긴 이유. 서버가 넘긴 이유(NoteLinkSyncSkipReason)에 더한다 */
export type LocalSkipReason =
  | 'request_too_large'
  | 'not_utf8'
  | 'read_failed'
  | 'invalid_name'
  /** 폴더가 limits.maxFolderDepth단계를 넘는다 (보내면 요청 전체가 400 too_deep이다) */
  | 'too_deep'

export interface CollectedFolder {
  files: LocalFile[]
  /** 형식이 맞지 않아(.md·.markdown·.txt가 아님) 읽지 않은 파일 수. 점으로 시작하는 폴더·파일은 세지 않는다 */
  ignoredCount: number
  /**
   * 목록에 넣지 못한 파일: 이름 때문에 보낼 수 없거나(경로 형식 검사에 걸리는 이름, NFC로 맞추면 겹치는 이름)
   * 읽지 못한 파일(read_failed)
   */
  skipped: { path: string; reason: LocalSkipReason }[]
}

export interface CollectOptions {
  /** 읽은 파일 수 */
  onFile?: (count: number) => void
  /** 이보다 큰 파일은 조각씩 읽어 해시를 낸다 (테스트가 작게 바꾼다) */
  hashInMemoryMax?: number
  hashChunkBytes?: number
}

export async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** 파일 원본 바이트의 sha256. 큰 파일은 한 조각씩만 메모리에 둔다 */
export async function fileSha256(
  file: Blob,
  inMemoryMax = HASH_IN_MEMORY_MAX,
  chunkBytes = HASH_CHUNK_BYTES,
): Promise<string> {
  if (file.size <= inMemoryMax) return sha256Hex(await file.arrayBuffer())
  const hash = new Sha256()
  for (let offset = 0; offset < file.size; offset += chunkBytes) {
    hash.update(new Uint8Array(await file.slice(offset, offset + chunkBytes).arrayBuffer()))
  }
  return hash.hex()
}

function badSegment(name: string): boolean {
  return name.includes('\\') || FORBIDDEN.test(name) || name.length > SEGMENT_MAX
}

/**
 * 폴더를 끝까지 읽는다. 점으로 시작하는 폴더와 파일(.obsidian, .trash 등)은 들어가지 않고,
 * 지원하는 형식의 파일만 해시를 낸다. 본문은 여기서 들고 있지 않는다. 경로는 이름 순서로 정렬한다
 */
export async function collectFolder(
  root: FolderHandle,
  options: CollectOptions = {},
): Promise<CollectedFolder> {
  const { onFile, hashInMemoryMax, hashChunkBytes } = options
  const files: LocalFile[] = []
  const skipped: CollectedFolder['skipped'] = []
  /** NFC로 맞춘 경로. 서버는 한 요청 안의 같은 경로를 400으로 거절한다 */
  const seen = new Set<string>()
  let ignoredCount = 0

  async function walk(dir: FolderHandle, prefix: string[]) {
    for await (const entry of dir.values()) {
      const name = entry.name.normalize('NFC')
      if (name.startsWith('.')) continue
      const segments = [...prefix, name]
      const path = segments.join('/')
      if (entry.kind === 'directory') {
        await walk(entry, segments)
        continue
      }
      if (!SUPPORTED.test(name)) {
        ignoredCount++
        continue
      }
      if (segments.some(badSegment) || path.length > PATH_MAX || seen.has(path)) {
        skipped.push({ path, reason: 'invalid_name' })
        continue
      }
      seen.add(path)
      try {
        const file = await entry.getFile()
        files.push({
          path,
          modifiedAt: new Date(file.lastModified).toISOString(),
          sha256: await fileSha256(file, hashInMemoryMax, hashChunkBytes),
          file,
        })
      } catch {
        skipped.push({ path, reason: 'read_failed' })
      }
      onFile?.(files.length)
    }
  }

  await walk(root, [])
  const byPath = (a: { path: string }, b: { path: string }) => (a.path < b.path ? -1 : 1)
  return { files: files.sort(byPath), ignoredCount, skipped: skipped.sort(byPath) }
}

/** UTF-8로 적었을 때의 바이트 수. 인코딩한 사본을 만들지 않는다 (JSON.stringify는 짝 없는 서로게이트를 \\u로 적는다) */
function utf8Length(text: string): number {
  let n = 0
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    if (c < 0x80) n += 1
    else if (c < 0x800) n += 2
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      n += 4
      i++
    } else n += 3
  }
  return n
}
const jsonBytes = (value: unknown) => utf8Length(JSON.stringify(value))
/** `{"files":[]}`의 크기. 파일마다 항목 크기와 쉼표가 더해진다 */
const ENVELOPE_BYTES = jsonBytes({ files: [] })

type BatchLimits = Pick<NoteLinkSyncLimits, 'maxFilesPerRequest' | 'maxRequestBytes'>

/** 요청 한 번에 실을 묶음. 파일 수와 JSON 크기 한도를 함께 지킨다 */
class Batch<T> {
  items: T[] = []
  private bytes = ENVELOPE_BYTES
  private readonly limits: BatchLimits
  constructor(limits: BatchLimits) {
    this.limits = limits
  }

  /** 혼자 실어도 한도를 넘는다 */
  tooLarge(size: number): boolean {
    return ENVELOPE_BYTES + size > this.limits.maxRequestBytes
  }

  fits(size: number): boolean {
    const separator = this.items.length > 0 ? 1 : 0
    return (
      this.items.length < this.limits.maxFilesPerRequest &&
      this.bytes + size + separator <= this.limits.maxRequestBytes
    )
  }

  add(entry: T, size: number) {
    this.bytes += size + (this.items.length > 0 ? 1 : 0)
    this.items.push(entry)
  }

  /** 담은 것을 꺼내고 비운다 */
  take(): T[] {
    const items = this.items
    this.items = []
    this.bytes = ENVELOPE_BYTES
    return items
  }
}

/** 요청 한 번에 실을 묶음으로 나눈다: 파일 수와 JSON 크기 한도를 함께 지킨다. 혼자서도 넘는 항목은 tooLarge로 뺀다 */
export function packBatches<T extends NoteLinkSyncFile>(
  entries: T[],
  limits: BatchLimits,
): { batches: T[][]; tooLarge: T[] } {
  const batches: T[][] = []
  const tooLarge: T[] = []
  const batch = new Batch<T>(limits)
  for (const entry of entries) {
    const size = jsonBytes(entry)
    if (batch.tooLarge(size)) {
      tooLarge.push(entry)
      continue
    }
    if (!batch.fits(size)) batches.push(batch.take())
    batch.add(entry, size)
  }
  if (batch.items.length > 0) batches.push(batch.take())
  return { batches, tooLarge }
}

export type DecodedBody = { ok: true; text: string } | { ok: false; reason: LocalSkipReason }

/** 본문을 UTF-8로 읽는다. 앞의 BOM은 뗀다(해시는 원본 바이트 그대로다) */
export function decodeBody(bytes: ArrayBuffer): DecodedBody {
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    return { ok: true, text: text.startsWith('﻿') ? text.slice(1) : text }
  } catch {
    return { ok: false, reason: 'not_utf8' }
  }
}

function countChars(text: string): number {
  let n = 0
  for (const _ of text) n++
  return n
}

/** 경로의 폴더 단계 수 (파일 이름 앞 조각 수). 연결한 폴더 바로 아래 파일은 0 */
export function folderDepth(path: string): number {
  return path.split('/').length - 1
}

/** 경로가 지나는 폴더들 ('가/나/파일.md' → '가', '가/나'). 폴더 하나가 주제 하나가 된다 */
function folderPrefixes(path: string): string[] {
  const segments = path.split('/').slice(0, -1)
  return segments.map((_, i) => segments.slice(0, i + 1).join('/'))
}

/**
 * 본문 요청 한 번이 새로 만들 수 있는 주제 수(limits.maxNewTopicsPerRequest)를 지킨다.
 * 서버에 이미 있는 주제인지는 모르므로, 이번 동기화에서 앞 요청에 실려 보낸 적 없는 폴더는 모두 새 주제로 센다
 * (새 노트를 만드는 요청만 주제를 만든다. 목록 요청은 세지 않는다)
 */
class NewTopics {
  /** 앞 요청에서 보낸 폴더: 그 요청이 반영됐으면 주제가 이미 있다 */
  private readonly known = new Set<string>()
  /** 지금 묶음이 새로 만들 수 있는 폴더 */
  private readonly pending = new Set<string>()
  private readonly max: number
  constructor(max: number) {
    this.max = max
  }

  private fresh(path: string): string[] {
    return folderPrefixes(path).filter((f) => !this.known.has(f) && !this.pending.has(f))
  }

  /** 지금 묶음에 더 실어도 한도 안이다. 빈 묶음이면 늘 싣는다 (파일 하나만으로 넘으면 서버가 413으로 알린다) */
  fits(path: string): boolean {
    return this.pending.size === 0 || this.pending.size + this.fresh(path).length <= this.max
  }

  add(path: string) {
    for (const f of this.fresh(path)) this.pending.add(f)
  }

  /** 묶음을 보냈다 */
  sent() {
    for (const f of this.pending) this.known.add(f)
    this.pending.clear()
  }
}

/** 동기화에 쓰는 요청. 화면은 실제 API를, 테스트는 모의 서버를 부르는 함수를 넘긴다 */
export interface FolderSyncApi {
  start(linkId: string): Promise<NoteLinkSync>
  send(linkId: string, syncId: string, files: NoteLinkSyncFile[]): Promise<NoteLinkSyncFileResults>
  finish(linkId: string, syncId: string): Promise<NoteLink>
}

export type SyncPhase = 'listing' | 'sending' | 'finishing'

export interface SyncProgress {
  phase: SyncPhase
  done: number
  total: number
}

export type SkipReason = NoteLinkSyncSkipReason | LocalSkipReason

export interface SyncSummary {
  /**
   * 끝낸 뒤의 연결. 읽지 못해 목록에 넣지 못한 파일이 있으면 끝내지 않아 null이다
   * (끝내면 그 파일의 노트에 사라짐 표시가 잘못 붙는다. 끝내지 않은 동기화는 표시를 붙이지 않는다)
   */
  link: NoteLink | null
  /** 새로 들어온 노트 (경로) */
  created: string[]
  /** 본문이 바뀐 노트 (경로) */
  updated: string[]
  unchangedCount: number
  /** 넘긴 파일과 이유 (서버가 넘긴 것과 앱이 보내지 않은 것) */
  skipped: { path: string; reason: SkipReason }[]
  /** 노트로는 들어왔지만 길어서 분석에서 빠진 파일 (경로) */
  tooLongToAnalyze: string[]
  /** 형식이 맞지 않아 읽지 않은 파일 수 */
  ignoredCount: number
  /** 바깥에서 사라진 노트 수 (끝낸 뒤의 연결). 끝내지 않았으면 null */
  missingCount: number | null
  /** 읽지 못해 목록에 넣지 못한 파일 수 */
  unreadCount: number
  /** 분석을 맡길 노트: 새로 들어왔거나 바뀌었고 본문이 비지 않았으며 분석 한도 안인 노트 */
  analyzeNoteIds: string[]
}

/**
 * 동기화 한 번을 끝까지 한다: 시작 → 목록(본문 없이) → needs_body인 파일만 본문 → 끝내기.
 * 본문은 한 묶음씩 읽어 보내고 버린다(폴더 전체 본문을 한꺼번에 들고 있지 않는다).
 * 읽지 못해 목록에 넣지 못한 파일이 있으면 끝내지 않는다. 중간에 실패하면 그 오류를 그대로 던진다.
 * 그때까지 반영한 노트는 서버에 남고 끝내지 않았으니 사라짐 표시는 붙지 않는다
 */
export async function runFolderSync(
  api: FolderSyncApi,
  linkId: string,
  folder: CollectedFolder,
  onProgress?: (progress: SyncProgress) => void,
): Promise<SyncSummary> {
  const sync = await api.start(linkId)
  const { limits } = sync
  const final = new Map<string, NoteLinkSyncFileResult>()
  const skipped: SyncSummary['skipped'] = [...folder.skipped]
  const unreadCount = folder.skipped.filter((s) => s.reason === 'read_failed').length

  // 폴더가 서버의 단계 한도를 넘는 파일은 보내지 않는다 (한 파일이라도 실리면 그 요청 전체가 400 too_deep이다)
  const files: LocalFile[] = []
  for (const f of folder.files) {
    if (folderDepth(f.path) > limits.maxFolderDepth)
      skipped.push({ path: f.path, reason: 'too_deep' })
    else files.push(f)
  }
  const byPath = new Map(files.map((f) => [f.path, f]))

  // 1. 목록: 경로·수정 시각·해시만. 넘긴 파일과 본문을 기다리는 파일도 이번에 본 경로가 된다
  const listing = files.map(({ path, modifiedAt, sha256 }) => ({ path, modifiedAt, sha256 }))
  const meta = packBatches(listing, limits)
  // 경로만으로 한 요청을 넘는 일은 경로 길이 한도 때문에 없지만, 있으면 넘긴 파일로 보인다
  for (const f of meta.tooLarge) skipped.push({ path: f.path, reason: 'request_too_large' })
  let sent = 0
  onProgress?.({ phase: 'listing', done: 0, total: listing.length })
  for (const batch of meta.batches) {
    const res = await api.send(linkId, sync.id, batch)
    for (const r of res.results) final.set(r.path, r)
    sent += batch.length
    onProgress?.({ phase: 'listing', done: sent, total: listing.length })
  }

  // 2. 본문: 서버가 needs_body로 답한 파일만 하나씩 읽어 묶음에 담고, 묶음이 차면 바로 보낸다.
  //    한 요청에 혼자서도 못 싣는 파일은 보내지 않는다(파일 크기로 알 수 있으면 읽지도 않는다)
  const needBody = [...final.values()].filter((r) => r.status === 'needs_body').map((r) => r.path)
  const total = needBody.length
  let done = 0
  const skip = (path: string, reason: SkipReason) => {
    skipped.push({ path, reason })
    final.delete(path)
    done++
  }
  const blank = new Set<string>()
  const batch = new Batch<NoteLinkSyncFile>(limits)
  const topics = new NewTopics(limits.maxNewTopicsPerRequest)
  const flush = async () => {
    if (batch.items.length === 0) return
    const files = batch.take()
    const res = await api.send(linkId, sync.id, files)
    topics.sent()
    for (const r of res.results) final.set(r.path, r)
    done += files.length
    onProgress?.({ phase: 'sending', done, total })
  }
  if (total > 0) onProgress?.({ phase: 'sending', done: 0, total })
  for (const path of needBody) {
    const local = byPath.get(path)
    if (!local) continue
    // JSON으로 실은 본문은 원본 바이트보다 작아질 수 없다 (BOM 3바이트를 떼도 감싸는 JSON이 더 크다)
    if (local.file.size > limits.maxRequestBytes) {
      skip(path, 'request_too_large')
      continue
    }
    let decoded: DecodedBody
    try {
      decoded = decodeBody(await local.file.arrayBuffer())
    } catch {
      decoded = { ok: false, reason: 'read_failed' }
    }
    if (!decoded.ok) {
      skip(path, decoded.reason)
      continue
    }
    // 빈 본문(공백뿐 포함)은 노트로는 들어오되 분석 대상이 아니다. 일괄 접수에 넣지 않는다
    if (decoded.text.trim() === '') blank.add(path)
    if (countChars(decoded.text) > limits.maxBodyChars) {
      skip(path, 'too_large')
      continue
    }
    const entry: NoteLinkSyncFile = {
      path,
      modifiedAt: local.modifiedAt,
      sha256: local.sha256,
      body: decoded.text,
    }
    const size = jsonBytes(entry)
    if (batch.tooLarge(size)) {
      skip(path, 'request_too_large')
      continue
    }
    if (!batch.fits(size) || !topics.fits(path)) await flush()
    batch.add(entry, size)
    topics.add(path)
  }
  await flush()

  // 3. 끝내기: 이번에 한 번도 오지 않은 경로의 노트에 사라짐 표시가 붙는다.
  //    읽지 못한 파일은 목록에 없으니, 있으면 끝내지 않는다 (있던 노트가 사라진 것으로 잘못 표시되지 않게)
  let link: NoteLink | null = null
  if (unreadCount === 0) {
    onProgress?.({ phase: 'finishing', done: 0, total: 0 })
    link = await api.finish(linkId, sync.id)
  }

  const summary: SyncSummary = {
    link,
    created: [],
    updated: [],
    unchangedCount: 0,
    skipped,
    tooLongToAnalyze: [],
    ignoredCount: folder.ignoredCount,
    missingCount: link ? link.missingCount : null,
    unreadCount,
    analyzeNoteIds: [],
  }
  for (const r of final.values()) {
    if (r.status === 'created' || r.status === 'updated') {
      summary[r.status].push(r.path)
      if (r.tooLongToAnalyze) summary.tooLongToAnalyze.push(r.path)
      else if (r.noteId && !blank.has(r.path)) summary.analyzeNoteIds.push(r.noteId)
    } else if (r.status === 'unchanged') {
      summary.unchangedCount++
    } else if (r.status === 'skipped') {
      summary.skipped.push({ path: r.path, reason: r.reason ?? 'invalid_name' })
    }
  }
  summary.skipped.sort((a, b) => (a.path < b.path ? -1 : 1))
  return summary
}

/** 넘긴 이유를 화면 문구로 */
export const SKIP_REASON_LABEL: Record<SkipReason, string> = {
  // 앱은 .md·.markdown·.txt만 보내므로, 서버가 이 이유로 넘겼으면 본문에 글로 저장할 수 없는 글자가 있는 파일이다
  unsupported_type: '본문에 저장할 수 없는 글자가 있음 (다른 인코딩으로 저장된 파일일 수 있음)',
  hidden: '숨김 폴더나 파일',
  invalid_name: '쓸 수 없거나 다른 파일과 겹치는 이름',
  title_conflict: '같은 제목이 너무 많음',
  too_large: '본문이 너무 김',
  request_too_large: '파일이 너무 커서 보낼 수 없음',
  too_deep: '폴더가 너무 깊은 파일',
  not_utf8: 'UTF-8로 저장된 파일이 아님',
  read_failed: '파일을 읽지 못함',
}

/** 일괄 분석 접수 한 번에 보낼 수 있는 노트 수 (AnalysisBatchRequest.noteIds) */
export const ANALYSIS_BATCH_MAX = 500

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}
