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

/** 폴더에서 읽는 형식 (가져오기와 같다) */
const SUPPORTED = /\.(md|markdown|txt)$/i
/** 경로 형식 검사와 같은 값 (docs: 한 요청이 통째로 400이 되지 않게 미리 거른다) */
const PATH_MAX = 1024
const SEGMENT_MAX = 255
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/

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
export type LocalSkipReason = 'request_too_large' | 'not_utf8' | 'read_failed' | 'invalid_name'

export interface CollectedFolder {
  files: LocalFile[]
  /** 형식이 맞지 않아(.md·.markdown·.txt가 아님) 읽지 않은 파일 수. 점으로 시작하는 폴더·파일은 세지 않는다 */
  ignoredCount: number
  /** 이름 때문에 보낼 수 없는 파일 (경로 형식 검사에 걸리는 이름) */
  skipped: { path: string; reason: LocalSkipReason }[]
}

export async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

function badSegment(name: string): boolean {
  return name.includes('\\') || CONTROL.test(name) || name.length > SEGMENT_MAX
}

/**
 * 폴더를 끝까지 읽는다. 점으로 시작하는 폴더와 파일(.obsidian, .trash 등)은 들어가지 않고,
 * 지원하는 형식의 파일만 해시를 낸다. 경로는 이름 순서로 정렬한다
 */
export async function collectFolder(
  root: FolderHandle,
  onFile?: (count: number) => void,
): Promise<CollectedFolder> {
  const files: LocalFile[] = []
  const skipped: CollectedFolder['skipped'] = []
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
      if (segments.some(badSegment) || path.length > PATH_MAX) {
        skipped.push({ path, reason: 'invalid_name' })
        continue
      }
      try {
        const file = await entry.getFile()
        files.push({
          path,
          modifiedAt: new Date(file.lastModified).toISOString(),
          sha256: await sha256Hex(await file.arrayBuffer()),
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

const encoder = new TextEncoder()
const jsonBytes = (value: unknown) => encoder.encode(JSON.stringify(value)).length
/** `{"files":[]}`의 크기. 파일마다 항목 크기와 쉼표가 더해진다 */
const ENVELOPE_BYTES = jsonBytes({ files: [] })

/** 요청 한 번에 실을 묶음으로 나눈다: 파일 수와 JSON 크기 한도를 함께 지킨다. 혼자서도 넘는 항목은 tooLarge로 뺀다 */
export function packBatches<T extends NoteLinkSyncFile>(
  entries: T[],
  limits: Pick<NoteLinkSyncLimits, 'maxFilesPerRequest' | 'maxRequestBytes'>,
): { batches: T[][]; tooLarge: T[] } {
  const batches: T[][] = []
  const tooLarge: T[] = []
  let current: T[] = []
  let bytes = ENVELOPE_BYTES
  for (const entry of entries) {
    const size = jsonBytes(entry)
    if (ENVELOPE_BYTES + size > limits.maxRequestBytes) {
      tooLarge.push(entry)
      continue
    }
    const separator = current.length > 0 ? 1 : 0
    if (
      current.length >= limits.maxFilesPerRequest ||
      bytes + size + separator > limits.maxRequestBytes
    ) {
      batches.push(current)
      current = []
      bytes = ENVELOPE_BYTES
    }
    bytes += size + (current.length > 0 ? 1 : 0)
    current.push(entry)
  }
  if (current.length > 0) batches.push(current)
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
  link: NoteLink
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
  /** 바깥에서 사라진 노트 수 (끝낸 뒤의 연결) */
  missingCount: number
  /** 분석을 맡길 노트: 새로 들어왔거나 바뀌었고 분석 한도 안인 노트 */
  analyzeNoteIds: string[]
}

/**
 * 동기화 한 번을 끝까지 한다: 시작 → 목록(본문 없이) → needs_body인 파일만 본문 → 끝내기.
 * 중간에 실패하면 그 오류를 그대로 던진다. 그때까지 반영한 노트는 서버에 남고 끝내지 않았으니 사라짐 표시는 붙지 않는다
 */
export async function runFolderSync(
  api: FolderSyncApi,
  linkId: string,
  folder: CollectedFolder,
  onProgress?: (progress: SyncProgress) => void,
): Promise<SyncSummary> {
  const sync = await api.start(linkId)
  const { limits } = sync
  const byPath = new Map(folder.files.map((f) => [f.path, f]))
  const final = new Map<string, NoteLinkSyncFileResult>()
  const skipped: SyncSummary['skipped'] = [...folder.skipped]

  // 1. 목록: 경로·수정 시각·해시만. 넘긴 파일과 본문을 기다리는 파일도 이번에 본 경로가 된다
  const listing = folder.files.map(({ path, modifiedAt, sha256 }) => ({ path, modifiedAt, sha256 }))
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

  // 2. 본문: 서버가 needs_body로 답한 파일만 읽어 싣는다. 한 요청에 혼자서도 못 싣는 파일은 보내지 않는다
  const needBody = [...final.values()].filter((r) => r.status === 'needs_body').map((r) => r.path)
  const withBody: NoteLinkSyncFile[] = []
  for (const path of needBody) {
    const local = byPath.get(path)
    if (!local) continue
    let decoded: DecodedBody
    try {
      decoded = decodeBody(await local.file.arrayBuffer())
    } catch {
      decoded = { ok: false, reason: 'read_failed' }
    }
    if (!decoded.ok) {
      skipped.push({ path, reason: decoded.reason })
      final.delete(path)
      continue
    }
    if (countChars(decoded.text) > limits.maxBodyChars) {
      skipped.push({ path, reason: 'too_large' })
      final.delete(path)
      continue
    }
    withBody.push({
      path,
      modifiedAt: local.modifiedAt,
      sha256: local.sha256,
      body: decoded.text,
    })
  }
  const bodies = packBatches(withBody, limits)
  for (const f of bodies.tooLarge) {
    skipped.push({ path: f.path, reason: 'request_too_large' })
    final.delete(f.path)
  }
  sent = 0
  const bodyTotal = withBody.length - bodies.tooLarge.length
  if (bodyTotal > 0) onProgress?.({ phase: 'sending', done: 0, total: bodyTotal })
  for (const batch of bodies.batches) {
    const res = await api.send(linkId, sync.id, batch)
    for (const r of res.results) final.set(r.path, r)
    sent += batch.length
    onProgress?.({ phase: 'sending', done: sent, total: bodyTotal })
  }

  // 3. 끝내기: 이번에 한 번도 오지 않은 경로의 노트에 사라짐 표시가 붙는다
  onProgress?.({ phase: 'finishing', done: 0, total: 0 })
  const link = await api.finish(linkId, sync.id)

  const summary: SyncSummary = {
    link,
    created: [],
    updated: [],
    unchangedCount: 0,
    skipped,
    tooLongToAnalyze: [],
    ignoredCount: folder.ignoredCount,
    missingCount: link.missingCount,
    analyzeNoteIds: [],
  }
  for (const r of final.values()) {
    if (r.status === 'created' || r.status === 'updated') {
      summary[r.status].push(r.path)
      if (r.tooLongToAnalyze) summary.tooLongToAnalyze.push(r.path)
      else if (r.noteId) summary.analyzeNoteIds.push(r.noteId)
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
  unsupported_type: '지원하지 않는 형식',
  hidden: '숨김 폴더나 파일',
  invalid_name: '주제나 제목으로 쓸 수 없는 이름',
  title_conflict: '같은 제목이 너무 많음',
  too_large: '본문이 너무 김',
  request_too_large: '파일이 너무 커서 보낼 수 없음',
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
