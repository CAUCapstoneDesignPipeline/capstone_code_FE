// @ts-check
// 연결한 노트(docs #63, 팀 확인 전 제안)의 가짜 서버. 계약은 docs `api/openapi.yaml`, 규칙은 `api/rules.md`의 "연결한 노트"다.
//
// 옵션이 없으면 이 파일의 기능은 켜지지 않고 기존 응답은 그대로다. 옵션과 켜지는 것:
//   --connections-home  기능 플래그 connections_home (켜진 채로 시작, PUT /developer/features/connections_home으로 끄고 켠다)
//                       GET /features의 connectionsHomeEnabled, POST /example-notes, GET /analysis/progress, POST /analysis/batch,
//                       GET /recommendations의 noteCardLimit·checkRank, 추천 작업 조회의 장수 제한
//   --folder-link       기능 플래그 folder_link. connectionsHomeEnabled와 따로. folderLinkEnabled, POST /note-links와 동기화 세 요청,
//                       분석 진행 현황·일괄 접수(둘 중 하나만 켜져 있어도 열린다)
//   --note-card-limit <1~5>  노트별 카드 장수 (기본 1). connections_home이 켜진 동안만 적용된다
//   --conversion        GET /features의 conversionEnabled와 가져오기 변환(fakeConversion.mjs)
// 두 플래그가 꺼진 계정에서 만드는 요청은 404 NOT_FOUND다. 치우는 요청(연결 목록·끊기, 예시 노트 지우기)과 내보내기·탈퇴는 플래그를 보지 않는다.
//
// 연결된 노트(source=folder)는 읽기 전용이다. 고치기(PUT /notes/{id})와 옮기기(PUT /notes/{id}/topic)는 409 NOTE_READ_ONLY이고 삭제는 된다.
// 일괄 접수한 노트는 한 번에 하나씩 분석한다. 순서는 docs "일괄 분석 접수와 분석 순서"의 네 기준을 따른다.
// 한 연결의 파일 한도(limits)는 createMockServer의 connections.syncLimits로 줄일 수 있다 (테스트).
// 계정의 연결된 노트 수 한도(accountLinkedNotes)와 일괄 작업 대기 상한(batchMaxWaiting, --batch-max-waiting <n>)도 줄일 수 있다.

import { createHash, randomUUID } from 'node:crypto'
import { createAnalogyFlag } from './fakeAnalogy.mjs'
import { EXAMPLE_NOTE_SETS } from './fakeExampleNotes.mjs'
import { buildZip } from './fakeZip.mjs'
import { HttpError, invalid, notFound } from './httpError.mjs'

/** 동기화 요청의 한도 시작값 (docs NoteLinkSyncLimits) */
export const DEFAULT_SYNC_LIMITS = {
  maxFilesPerRequest: 200,
  maxRequestBytes: 4_194_304,
  maxNotes: 5000,
  maxBodyChars: 1_000_000,
  maxAnalyzableChars: 50_000,
  maxFolderDepth: 10,
  maxNewTopicsPerRequest: 200,
  maxTopics: 2000,
}

/** 계정의 연결된 노트 수 한도 시작값 (끊고 남긴 노트 포함, limits에 없다) */
export const DEFAULT_ACCOUNT_LINKED_NOTES = 50_000
/** 계정마다 대기·진행 중인 일괄 작업 수의 상한 시작값 (BE capstone.ai.batch.max-waiting) */
export const DEFAULT_BATCH_MAX_WAITING = 1000

const LINK_LIMIT = 10
const LINK_NAME_MAX = 100
const TOPIC_NAME_MAX = 50
const TITLE_MAX = 200
const PATH_MAX = 1024
const SEGMENT_MAX = 255
const BATCH_IDS_MAX = 500
const DELETE_CONFIRM = '계정 삭제'
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const SHA_RE = /^[0-9a-f]{64}$/i
const SUPPORTED_EXT = ['.md', '.markdown', '.txt']

/**
 * 연결된 노트의 바깥 정보. linkId가 null이면 연결을 끊고 남긴 노트다
 * @typedef {{ linkId: string | null, path: string, sha256: string, modifiedAt: string, missing: boolean }} External
 * @typedef {{ id: string, kind: 'folder', name: string, createdAt: string, lastSyncedAt: string | null, syncId: string | null, seen: Set<string> }} Link
 * @typedef {{ id: string, topicId: string | null, title: string, body: string, version: number, createdAt: string, updatedAt: string }} NoteLike
 * @typedef {{ id: string, parentId: string | null, name: string }} TopicLike
 * @typedef {{ status: number, body?: unknown, cookie?: string, raw?: { contentType: string, body: Buffer, headers: Record<string, string> } }} Reply
 */

/**
 * connections_home·folder_link 플래그 (analogy와 같은 세 단계, 켜진 채로 시작한다)
 * @param {() => string} now @param {{ home?: boolean, folder?: boolean }} on
 */
export function createConnectionFlags(now, on) {
  return {
    home: on.home ? createAnalogyFlag(now, 'connections_home') : null,
    folder: on.folder ? createAnalogyFlag(now, 'folder_link') : null,
  }
}

/**
 * @typedef {{
 *   home: ReturnType<typeof createAnalogyFlag> | null,
 *   folder: ReturnType<typeof createAnalogyFlag> | null,
 *   noteCardLimit: number,
 *   syncLimits: typeof DEFAULT_SYNC_LIMITS,
 *   accountLinkedNotes: number,
 *   batchMaxWaiting: number,
 *   conversion: boolean,
 * }} ConnectionsConfig
 */

/** 옵션 없이 만든 설정: 모든 새 기능이 꺼져 있다 @returns {ConnectionsConfig} */
export function emptyConnectionsConfig() {
  return {
    home: null,
    folder: null,
    noteCardLimit: 1,
    syncLimits: { ...DEFAULT_SYNC_LIMITS },
    accountLinkedNotes: DEFAULT_ACCOUNT_LINKED_NOTES,
    batchMaxWaiting: DEFAULT_BATCH_MAX_WAITING,
    conversion: false,
  }
}

/** @param {string} s */
const nfc = (s) => s.normalize('NFC')

/**
 * 내보내기에서 파일·폴더 이름으로 쓸 수 없는 것을 고친다 (docs api/rules.md "내보내기" 1~4번). 겹침(5번)은 부르는 쪽이 본다
 * @param {string} name
 */
export function exportName(name) {
  // eslint-disable-next-line no-control-regex
  let n = name.replace(/[/\\:*?"<>|\u0000-\u001f\u007f]/g, '_')
  n = n.replace(/[. ]+$/, '')
  if (n === '') n = '_'
  const stem = n.split('.')[0] ?? n
  if (/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i.test(stem)) n = `_${n}`
  return n
}

/**
 * 같은 폴더 안에서 이름이 겹치면(대소문자만 달라도) 뒤에 ` (1)`부터 번호를 붙인다
 * @param {Set<string>} taken 소문자로 둔 이미 쓴 이름 @param {string} name @param {string} [ext]
 */
function uniqueName(taken, name, ext = '') {
  let candidate = name
  for (let i = 1; taken.has(`${candidate}${ext}`.toLowerCase()); i++) candidate = `${name} (${i})`
  taken.add(`${candidate}${ext}`.toLowerCase())
  return `${candidate}${ext}`
}

/**
 * 경로에 쓸 수 없는 글자: C0·C1 제어 문자, 줄·문단 구분자, 짝 없는 서로게이트, 형식 문자(U+200C·U+200D는 받는다)
 */
const FORBIDDEN = /[\p{Cc}\p{Cs}\u2028\u2029]|(?![\u200c\u200d])\p{Cf}/u

/**
 * 경로 형식 검사 (docs NoteLinkSyncFile.path). 문제가 없으면 null, 있으면 reason
 * @param {unknown} path @param {number} maxFolderDepth
 */
function pathProblem(path, maxFolderDepth) {
  if (typeof path !== 'string') return 'invalid'
  const p = nfc(path)
  if ([...p].length > PATH_MAX) return 'too_long'
  if (FORBIDDEN.test(p) || p.includes('\\')) return 'invalid'
  if (p.startsWith('/') || p.endsWith('/')) return 'invalid'
  const segments = p.split('/')
  if (segments.some((s) => s === '' || s === '.' || s === '..')) return 'invalid'
  if (segments.some((s) => [...s].length > SEGMENT_MAX)) return 'too_long'
  if (segments.length - 1 > maxFolderDepth) return 'too_deep'
  return null
}

/** 본문을 글로 저장할 수 있는지. U+0000이나 짝 없는 서로게이트가 있으면 false (UTF-16 파일을 UTF-8로 읽은 경우) @param {string} body */
function storable(body) {
  // eslint-disable-next-line no-control-regex
  return !/[\u0000\p{Cs}]/u.test(body)
}

/**
 * @param {{
 *   notes: Map<string, NoteLike>,
 *   topics: Map<string, TopicLike>,
 *   notesIn: (topicId: string | null) => NoteLike[],
 *   childrenOf: (parentId: string | null) => TopicLike[],
 *   createTopic: (input: unknown) => { id: string },
 *   deleteTopic: (id: string) => void,
 *   deleteNote: (id: string) => void,
 *   analysis: ReturnType<typeof import('./fakeAnalysis.mjs').createAnalysisQueue>,
 *   rootTopicId: (noteId: string) => string,
 *   now: () => string,
 *   aiOff: boolean,
 * }} deps
 * @param {ConnectionsConfig} config
 */
export function createConnections(deps, config) {
  const { notes, topics, notesIn, childrenOf, analysis, now } = deps
  const limits = config.syncLimits

  /** @type {Map<string, External>} */
  const external = new Map()
  /** 예시 노트 id와, 넣기가 만든 주제 id */
  const exampleNotes = new Set()
  const exampleTopics = new Set()
  /** @type {Map<string, Link>} */
  const links = new Map()
  /** 노트 → 마지막으로 분석된 version (지금 version과 같으면 분석된 노트다) @type {Map<string, number>} */
  const analyzed = new Map()
  /** 최상위 주제(미분류는 none) → 가장 최근에 분석이 끝난 시각 (ms) @type {Map<string, number>} */
  const lastAnalyzedAt = new Map()
  /** 일괄 접수 대기열 @type {{ noteId: string, seq: number }[]} */
  let queue = []
  let seq = 0
  /** 일괄 작업이 차례로 고른 노트 (테스트가 순서를 본다) @type {string[]} */
  const picked = []
  /** 일괄 작업으로 분석 중인 노트 @type {string | null} */
  let current = null

  const homeOn = () => config.home?.on() === true
  const folderOn = () => config.folder?.on() === true

  // --- 노트의 출처·읽기 전용 ---

  /** 노트 응답·목록에 붙는 선택 필드. 직접 쓴 노트(예시 아님)는 빈 객체라 응답이 그대로다 @param {string} noteId */
  function extras(noteId) {
    const x = external.get(noteId)
    return {
      ...(x && {
        source: 'folder',
        ...(x.linkId !== null && { linkId: x.linkId }),
        externalPath: x.path,
        readOnly: true,
        ...(x.missing && { externalMissing: true }),
      }),
      ...(exampleNotes.has(noteId) && { example: true }),
    }
  }

  const isReadOnly = (/** @type {string} */ noteId) => external.has(noteId)

  /** @param {string} noteId */
  function readOnlyError(noteId) {
    return isReadOnly(noteId)
      ? new HttpError(
          409,
          'NOTE_READ_ONLY',
          '연결한 노트는 여기서 고칠 수 없습니다. 원래 쓰던 곳에서 고친 뒤 다시 연결하세요.',
        )
      : null
  }

  // --- 분석 진행 현황과 일괄 접수 ---

  /** @param {NoteLike} note */
  const excluded = (note) =>
    note.body.trim() === '' || [...note.body].length > limits.maxAnalyzableChars

  /** 끝난 분석을 기록한다 (지금 version을 본 성공한 작업) @param {NoteLike} note */
  function observe(note) {
    const job = analysis.latestJob(note.id)
    if (job?.status === 'succeeded' && job.noteVersion === note.version)
      analyzed.set(note.id, note.version)
  }

  /** @param {NoteLike} note @returns {'analyzed' | 'running' | 'waiting' | 'failed' | 'excluded' | null} */
  function stateOf(note) {
    observe(note)
    if (analyzed.get(note.id) === note.version) return 'analyzed'
    // 분석 대상이 아닌 노트에는 실제 서버가 작업을 만들지 않는다. 가짜 서버는 저장할 때 만들어 버리므로 여기서 먼저 가른다
    if (excluded(note)) return 'excluded'
    const job = analysis.latestJob(note.id)
    if (current === note.id || job?.status === 'running') return 'running'
    if (queue.some((q) => q.noteId === note.id) || job?.status === 'pending') return 'waiting'
    if (job?.status === 'failed' && job.noteVersion === note.version) return 'failed'
    return null
  }

  function progress() {
    const count = {
      noteCount: 0,
      analyzedCount: 0,
      runningCount: 0,
      waitingCount: 0,
      failedCount: 0,
      excludedCount: 0,
    }
    for (const note of notes.values()) {
      count.noteCount++
      const state = stateOf(note)
      if (state) count[`${state}Count`]++
    }
    return count
  }

  /** 일괄 작업이 고를 노트 순서: 앞에 올 노트일수록 작다 (docs "일괄 분석 접수와 분석 순서" 1~4번) */
  function pickNext() {
    /** @param {string} noteId */
    const root = (noteId) => deps.rootTopicId(noteId)
    const analyzedIds = [...analyzed.entries()]
      .filter(([id, version]) => notes.get(id)?.version === version)
      .map(([id]) => id)
    /** @param {{ noteId: string, seq: number }} entry */
    const keyOf = (entry) => {
      const note = /** @type {NoteLike} */ (notes.get(entry.noteId))
      const topic = root(note.id)
      const sameTopic = analyzedIds.filter((id) => root(id) === topic).length
      const otherTopic = analyzedIds.length - sameTopic
      const modified = external.get(note.id)?.modifiedAt ?? note.updatedAt
      return {
        otherTopic: otherTopic > 0,
        sameTopic,
        last: lastAnalyzedAt.get(topic) ?? 0,
        modified,
      }
    }
    const keyed = queue.map((entry) => ({ entry, key: keyOf(entry) }))
    keyed.sort(
      (a, b) =>
        Number(b.key.otherTopic) - Number(a.key.otherTopic) ||
        a.key.sameTopic - b.key.sameTopic ||
        a.key.last - b.key.last ||
        b.key.modified.localeCompare(a.key.modified) ||
        a.entry.seq - b.entry.seq,
    )
    return keyed[0]?.entry
  }

  /** 한 번에 하나씩 분석한다 (worker 동시 처리 수 1) */
  function pump() {
    if (current !== null) return
    const next = pickNext()
    if (!next) return
    queue = queue.filter((q) => q !== next)
    picked.push(next.noteId)
    const note = notes.get(next.noteId)
    if (!note) return pump()
    current = note.id
    analysis.request(note)
    const poll = () => {
      const job = analysis.latestJob(note.id)
      const live = notes.has(note.id) && (job?.status === 'pending' || job?.status === 'running')
      if (live) {
        setTimeout(poll, 5).unref?.()
        return
      }
      const now = notes.get(note.id)
      if (now) {
        observe(now)
        if (job?.status === 'succeeded') lastAnalyzedAt.set(deps.rootTopicId(note.id), Date.now())
      }
      current = null
      pump()
    }
    setTimeout(poll, 5).unref?.()
  }

  /** 대기 중인 일괄 작업의 노트를 직접 요청하면 단건으로 올린다 (대기열에서 뺀다) @param {string} noteId */
  function promote(noteId) {
    queue = queue.filter((q) => q.noteId !== noteId)
  }

  /** @param {unknown} body */
  function batch(body) {
    const input = body === undefined ? {} : asObject(body)
    /** @type {string[] | undefined} */
    let ids
    if (input.noteIds !== undefined) {
      const raw = input.noteIds
      if (!Array.isArray(raw) || raw.length < 1 || raw.length > BATCH_IDS_MAX)
        throw invalid('noteIds', 'invalid', `noteIds는 1개에서 ${BATCH_IDS_MAX}개입니다.`)
      if (raw.some((id) => typeof id !== 'string' || !UUID_RE.test(id)))
        throw invalid('noteIds', 'invalid', 'noteIds에 올바르지 않은 id가 있습니다.')
      if (new Set(raw).size !== raw.length)
        throw invalid('noteIds', 'duplicate', 'noteIds에 같은 id가 있습니다.')
      ids = /** @type {string[]} */ (raw)
      // 남의 노트는 없는 것과 같다
      if (ids.some((id) => !notes.has(id))) throw notFound()
    }
    if (deps.aiOff)
      throw new HttpError(503, 'AI_UNAVAILABLE', 'AI 분석은 아직 사용할 수 없습니다.', {
        reason: 'NOT_DEPLOYED',
      })
    const targets = ids
      ? ids.map((id) => /** @type {NoteLike} */ (notes.get(id)))
      : [...notes.values()]
    // 빈 본문·50,000자 초과·이미 분석됨·이미 대기·진행 중인 노트는 넘어간다 (실패한 노트는 다시 대상이다)
    const eligible = targets.filter((note) => {
      const state = stateOf(note)
      return state === null || state === 'failed'
    })
    // 계정의 일괄 작업 대기 상한: 자리가 모자라면 최근에 고친 노트부터 받고 나머지는 넘어간다 (accepted에 세지 않는다)
    // 끝났지만 아직 다음 노트로 넘어가지 않은 작업(current)은 세지 않는다
    const currentNote = current === null ? undefined : notes.get(current)
    const running = currentNote && stateOf(currentNote) === 'running' ? 1 : 0
    const room = Math.max(0, config.batchMaxWaiting - queue.length - running)
    const modified = (/** @type {NoteLike} */ note) =>
      external.get(note.id)?.modifiedAt ?? note.updatedAt
    const chosen =
      eligible.length <= room
        ? eligible
        : [...eligible].sort((a, b) => modified(b).localeCompare(modified(a))).slice(0, room)
    for (const note of chosen) queue.push({ noteId: note.id, seq: seq++ })
    const accepted = chosen.length
    pump()
    return { accepted, progress: progress() }
  }

  // --- 예시 노트 ---

  /** 이번 요청이 노트를 하나라도 넣었을 때만 201이다. 모두 같은 제목과 겹쳐 하나도 넣지 못하면 200, noteCount 0 */
  function installExamples() {
    if (exampleNotes.size > 0) return { status: 200, body: { noteCount: exampleNotes.size } }
    for (const set of EXAMPLE_NOTE_SETS) {
      let topicId = childrenOf(null).find((t) => t.name === set.topic)?.id
      if (!topicId) {
        topicId = deps.createTopic({ name: set.topic }).id
        exampleTopics.add(topicId)
      }
      for (const example of set.notes) {
        // 같은 주제에 같은 제목의 노트가 있으면 넣지 않는다 (덮어쓰지 않는다)
        if (notesIn(topicId).some((n) => n.title === example.title)) continue
        const at = now()
        /** @type {NoteLike} */
        const note = {
          id: randomUUID(),
          topicId,
          title: example.title,
          body: example.body,
          version: 0,
          createdAt: at,
          updatedAt: at,
        }
        notes.set(note.id, note)
        exampleNotes.add(note.id)
      }
    }
    return { status: exampleNotes.size > 0 ? 201 : 200, body: { noteCount: exampleNotes.size } }
  }

  function deleteExamples() {
    for (const id of [...exampleNotes]) deps.deleteNote(id)
    // 넣기가 만든 주제는 노트와 하위 주제가 없을 때만 함께 지운다
    for (const id of [...exampleTopics]) {
      if (!topics.has(id)) exampleTopics.delete(id)
      else if (notesIn(id).length === 0 && childrenOf(id).length === 0) {
        deps.deleteTopic(id)
        exampleTopics.delete(id)
      }
    }
  }

  // --- 폴더 연결 ---

  /** @param {Link} link */
  function linkView(link) {
    const mine = [...external.values()].filter((x) => x.linkId === link.id)
    return {
      id: link.id,
      kind: link.kind,
      name: link.name,
      noteCount: mine.length,
      missingCount: mine.filter((x) => x.missing).length,
      createdAt: link.createdAt,
      lastSyncedAt: link.lastSyncedAt,
    }
  }

  /** @param {string} id */
  function linkOr404(id) {
    const link = links.get(id)
    if (!link) throw notFound()
    return link
  }

  /** @param {Link} link @param {string} syncId */
  function assertSync(link, syncId) {
    if (link.syncId === null || link.syncId !== syncId)
      throw new HttpError(
        409,
        'NOTE_LINK_SYNC_CONFLICT',
        '진행 중인 동기화가 아닙니다. 연결을 다시 시작하세요.',
      )
  }

  /** @param {unknown} body */
  function createLink(body) {
    const input = asObject(body)
    if (input.kind !== 'folder') throw invalid('kind', 'invalid', 'kind는 folder입니다.')
    if (typeof input.name !== 'string') throw invalid('name', 'invalid', '이름이 필요합니다.')
    const name = nfc(input.name).trim()
    if (!name) throw invalid('name', 'empty', '이름을 입력하세요.')
    if ([...name].length > LINK_NAME_MAX)
      throw invalid('name', 'too_long', `이름은 ${LINK_NAME_MAX}자까지 쓸 수 있습니다.`)
    if (links.size >= LINK_LIMIT)
      throw new HttpError(
        409,
        'NOTE_LINK_LIMIT_EXCEEDED',
        `연결은 ${LINK_LIMIT}개까지 만들 수 있습니다.`,
      )
    /** @type {Link} */
    const link = {
      id: randomUUID(),
      kind: 'folder',
      name,
      createdAt: now(),
      lastSyncedAt: null,
      syncId: null,
      seen: new Set(),
    }
    links.set(link.id, link)
    return linkView(link)
  }

  /** @param {string} linkId @param {string | null} notesParam */
  function deleteLink(linkId, notesParam) {
    if (notesParam !== 'keep' && notesParam !== 'delete')
      throw invalid('notes', 'invalid', 'notes는 keep 또는 delete입니다.')
    linkOr404(linkId)
    const mine = [...external.entries()].filter(([, x]) => x.linkId === linkId)
    for (const [noteId, x] of mine) {
      if (notesParam === 'delete') deps.deleteNote(noteId)
      else x.linkId = null
    }
    links.delete(linkId)
  }

  /** @param {string} linkId */
  function startSync(linkId) {
    const link = linkOr404(linkId)
    link.syncId = randomUUID()
    link.seen = new Set()
    return { id: link.syncId, linkId, startedAt: now(), limits: { ...limits } }
  }

  /** 폴더 이름으로 주제를 찾고 없으면 만든다 @param {string | null} parentId @param {string} name */
  function ensureTopic(parentId, name) {
    return (
      childrenOf(parentId).find((t) => t.name === name)?.id ??
      deps.createTopic({ name, parentId }).id
    )
  }

  /**
   * 같은 주제에 같은 제목이 있으면 ` (1)`부터 비어 있는 번호를 붙인다 (99까지). 자리가 없으면 null
   * @param {string | null} topicId @param {string} title
   */
  function freeTitle(topicId, title) {
    const taken = new Set(notesIn(topicId).map((n) => n.title))
    if (!taken.has(title)) return title
    for (let i = 1; i <= 99; i++) {
      const candidate = `${title} (${i})`
      if (!taken.has(candidate) && [...candidate].length <= TITLE_MAX) return candidate
    }
    return null
  }

  /**
   * 파일 하나를 건너뛸 이유. 없으면 null
   * @param {string[]} segments 정규화한 경로 조각
   * @returns {'unsupported_type' | 'hidden' | 'invalid_name' | null}
   */
  function skipReason(segments) {
    if (segments.some((s) => s.startsWith('.'))) return 'hidden'
    const file = /** @type {string} */ (segments[segments.length - 1])
    const dot = file.lastIndexOf('.')
    const ext = dot < 0 ? '' : file.slice(dot).toLowerCase()
    if (!SUPPORTED_EXT.includes(ext)) return 'unsupported_type'
    const stem = nfc(file.slice(0, dot)).trim()
    if (!stem || [...stem].length > TITLE_MAX) return 'invalid_name'
    for (const folder of segments.slice(0, -1)) {
      const name = nfc(folder).trim()
      if (!name || [...name].length > TOPIC_NAME_MAX) return 'invalid_name'
    }
    return null
  }

  /** 이 경로들의 노트를 만들 때 새로 생길 주제 수 (같은 부모의 같은 이름 주제는 그대로 쓴다) @param {string[]} paths */
  function countNewTopics(paths) {
    /** 새로 생길 폴더 경로 */
    const fresh = new Set()
    for (const path of paths) {
      /** @type {string | null} */
      let parentId = null
      let missing = false
      let key = ''
      for (const folder of path.split('/').slice(0, -1)) {
        const name = nfc(folder).trim()
        key += `/${name}`
        if (!missing) {
          /** @type {TopicLike | undefined} */
          const found = childrenOf(parentId).find((t) => t.name === name)
          if (found) {
            parentId = found.id
            continue
          }
          // 없는 주제 아래는 모두 새 주제다
          missing = true
        }
        fresh.add(key)
      }
    }
    return fresh.size
  }

  /** @param {string} linkId @returns {Map<string, string>} 경로 → 노트 id */
  function notesOfLink(linkId) {
    return new Map(
      [...external.entries()].filter(([, x]) => x.linkId === linkId).map(([id, x]) => [x.path, id]),
    )
  }

  /** @param {string} linkId @param {string} syncId @param {unknown} body */
  function sendFiles(linkId, syncId, body) {
    const link = linkOr404(linkId)
    assertSync(link, syncId)
    const input = asObject(body)
    const files = input.files
    if (!Array.isArray(files) || files.length === 0)
      throw invalid('files', 'invalid', 'files가 필요합니다.')
    if (
      files.length > limits.maxFilesPerRequest ||
      Buffer.byteLength(JSON.stringify(body)) > limits.maxRequestBytes
    )
      throw new HttpError(413, 'UPLOAD_LIMIT_EXCEEDED', '한 번에 보낼 수 있는 크기를 넘었습니다.')

    // 형식 검사: 하나라도 틀리면 요청 전체를 반영하지 않는다
    /** @type {{ path: string, modifiedAt: string, sha256: string, body: string | undefined }[]} */
    const parsed = []
    const seenPaths = new Set()
    files.forEach((raw, i) => {
      const field = `files[${i}]`
      if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
        throw invalid(field, 'invalid', '파일 정보가 올바르지 않습니다.')
      const file = /** @type {Record<string, unknown>} */ (raw)
      const problem = pathProblem(file.path, limits.maxFolderDepth)
      if (problem) throw invalid(`${field}.path`, problem, '경로가 올바르지 않습니다.')
      const path = nfc(/** @type {string} */ (file.path))
      if (seenPaths.has(path))
        throw invalid(`${field}.path`, 'duplicate', '한 요청에 같은 경로가 있습니다.')
      seenPaths.add(path)
      if (typeof file.modifiedAt !== 'string' || Number.isNaN(Date.parse(file.modifiedAt)))
        throw invalid(`${field}.modifiedAt`, 'invalid', '수정 시각이 올바르지 않습니다.')
      if (typeof file.sha256 !== 'string' || !SHA_RE.test(file.sha256))
        throw invalid(`${field}.sha256`, 'invalid', '해시가 올바르지 않습니다.')
      if (file.body !== undefined && typeof file.body !== 'string')
        throw invalid(`${field}.body`, 'invalid', '본문이 올바르지 않습니다.')
      parsed.push({
        path,
        modifiedAt: file.modifiedAt,
        sha256: file.sha256.toLowerCase(),
        body: file.body === undefined ? undefined : nfc(file.body),
      })
    })

    // 노트·주제 수 한도: 새 노트나 새 주제를 만들면 넘게 되는 요청은 하나도 반영하지 않는다
    const byPath = notesOfLink(linkId)
    const creating = parsed.filter(
      (f) =>
        !byPath.has(f.path) &&
        skipReason(f.path.split('/')) === null &&
        f.body !== undefined &&
        storable(f.body) &&
        [...f.body].length <= limits.maxBodyChars,
    )
    if (byPath.size + creating.length > limits.maxNotes)
      throw new HttpError(
        413,
        'UPLOAD_LIMIT_EXCEEDED',
        '연결 하나에 넣을 수 있는 노트 수를 넘었습니다.',
      )
    // 연결을 끊고 남긴 노트도 센다
    if (external.size + creating.length > config.accountLinkedNotes)
      throw new HttpError(
        413,
        'UPLOAD_LIMIT_EXCEEDED',
        '연결한 폴더에서 넣을 수 있는 노트 수를 넘었습니다.',
      )
    const newTopics = countNewTopics(creating.map((f) => f.path))
    if (newTopics > limits.maxNewTopicsPerRequest)
      throw new HttpError(
        413,
        'UPLOAD_LIMIT_EXCEEDED',
        '한 번에 만들 수 있는 주제 수를 넘었습니다. 파일을 나눠 보내세요.',
      )
    if (newTopics > 0 && topics.size + newTopics > limits.maxTopics)
      throw new HttpError(413, 'UPLOAD_LIMIT_EXCEEDED', '계정에 만들 수 있는 주제 수를 넘었습니다.')

    return {
      results: parsed.map((f) => applyFile(link, byPath, f)),
    }
  }

  /**
   * @param {Link} link @param {Map<string, string>} byPath
   * @param {{ path: string, modifiedAt: string, sha256: string, body: string | undefined }} f
   */
  function applyFile(link, byPath, f) {
    // 본 경로로 친다 (needs_body·skipped도). 사라졌던 파일이 다시 오면 표시를 바로 푼다
    link.seen.add(f.path)
    const existingId = byPath.get(f.path)
    const existing = existingId ? external.get(existingId) : undefined
    if (existing) existing.missing = false

    const segments = f.path.split('/')
    const reason = skipReason(segments)
    if (reason) return { path: f.path, status: 'skipped', reason }

    if (existingId && existing) {
      if (existing.sha256 === f.sha256) {
        existing.modifiedAt = f.modifiedAt
        return { path: f.path, status: 'unchanged', noteId: existingId }
      }
      if (f.body === undefined) return { path: f.path, status: 'needs_body', noteId: existingId }
      // 글로 저장할 수 없는 본문은 그 파일만 넘긴다
      if (!storable(f.body))
        return { path: f.path, status: 'skipped', reason: 'unsupported_type', noteId: existingId }
      if ([...f.body].length > limits.maxBodyChars)
        return { path: f.path, status: 'skipped', reason: 'too_large', noteId: existingId }
      const note = /** @type {NoteLike} */ (notes.get(existingId))
      // 연결된 노트의 본문은 동기화만 바꾼다. 분석 작업은 만들지 않는다 (앱이 일괄 접수를 보낸다)
      Object.assign(note, { body: f.body, version: note.version + 1, updatedAt: now() })
      existing.sha256 = f.sha256
      existing.modifiedAt = f.modifiedAt
      return {
        path: f.path,
        status: 'updated',
        noteId: existingId,
        ...(excludedBody(f.body) && { tooLongToAnalyze: true }),
      }
    }

    if (f.body === undefined) return { path: f.path, status: 'needs_body' }
    if (!storable(f.body)) return { path: f.path, status: 'skipped', reason: 'unsupported_type' }
    if ([...f.body].length > limits.maxBodyChars)
      return { path: f.path, status: 'skipped', reason: 'too_large' }

    // 하위 폴더가 주제가 된다: 바로 아래 폴더는 최상위 주제, 더 깊은 폴더는 하위 주제, 바로 아래 파일은 미분류
    /** @type {string | null} */
    let topicId = null
    for (const folder of segments.slice(0, -1)) topicId = ensureTopic(topicId, nfc(folder).trim())
    const file = /** @type {string} */ (segments[segments.length - 1])
    const stem = nfc(file.slice(0, file.lastIndexOf('.'))).trim()
    const title = freeTitle(topicId, stem)
    if (title === null) return { path: f.path, status: 'skipped', reason: 'title_conflict' }
    const at = now()
    /** @type {NoteLike} */
    const note = {
      id: randomUUID(),
      topicId,
      title,
      body: f.body,
      version: 0,
      createdAt: at,
      updatedAt: at,
    }
    notes.set(note.id, note)
    external.set(note.id, {
      linkId: link.id,
      path: f.path,
      sha256: f.sha256,
      modifiedAt: f.modifiedAt,
      missing: false,
    })
    byPath.set(f.path, note.id)
    return {
      path: f.path,
      status: 'created',
      noteId: note.id,
      ...(excludedBody(f.body) && { tooLongToAnalyze: true }),
    }
  }

  /** @param {string} body */
  const excludedBody = (body) => [...body].length > limits.maxAnalyzableChars

  /** @param {string} linkId @param {string} syncId */
  function finishSync(linkId, syncId) {
    const link = linkOr404(linkId)
    assertSync(link, syncId)
    // 이번 동기화에서 경로가 한 번도 오지 않은 노트에 사라짐 표시를 붙인다 (노트·분석 결과·답은 지우지 않는다)
    for (const x of external.values()) {
      if (x.linkId === link.id && !link.seen.has(x.path)) x.missing = true
    }
    link.syncId = null
    link.lastSyncedAt = now()
    return linkView(link)
  }

  // --- 내보내기 ---

  /** @param {string | null} includeLinked */
  function exportZip(includeLinked) {
    if (includeLinked !== null && includeLinked !== 'true' && includeLinked !== 'false')
      throw invalid('includeLinked', 'invalid', 'includeLinked는 true 또는 false입니다.')
    const withLinked = includeLinked === 'true'
    /** @type {{ path: string, data: string }[]} */
    const entries = []
    /** @param {string} prefix @param {string | null} topicId */
    const addNotes = (prefix, topicId) => {
      const taken = new Set()
      const list = notesIn(topicId)
        .filter((n) => withLinked || !external.has(n.id))
        .sort((a, b) => a.title.localeCompare(b.title, 'ko'))
      for (const note of list)
        entries.push({
          path: prefix + uniqueName(taken, exportName(note.title), '.md'),
          data: note.body,
        })
    }
    /** @param {string} prefix @param {string | null} parentId */
    const addTopics = (prefix, parentId) => {
      const taken = new Set()
      for (const topic of childrenOf(parentId)) {
        const folder = `${prefix}${uniqueName(taken, exportName(topic.name))}/`
        addNotes(folder, topic.id)
        addTopics(folder, topic.id)
      }
    }
    addNotes('', null)
    addTopics('', null)
    const day = now().slice(0, 10).replaceAll('-', '')
    return {
      status: 200,
      raw: {
        contentType: 'application/zip',
        body: buildZip(entries),
        headers: {
          'Content-Disposition': `attachment; filename="capstone-notes-${day}.zip"`,
          'Cache-Control': 'no-store',
          'Access-Control-Expose-Headers': 'Content-Disposition',
        },
      },
    }
  }

  /** 탈퇴 확인 문구 검사 @param {unknown} body */
  function checkDeleteConfirm(body) {
    const input = body === undefined ? {} : asObject(body)
    const confirm = typeof input.confirm === 'string' ? nfc(input.confirm).trim() : ''
    if (confirm !== DELETE_CONFIRM)
      throw invalid('confirm', 'invalid', '확인 문구를 정확히 입력하세요.')
  }

  // --- 추천 ---

  /** 노트별 카드 장수. connections_home이 꺼져 있으면 null (지금처럼 5장·최신순) */
  const cardLimit = () => (homeOn() ? config.noteCardLimit : null)

  return {
    noteView: (/** @type {NoteLike} */ note) => ({
      ...note,
      ...extras(note.id),
      ...(external.has(note.id) && {
        externalModifiedAt: /** @type {External} */ (external.get(note.id)).modifiedAt,
      }),
    }),
    /** 목록의 선택 필드 (externalModifiedAt은 Note에만 있다) @param {string} noteId */
    summaryExtras: extras,
    readOnlyError,
    promote,
    cardLimit,
    config,

    /** 노트를 지울 때 (직접 지우기·예시 지우기·연결 끊기 모두) @param {string} noteId */
    noteDeleted(noteId) {
      external.delete(noteId)
      exampleNotes.delete(noteId)
      analyzed.delete(noteId)
      queue = queue.filter((q) => q.noteId !== noteId)
    },

    /** 탈퇴: 연결·예시·분석 기록을 모두 잊는다 */
    reset() {
      external.clear()
      exampleNotes.clear()
      exampleTopics.clear()
      links.clear()
      analyzed.clear()
      lastAnalyzedAt.clear()
      queue = []
      current = null
    },

    checkDeleteConfirm,

    /**
     * 새 경로를 처리한다. 이 파일이 맡지 않는 경로면 undefined
     * @param {{ method: string, parts: string[], params: URLSearchParams, body: unknown }} req
     * @returns {Reply | undefined}
     */
    route({ method, parts, params, body }) {
      const [resource, id, sub, action, ...rest] = parts // 동기화의 files·finish는 routeSync가 받는다
      if (rest.length) return undefined

      if (resource === 'analysis' && id === 'progress' && !sub && method === 'GET') {
        // 두 플래그가 모두 꺼져 있으면 404
        if (!homeOn() && !folderOn()) throw notFound()
        return { status: 200, body: progress() }
      }
      if (resource === 'analysis' && id === 'batch' && !sub && method === 'POST') {
        if (!homeOn() && !folderOn()) throw notFound()
        return { status: 202, body: batch(body) }
      }

      if (resource === 'example-notes' && !id) {
        if (method === 'POST') {
          if (!homeOn()) throw notFound()
          return installExamples()
        }
        if (method === 'DELETE') return (deleteExamples(), { status: 204 })
        return undefined
      }

      if (resource === 'note-links') {
        if (!id) {
          if (method === 'GET')
            return { status: 200, body: { links: [...links.values()].map(linkView) } }
          if (method === 'POST') {
            if (!folderOn()) throw notFound()
            return { status: 201, body: createLink(body) }
          }
          return undefined
        }
        if (!sub && method === 'DELETE')
          return (deleteLink(id, params.get('notes')), { status: 204 })
        if (sub === 'syncs' && !action && method === 'POST') {
          if (!folderOn()) throw notFound()
          return { status: 201, body: startSync(id) }
        }
        return undefined
      }

      if (resource === 'account' && id === 'export' && !sub && method === 'GET')
        return exportZip(params.get('includeLinked'))

      return undefined
    },

    /**
     * /note-links/{linkId}/syncs/{syncId}/files·finish (경로 조각이 많아 따로 받는다)
     * @param {{ method: string, parts: string[], body: unknown }} req
     * @returns {Reply | undefined}
     */
    routeSync({ method, parts, body }) {
      const [resource, linkId, syncs, syncId, last, ...rest] = parts
      if (resource !== 'note-links' || syncs !== 'syncs' || !linkId || !syncId || rest.length)
        return undefined
      if (method !== 'POST') return undefined
      if (last !== 'files' && last !== 'finish') return undefined
      if (!folderOn()) throw notFound()
      return last === 'files'
        ? { status: 200, body: sendFiles(linkId, syncId, body) }
        : { status: 200, body: finishSync(linkId, syncId) }
    },

    /** 테스트가 보는 값: 일괄 작업이 고른 노트의 순서 */
    pickedOrder: () => [...picked],
  }
}

/** @param {unknown} body */
function asObject(body) {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new HttpError(400, 'VALIDATION_FAILED', '요청 본문이 JSON 객체가 아닙니다.')
  }
  return /** @type {Record<string, unknown>} */ (body)
}

/** 해시 (변환의 markdownSha256에 쓴다) @param {string} text */
export const sha256Hex = (text) => createHash('sha256').update(text).digest('hex')
