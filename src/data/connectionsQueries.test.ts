import { MutationObserver, QueryClient, QueryObserver } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ApiError,
  getAccessToken,
  getAnalysisProgress,
  installExampleNotes,
  requestAnalysisBatch,
  setSession,
  type AnalysisProgress,
  type Features,
  type NoteLink,
} from '../api'
import {
  afterAccountDeleted,
  afterNoteLinkDeleted,
  afterNoteLinkSyncFinished,
  analysisProgressOptions,
  analysisRatio,
  canImportFiles,
  installExampleNotesOptions,
  keys,
  requestAnalysisBatchOptions,
} from './queries'

vi.mock('../api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api')>()),
  getAnalysisProgress: vi.fn(),
  requestAnalysisBatch: vi.fn(),
  installExampleNotes: vi.fn(),
}))

const progress = vi.mocked(getAnalysisProgress)
const batch = vi.mocked(requestAnalysisBatch)
const install = vi.mocked(installExampleNotes)

const OFF: Features = {
  graphV2Enabled: false,
  graphV2StarfieldEnabled: false,
  graphV2SandEnabled: false,
}
const HOME: Features = { ...OFF, connectionsHomeEnabled: true }

const done: AnalysisProgress = {
  noteCount: 5,
  analyzedCount: 3,
  runningCount: 0,
  waitingCount: 0,
  failedCount: 1,
  excludedCount: 1,
}
const busy: AnalysisProgress = { ...done, runningCount: 1, analyzedCount: 2 }

let qc: QueryClient
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
})
afterEach(() => {
  vi.clearAllMocks()
  setSession(null)
})

const stale = (key: readonly unknown[]) => qc.getQueryState(key)?.isInvalidated

describe('분석 진행 현황', () => {
  it('두 플래그가 모두 꺼져 있으면 요청하지 않는다 (404를 피한다)', async () => {
    const observer = new QueryObserver(qc, analysisProgressOptions(OFF))
    const unsubscribe = observer.subscribe(() => {})
    await new Promise((r) => setTimeout(r, 10))
    expect(progress).not.toHaveBeenCalled()
    unsubscribe()
  })

  it('둘 중 하나가 켜져 있으면 요청해 값을 둔다', async () => {
    progress.mockResolvedValue(done)
    await qc.fetchQuery({ ...analysisProgressOptions(HOME), queryKey: keys.analysisProgress })
    expect(qc.getQueryData(keys.analysisProgress)).toEqual(done)
  })

  it('대기·진행 중인 노트가 있는 동안에만 다시 받는다', () => {
    const { refetchInterval } = analysisProgressOptions(HOME)
    const at = (data: AnalysisProgress | undefined) => refetchInterval({ state: { data } })
    expect(at(undefined)).toBe(false)
    expect(at(done)).toBe(false)
    expect(at(busy)).toBeGreaterThan(0)
    expect(at({ ...done, waitingCount: 2 })).toBeGreaterThan(0)
  })

  it('화면 비율은 분석된 수 / (전체 - 분석 대상이 아닌 수)다', () => {
    expect(analysisRatio(done)).toEqual({ done: 3, total: 4 })
    expect(analysisRatio({ ...done, noteCount: 0, excludedCount: 0, analyzedCount: 0 })).toEqual({
      done: 0,
      total: 0,
    })
  })
})

describe('일괄 접수와 예시 노트', () => {
  it('접수가 끝나면 돌려준 진행 현황을 바로 캐시에 넣는다', async () => {
    batch.mockResolvedValue({ accepted: 2, progress: busy })
    await new MutationObserver(qc, requestAnalysisBatchOptions(qc)).mutate(['n1'])
    expect(batch).toHaveBeenCalledWith(['n1'])
    expect(qc.getQueryData(keys.analysisProgress)).toEqual(busy)
  })

  it('접수가 404면 기능 플래그를 다시 받는다 (그 사이 꺼졌을 수 있다)', async () => {
    qc.setQueryData(keys.features, HOME)
    batch.mockRejectedValue(new ApiError('NOT_FOUND', '없음', 404))
    await new MutationObserver(qc, requestAnalysisBatchOptions(qc))
      .mutate(undefined)
      .catch(() => {})
    expect(stale(keys.features)).toBe(true)
  })

  it('예시 노트를 넣으면 주제·노트·진행 현황·추천을 다시 받는다', async () => {
    qc.setQueryData(keys.topics, { topics: [], unassignedNoteCount: 0 })
    qc.setQueryData(keys.noteLists, [])
    qc.setQueryData(keys.analysisProgress, done)
    qc.setQueryData(keys.openRecommendations, { recommendations: [] })
    install.mockResolvedValue({ noteCount: 6 })
    await new MutationObserver(qc, installExampleNotesOptions(qc)).mutate()
    for (const key of [
      keys.topics,
      keys.noteLists,
      keys.analysisProgress,
      keys.openRecommendations,
    ])
      expect(stale(key)).toBe(true)
  })
})

describe('연결과 탈퇴', () => {
  const link: NoteLink = {
    id: 'l1',
    kind: 'folder',
    name: '강의',
    noteCount: 3,
    missingCount: 0,
    createdAt: '2026-12-01T00:00:00Z',
    lastSyncedAt: '2026-12-02T00:00:00Z',
  }

  it('동기화를 끝내면 연결을 갱신하고 노트·주제·진행 현황을 다시 받는다', () => {
    qc.setQueryData<NoteLink[]>(keys.noteLinks, [{ ...link, noteCount: 0, lastSyncedAt: null }])
    qc.setQueryData(keys.topics, { topics: [], unassignedNoteCount: 0 })
    qc.setQueryData(keys.analysisProgress, done)
    afterNoteLinkSyncFinished(qc, link)
    expect(qc.getQueryData<NoteLink[]>(keys.noteLinks)).toEqual([link])
    expect(stale(keys.topics)).toBe(true)
    expect(stale(keys.analysisProgress)).toBe(true)
  })

  it('노트를 지우며 끊으면 노트 캐시를 버리고, 남기며 끊으면 다시 받는다', () => {
    qc.setQueryData(keys.note('n1'), { id: 'n1' })
    qc.setQueryData(keys.noteLinks, [link])
    afterNoteLinkDeleted(qc, 'delete')
    expect(qc.getQueryData(keys.note('n1'))).toBeUndefined()
    expect(stale(keys.noteLinks)).toBe(true)

    qc.setQueryData(keys.note('n2'), { id: 'n2' })
    afterNoteLinkDeleted(qc, 'keep')
    expect(qc.getQueryData(keys.note('n2'))).toBeDefined()
    expect(stale(keys.note('n2'))).toBe(true)
  })

  it('탈퇴가 끝나면 메모리의 토큰과 모든 캐시를 지운다', () => {
    setSession({ accessToken: 'tok', expiresIn: 900 } as never)
    qc.setQueryData(keys.topics, { topics: [], unassignedNoteCount: 0 })
    afterAccountDeleted(qc)
    expect(getAccessToken()).toBeNull()
    expect(qc.getQueryData(keys.topics)).toBeUndefined()
  })
})

it('PDF 가져오기 입구는 conversionEnabled가 true인 서버에서만 낸다', () => {
  expect(canImportFiles(undefined)).toBe(false)
  expect(canImportFiles(OFF)).toBe(false)
  expect(canImportFiles({ ...OFF, conversionEnabled: true })).toBe(true)
})
