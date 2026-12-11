import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { getAccessToken, isApiError, onSessionChange } from '../../api'
import {
  getDeveloperAnalysisJob,
  listDeveloperAnalysisJobs,
  type DeveloperJobStatus,
} from '../../api/developer'
import { Button } from '../../components/Button'
import { Icon } from '../../components/Icon'
import { useAuth } from '../auth/authContext'
import {
  nextDeveloperCursor,
  developerListParams,
  developerQueryLoading,
  filterDeveloperJobs,
  parseNoteIdFilter,
  timeText,
  type DeveloperPeriod,
} from './developerLogs'
import {
  detailRefetchInterval,
  detailRefetchOption,
  LIST_REFRESH_MS,
  listRefetchInterval,
  listRefetchOption,
} from './developerTimeline'
import {
  DeveloperForbidden,
  DeveloperJobView,
  DeveloperJobsView,
  DeveloperStats,
  DeveloperTopBar,
} from './DeveloperViews'
import { DeveloperFeaturesCard } from './DeveloperFeatureSettings'
import styles from './DeveloperDashboard.module.css'

const readJobId = () => new URLSearchParams(window.location.search).get('job') || null

export function DeveloperDashboard() {
  const [sessionValid, setSessionValid] = useState(() => getAccessToken() !== null)
  useEffect(() => onSessionChange((session) => setSessionValid(session !== null)), [])
  // AuthGate는 만료 중 편집 내용을 보존한다. 개발자 로그는 별도로 내려 민감한 기록을 숨긴다.
  if (!sessionValid)
    return (
      <div className={styles.screen}>
        <DeveloperTopBar />
        <div className={styles.center} role="status">
          <p>로그인이 만료되었습니다. 다시 로그인해 주세요.</p>
          <Button onClick={() => window.location.reload()}>다시 로그인</Button>
        </div>
      </div>
    )
  return <DeveloperLogsContent />
}

function DeveloperLogsContent() {
  const { user } = useAuth()
  const [jobId, setJobId] = useState(readJobId)
  const [status, setStatus] = useState<DeveloperJobStatus | 'all'>('all')
  const [period, setPeriod] = useState<DeveloperPeriod>('24h')
  const [anchor, setAnchor] = useState(() => new Date().toISOString())
  const [cursors, setCursors] = useState<(string | null)[]>([null])
  const [search, setSearch] = useState('')
  const [noteId, setNoteId] = useState<string | null>(null)
  const [noteInput, setNoteInput] = useState('')
  const [noteInvalid, setNoteInvalid] = useState(false)
  // 수동 새로 고침은 받는 동안 기록을 내린다. 자동 갱신은 받은 기록을 그대로 둔 채 바꾼다
  const [manualDetail, setManualDetail] = useState(false)
  useEffect(() => {
    const update = () => setJobId(readJobId())
    window.addEventListener('popstate', update)
    return () => window.removeEventListener('popstate', update)
  }, [])
  const params = developerListParams(status, period, anchor, cursors.at(-1) ?? null, noteId)
  // 자동 갱신은 react-query 기본대로 숨겨진 탭에서 멈춘다(refetchIntervalInBackground false)
  const list = useQuery({
    queryKey: ['developer', user.id, 'jobs', params],
    queryFn: ({ signal }) => listDeveloperAnalysisJobs(params, signal),
    enabled: jobId === null,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchInterval: listRefetchOption,
  })
  const detail = useQuery({
    queryKey: ['developer', user.id, 'job', jobId],
    queryFn: ({ signal }) => getDeveloperAnalysisJob(jobId!, signal),
    enabled: jobId !== null,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchInterval: detailRefetchOption,
  })
  const listLive = !list.error && listRefetchInterval(list.data?.jobs) !== false
  const detailLive = !detail.error && detailRefetchInterval(detail.data) !== false
  const detailLoading = developerQueryLoading(detail, detailLive && !manualDetail)
  function selectJob(id: string | null) {
    const url = new URL(window.location.href)
    if (id) url.searchParams.set('job', id)
    else url.searchParams.delete('job')
    window.history.pushState(null, '', url.pathname + url.search)
    setJobId(id)
  }
  function resetPage() {
    setCursors([null])
    setAnchor(new Date().toISOString())
  }
  function filterNote(id: string | null) {
    setNoteId(id)
    setNoteInput('')
    setNoteInvalid(false)
    resetPage()
  }
  const loading = developerQueryLoading(list, listLive)
  const jobs = list.error || loading ? [] : (list.data?.jobs ?? [])
  const forbidden = isApiError(list.error, 'FORBIDDEN') || isApiError(detail.error, 'FORBIDDEN')
  const nextCursor = nextDeveloperCursor(jobs, params.from)
  const canNext = !loading && !list.error && nextCursor !== null
  return (
    <div className={styles.screen}>
      <DeveloperTopBar jobId={jobId} />
      {forbidden ? (
        <DeveloperForbidden />
      ) : (
        <main className={styles.body}>
          {(jobId ? detail.fetchStatus : list.fetchStatus) === 'paused' && (
            <p role="status">네트워크 연결을 기다리는 중입니다.</p>
          )}
          {jobId ? (
            <>
              <div className={styles.detailActions}>
                <Button variant="ghost" onClick={() => selectJob(null)}>
                  작업 목록으로
                </Button>
                <Button
                  variant="secondary"
                  icon="refresh"
                  onClick={() => {
                    setManualDetail(true)
                    void detail.refetch().finally(() => setManualDetail(false))
                  }}
                  disabled={detailLoading}
                >
                  새로 고침
                </Button>
              </div>
              <DeveloperJobView
                job={detailLoading ? undefined : detail.data}
                error={detail.error}
                loading={detailLoading}
              />
            </>
          ) : (
            <>
              <DeveloperFeaturesCard userId={user.id} />
              {!list.error && <DeveloperStats jobs={jobs} loading={loading} />}
              <div className={styles.filters}>
                <label className={styles.filter}>
                  <Icon name="dot" />
                  상태:
                  <select
                    aria-label="작업 상태"
                    value={status}
                    onChange={(e) => {
                      setStatus(e.target.value as DeveloperJobStatus | 'all')
                      resetPage()
                    }}
                  >
                    <option value="all">전체</option>
                    <option value="pending">분석 대기</option>
                    <option value="running">분석 중</option>
                    <option value="succeeded">분석 완료</option>
                    <option value="failed">분석 실패</option>
                  </select>
                </label>
                <label className={styles.filter}>
                  <Icon name="clock" />
                  기간:
                  <select
                    aria-label="조회 기간"
                    value={period}
                    onChange={(e) => {
                      setPeriod(e.target.value as DeveloperPeriod)
                      resetPage()
                    }}
                  >
                    <option value="1h">최근 1시간</option>
                    <option value="24h">최근 24시간</option>
                    <option value="7d">최근 7일</option>
                    <option value="all">전체 기간</option>
                  </select>
                </label>
                <label className={styles.search}>
                  <Icon name="search" />
                  <input
                    type="search"
                    aria-label="현재 페이지에서 사용자·노트·작업 ID 검색"
                    placeholder="사용자·노트·작업 ID 검색"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </label>
                <div className={styles.refresh}>
                  <span className={styles.caption}>
                    {list.dataUpdatedAt
                      ? `${timeText(new Date(list.dataUpdatedAt).toISOString())} 기준`
                      : '—'}
                    {listLive &&
                      ` · 진행 중인 작업이 있어 ${LIST_REFRESH_MS / 1000}초마다 다시 받습니다`}
                  </span>
                  <Button variant="secondary" icon="refresh" disabled={loading} onClick={resetPage}>
                    새로 고침
                  </Button>
                </div>
              </div>
              <div className={styles.filters}>
                {noteId ? (
                  <span className={styles.noteChip}>
                    <span title={noteId}>
                      노트: {jobs.find((j) => j.noteId === noteId)?.noteTitle ?? noteId}
                    </span>
                    <button
                      type="button"
                      aria-label="노트 거르기 해제"
                      onClick={() => filterNote(null)}
                    >
                      <Icon name="close" />
                    </button>
                  </span>
                ) : (
                  <form
                    className={styles.noteFilter}
                    onSubmit={(e) => {
                      e.preventDefault()
                      const id = parseNoteIdFilter(noteInput)
                      if (id) filterNote(id)
                      else setNoteInvalid(true)
                    }}
                  >
                    <Icon name="note" />
                    <input
                      aria-label="노트 ID로 거르기"
                      aria-invalid={noteInvalid || undefined}
                      placeholder="노트 ID로 거르기 (Enter)"
                      value={noteInput}
                      onChange={(e) => {
                        setNoteInput(e.target.value)
                        setNoteInvalid(false)
                      }}
                    />
                  </form>
                )}
                {noteInvalid && (
                  <span className={styles.caption} role="alert">
                    노트 ID는 UUID 형식이어야 합니다.
                  </span>
                )}
              </div>
              <p className={styles.caption}>
                통계와 텍스트 검색은 현재 페이지 기준입니다. 멈춘 단계와 추천 결과는 작업 상세에서
                확인하세요.
              </p>
              <DeveloperJobsView
                jobs={jobs}
                error={list.error}
                loading={loading}
                query={search}
                onSelect={(id) => selectJob(id)}
                onSelectNote={(id) => filterNote(id)}
              />
              <div className={styles.pagination}>
                <span className={styles.caption}>
                  {loading
                    ? '불러오는 중…'
                    : list.error
                      ? '조회 실패'
                      : `페이지 ${cursors.length} · ${jobs.length}건 조회 · ${filterDeveloperJobs(jobs, search).length}건 표시`}
                </span>
                <div className={styles.pager}>
                  <Button
                    variant="secondary"
                    disabled={loading || cursors.length === 1}
                    onClick={() => setCursors((prev) => prev.slice(0, -1))}
                  >
                    이전
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={!canNext}
                    onClick={() => {
                      if (nextCursor) setCursors((prev) => [...prev, nextCursor])
                    }}
                  >
                    다음
                  </Button>
                </div>
              </div>
            </>
          )}
        </main>
      )}
    </div>
  )
}
