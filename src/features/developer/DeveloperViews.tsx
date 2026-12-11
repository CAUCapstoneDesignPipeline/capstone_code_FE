import type { ReactNode } from 'react'
import { isApiError } from '../../api'
import type {
  DeveloperAnalogyRun,
  DeveloperAnalysisJob,
  DeveloperAnalysisJobSummary,
  DeveloperJobStatus,
  DeveloperLinkRun,
} from '../../api/developer'
import { Button } from '../../components/Button'
import { Icon, type IconName } from '../../components/Icon'
import { StatusPill } from '../editor/StatusPill'
import {
  developerStats,
  durationText,
  failureStage,
  filterDeveloperJobs,
  timeText,
} from './developerLogs'
import {
  buildJobTimeline,
  clockText,
  DETAIL_REFRESH_MS,
  developerJobLive,
  elapsedText,
  runStatusText,
  type TimelineEntry,
  type TimelineState,
} from './developerTimeline'
import styles from './DeveloperDashboard.module.css'

const statusView: Record<DeveloperJobStatus, { label: string; icon: IconName }> = {
  pending: { label: '분석 대기', icon: 'clock' },
  running: { label: '분석 중', icon: 'loader' },
  succeeded: { label: '분석 완료', icon: 'check' },
  failed: { label: '분석 실패', icon: 'alert' },
}
function JobStatus({ status }: { status: DeveloperJobStatus }) {
  return (
    <StatusPill
      {...statusView[status]}
      status={status}
      stuck={status === 'failed'}
      spinning={status === 'running'}
    />
  )
}
export function DeveloperTopBar({ jobId }: { jobId?: string | null }) {
  return (
    <header className={styles.topbar}>
      <div className={styles.title}>
        <Icon name="terminal" />
        <h1>로그 대시보드</h1>
        {jobId ? (
          <>
            <Icon name="chevron-right" />
            <span title={jobId}>작업 {jobId.slice(0, 8)}</span>
          </>
        ) : (
          <span>개발자 도구</span>
        )}
      </div>
      <Button variant="ghost" onClick={() => window.location.assign('/')}>
        앱으로 돌아가기
      </Button>
    </header>
  )
}
export function DeveloperForbidden() {
  return (
    <section className={styles.center} role="alert">
      <Icon name="alert" />
      <h2>개발자 계정만 볼 수 있습니다</h2>
      <p>이 화면은 팀 개발자 계정에만 열립니다.</p>
      <Button onClick={() => window.location.assign('/')}>앱으로 돌아가기</Button>
    </section>
  )
}
function ErrorState({ error }: { error: Error }) {
  if (isApiError(error, 'FORBIDDEN')) return <DeveloperForbidden />
  return (
    <section className={styles.center} role="alert">
      <Icon name="alert" />
      <h2>
        {isApiError(error, 'NOT_FOUND')
          ? '분석 작업을 찾을 수 없습니다.'
          : '로그를 불러오지 못했습니다.'}
      </h2>
      <p>{error.message}</p>
    </section>
  )
}
function StatCard({
  label,
  value,
  detail,
  tone,
}: {
  label: string
  value: ReactNode
  detail: string
  tone?: 'success' | 'danger'
}) {
  return (
    <div className={styles.card}>
      <span className={styles.muted}>{label}</span>
      <strong className={tone ? styles[tone] : undefined}>{value}</strong>
      <span className={styles.caption}>{detail}</span>
    </div>
  )
}
export function DeveloperStats({
  jobs,
  loading,
}: {
  jobs: readonly DeveloperAnalysisJobSummary[]
  loading: boolean
}) {
  const stats = developerStats(jobs)
  return (
    <div className={styles.stats} aria-label="현재 페이지 기준 통계">
      <StatCard
        label="현재 페이지 작업"
        value={loading ? '—' : stats.total}
        detail={loading ? '불러오는 중' : `대기 ${stats.pending} · 진행 중 ${stats.running}`}
      />
      <StatCard
        label="성공"
        value={loading ? '—' : stats.succeeded}
        detail="현재 페이지 기준"
        tone="success"
      />
      <StatCard
        label="실패"
        value={loading ? '—' : stats.failed}
        detail="현재 페이지 기준"
        tone="danger"
      />
      <StatCard
        label="평균 소요"
        value={loading ? '—' : durationText(stats.averageMs)}
        detail={loading ? '불러오는 중' : `가장 긴 작업 ${durationText(stats.maxMs)}`}
      />
    </div>
  )
}
export function DeveloperJobsView({
  jobs,
  error,
  loading,
  query,
  onSelect,
  onSelectNote,
}: {
  jobs: readonly DeveloperAnalysisJobSummary[]
  error: Error | null
  loading: boolean
  query: string
  onSelect: (id: string) => void
  /** 행의 노트를 누르면 그 노트의 작업만 거른다 */
  onSelectNote?: (noteId: string) => void
}) {
  if (error) return <ErrorState error={error} />
  const visible = filterDeveloperJobs(jobs, query)
  return (
    <div className={styles.tableWrap} aria-busy={loading}>
      <table className={styles.jobTable} aria-label="분석 작업 목록">
        <thead>
          <tr>
            {[
              '요청 시각 ↓',
              '작업 ID',
              '사용자',
              '노트',
              '상태',
              '실패 코드',
              '멈춘 단계',
              '소요',
              '추천',
            ].map((label) => (
              <th key={label} scope="col">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {loading
            ? Array.from({ length: 8 }, (_, i) => (
                <tr key={i} aria-hidden="true" className={styles.skeleton}>
                  {Array.from({ length: 9 }, (_, j) => (
                    <td key={j}>
                      <span />
                    </td>
                  ))}
                </tr>
              ))
            : visible.map((job) => (
                <tr key={job.id} onClick={() => onSelect(job.id)} className={styles.jobRow}>
                  <td className={styles.code} title={job.createdAt}>
                    {timeText(job.createdAt)}
                  </td>
                  <td>
                    <button
                      type="button"
                      className={styles.jobLink}
                      title={job.id}
                      onClick={(e) => {
                        e.stopPropagation()
                        onSelect(job.id)
                      }}
                    >
                      {job.id.slice(0, 8)}
                    </button>
                  </td>
                  <td
                    className={styles.code}
                    title={`${job.user.id}${job.user.email ? ` · ${job.user.email}` : ''}`}
                  >
                    {job.user.email ?? job.user.id}
                  </td>
                  <td title={job.noteTitle ? `${job.noteTitle} · ${job.noteId}` : job.noteId}>
                    <button
                      type="button"
                      className={styles.noteLink}
                      aria-label={`${job.noteTitle ?? job.noteId} 노트의 작업만 보기`}
                      onClick={(e) => {
                        e.stopPropagation()
                        onSelectNote?.(job.noteId)
                      }}
                    >
                      {job.noteTitle ? (
                        <span className={styles.noteTitle}>{job.noteTitle}</span>
                      ) : (
                        <span className={styles.code}>{job.noteId}</span>
                      )}
                    </button>
                  </td>
                  <td>
                    <JobStatus status={job.status} />
                  </td>
                  <td
                    className={`${styles.code} ${job.failureCode ? styles.danger : styles.muted}`}
                    title={job.failureCode ?? undefined}
                  >
                    {job.failureCode ?? '—'}
                  </td>
                  <td className={styles.muted}>상세에서 확인</td>
                  <td>{durationText(job.durationMs)}</td>
                  <td className={styles.muted}>상세에서 확인</td>
                </tr>
              ))}
        </tbody>
      </table>
      {loading && (
        <p className={styles.loadingText} role="status">
          불러오는 중…
        </p>
      )}
      {!loading && visible.length === 0 && (
        <div className={styles.empty} role="status">
          <Icon name="search" />
          <p>조건에 맞는 작업이 없습니다</p>
          <span>상태나 기간을 바꿔 다시 찾아보세요.</span>
        </div>
      )}
    </div>
  )
}
function KeyValue({
  label,
  children,
  danger = false,
}: {
  label: string
  children: ReactNode
  danger?: boolean
}) {
  return (
    <div className={styles.keyValue}>
      <dt>{label}</dt>
      <dd className={danger ? styles.danger : undefined}>{children}</dd>
    </div>
  )
}
export function DeveloperJobView({
  job,
  error,
  loading,
}: {
  job?: DeveloperAnalysisJob
  error: Error | null
  loading: boolean
}) {
  if (error) return <ErrorState error={error} />
  if (loading || !job)
    return (
      <div className={styles.center} role="status">
        불러오는 중…
      </div>
    )
  const failed = failureStage(job)
  return (
    <div className={styles.detail}>
      <aside className={styles.card}>
        <h2>작업 요약</h2>
        <JobStatus status={job.status} />
        <dl className={styles.keyValues}>
          <KeyValue label="작업 ID">{job.id}</KeyValue>
          <KeyValue label="사용자">
            {job.user.email ?? job.user.id}
            <br />
            <span className={styles.caption}>{job.user.id}</span>
          </KeyValue>
          {job.noteTitle && <KeyValue label="노트 제목">{job.noteTitle}</KeyValue>}
          <KeyValue label="노트 ID">{job.noteId}</KeyValue>
          <KeyValue label="노트 버전">v{job.noteVersion}</KeyValue>
          <KeyValue label="실패 코드" danger={!!job.failureCode}>
            {job.failureCode ?? '—'}
          </KeyValue>
          <KeyValue label="요청">{timeText(job.createdAt)}</KeyValue>
          <KeyValue label="시작">{timeText(job.startedAt)}</KeyValue>
          <KeyValue label="종료">{timeText(job.finishedAt)}</KeyValue>
          <KeyValue label="소요">{durationText(job.durationMs)}</KeyValue>
          <KeyValue label="실행 횟수">{job.attempt}</KeyValue>
          <KeyValue label="수명주기">{job.lifecycleState ?? '—'}</KeyValue>
          <KeyValue label="분석 버전">{job.extractor}</KeyValue>
          <KeyValue label="마감">{timeText(job.deadline)}</KeyValue>
        </dl>
      </aside>
      <section className={styles.detailMain}>
        {job.status === 'failed' && (
          <div className={styles.failureNotice} role="status">
            <Icon name="alert" />
            <div>
              <p>
                {failed
                  ? `${failed.operation} 단계에서 ${failed.attempts}번 시도한 뒤 ${job.failureCode ?? '알 수 없는 오류'}으로 실패`
                  : `작업 실패 · ${job.failureCode ?? '실패 코드 없음'}`}
              </p>
              <span className={styles.caption}>
                {failed
                  ? '마지막 미완료 단계의 기록입니다.'
                  : '실패 위치를 확인할 미완료 단계 기록이 없습니다.'}
              </span>
            </div>
          </div>
        )}
        <div className={styles.timelineHead}>
          <h2>시간축</h2>
          {developerJobLive(job) && (
            <span className={styles.caption} role="status">
              <Icon name="loader" className={styles.spin} />
              끝나지 않은 실행이 있어 {DETAIL_REFRESH_MS / 1000}초마다 다시 받습니다
            </span>
          )}
        </div>
        <JobTimeline job={job} />
        {(job.analogy || job.link) && (
          <span className={styles.caption}>
            비슷한 개념·연결형 실행의 결과는 작업의 상태와 실패 코드를 바꾸지 않습니다.
          </span>
        )}
        <h2>입력 노트와 캐시</h2>
        <div className={styles.tableWrap}>
          <table className={styles.inputTable} aria-label="입력 노트별 캐시">
            <thead>
              <tr>
                <th scope="col">노트 ID</th>
                <th scope="col">사실 추출 캐시</th>
              </tr>
            </thead>
            <tbody>
              {job.inputs.map((input) => (
                <tr key={input.noteId}>
                  <td className={styles.code}>{input.noteId}</td>
                  <td>
                    {input.factsCacheHit === null
                      ? '판단 기록 없음'
                      : input.factsCacheHit
                        ? '사용'
                        : '미사용'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {job.inputs.length === 0 && <p className={styles.noRecords}>입력 기록이 없습니다.</p>}
        </div>
        <h2>추천 결과와 피드백</h2>
        <div className={styles.card}>
          <p>
            분석 결과 {job.results.total}개 · 추천 가능 {job.results.recommendable}개
          </p>
          <p>
            이해함 {job.results.feedback.understood} · 알고 있던 내용 {job.results.feedback.known} ·
            이해가 안 됨 {job.results.feedback.confused}
          </p>
          <span className={styles.caption}>
            피드백 기록 수입니다. 같은 카드에 여러 번 남긴 답도 각각 셉니다.
          </span>
        </div>
      </section>
    </div>
  )
}

const STATE_ICON: Record<TimelineState, IconName> = {
  done: 'check',
  live: 'loader',
  waiting: 'clock',
  stopped: 'info',
  failed: 'alert',
}
const STATE_TEXT: Record<TimelineState, string> = {
  done: '지남',
  live: '진행 중',
  waiting: '아직',
  stopped: '멈춤',
  failed: '실패',
}

/** 작업 상세의 시간축. 칸마다 시각, 앞 칸부터 걸린 시간, 그 칸의 기록을 보인다 */
function JobTimeline({ job }: { job: DeveloperAnalysisJob }) {
  const entries = buildJobTimeline(job)
  const failed = failureStage(job)
  return (
    <ol className={styles.timeline} aria-label="작업 시간축">
      {entries.map((entry) => (
        <li key={entry.key} className={styles.tlItem} data-state={entry.state}>
          <div className={styles.tlTime}>
            {entry.at ? (
              <time dateTime={entry.at} title={timeText(entry.at)}>
                {clockText(entry.at)}
              </time>
            ) : (
              <span className={styles.muted}>—</span>
            )}
            {entry.since && (
              <span className={styles.caption}>
                {entry.since.from !== null && `${entry.since.from}부터 `}
                {elapsedText(entry.since.ms)}
              </span>
            )}
          </div>
          <span className={styles.tlMarker} title={STATE_TEXT[entry.state]}>
            <Icon
              name={STATE_ICON[entry.state]}
              className={entry.state === 'live' ? styles.spin : undefined}
            />
          </span>
          <div className={styles.tlBody}>
            <p className={styles.tlLabel}>{entry.label}</p>
            <TimelineDetail entry={entry} job={job} failed={entry.stage === failed} />
          </div>
        </li>
      ))}
    </ol>
  )
}

function TimelineDetail({
  entry,
  job,
  failed,
}: {
  entry: TimelineEntry
  job: DeveloperAnalysisJob
  failed: boolean
}) {
  if (entry.stage) {
    const stage = entry.stage
    return (
      <p className={styles.caption}>
        <span className={styles.code} title={stage.stageKey}>
          {stage.stageKey}
        </span>
        {` · 시도 ${stage.attempts}번 · `}
        {stage.completed
          ? `성공 · ${durationText(stage.durationMs)}`
          : failed
            ? (job.failureCode ?? '실패')
            : '미완료'}
      </p>
    )
  }
  if (entry.linkCounts && job.link)
    return (
      <p className={styles.caption}>
        문장 {job.link.sentences}개 · 후보 쌍 {job.link.candidates}개 · useful {job.link.useful}개
      </p>
    )
  if (entry.call)
    return (
      <p className={styles.caption}>
        {entry.call.index} / {entry.call.total}
      </p>
    )
  if (entry.card)
    return (
      <div className={styles.tlCard}>
        <span className={styles.caption}>
          {entry.card.otherNoteTitle ? `짝 노트 ${entry.card.otherNoteTitle}` : '짝 노트 없음'}
        </span>
        <p>{entry.card.conclusion}</p>
      </div>
    )
  if (entry.summary === 'analogy' && job.analogy) return <AnalogyRun run={job.analogy} />
  if (entry.summary === 'link' && job.link) return <LinkRun run={job.link} />
  return null
}

const tokensText = (run: { inputTokens?: number; outputTokens?: number }) =>
  `입력 ${run.inputTokens ?? '—'} · 출력 ${run.outputTokens ?? '—'}`

/** 비슷한 개념 추천 흐름의 실행 기록 (DeveloperAnalogyRun). 시간축에서 이 실행의 마지막 칸에 붙는다 */
function AnalogyRun({ run }: { run: DeveloperAnalogyRun }) {
  // 대기·실행 중의 숫자 0은 아직 채우지 않은 값이다. 소요 0처럼 지어내지 않고 —로 둔다
  const unfinished = run.status === 'queued' || run.status === 'running'
  const count = (n: number, unit: string) => (unfinished ? '—' : `${n}${unit}`)
  return (
    <dl className={styles.keyValues} aria-label="비슷한 개념 추천 실행 기록">
      <KeyValue label="상태">{runStatusText(run.status)}</KeyValue>
      <KeyValue label="이유 코드">{run.reason ?? '—'}</KeyValue>
      <KeyValue label="질의 문단">{count(run.queries, '개')}</KeyValue>
      <KeyValue label="견준 후보">{count(run.candidates, '개')}</KeyValue>
      <KeyValue label="대응 작성">{count(run.attempts, '번')}</KeyValue>
      <KeyValue label="저장한 카드">{count(run.cards, '장')}</KeyValue>
      <KeyValue label="소요">
        {run.status === 'skipped' || unfinished ? '—' : durationText(run.durationMs)}
      </KeyValue>
      {(run.inputTokens !== undefined || run.outputTokens !== undefined) && (
        <KeyValue label="토큰">{tokensText(run)}</KeyValue>
      )}
      {run.feedback && (
        <KeyValue label="피드백">
          {unfinished
            ? '—'
            : `이해함 ${run.feedback.understood} · 알고 있던 내용 ${run.feedback.known} · 이해가 안 됨 ${run.feedback.confused}`}
        </KeyValue>
      )}
    </dl>
  )
}

/** 연결형 카드 실행 기록 (DeveloperLinkRun). 끝나기 전의 수는 그때까지 센 값이다 */
function LinkRun({ run }: { run: DeveloperLinkRun }) {
  const reasons = Object.entries(run.heldReasons ?? {})
  return (
    <dl className={styles.keyValues} aria-label="연결형 카드 실행 기록">
      <KeyValue label="상태">{runStatusText(run.status)}</KeyValue>
      <KeyValue label="이유 코드">{run.reason ?? '—'}</KeyValue>
      <KeyValue label="카드 만들기">{run.attempts}번</KeyValue>
      <KeyValue label="저장한 카드">{run.cards}장</KeyValue>
      <KeyValue label="보류">
        {run.held}장
        {reasons.length > 0 && ` (${reasons.map(([code, n]) => `${code} ${n}`).join(', ')})`}
      </KeyValue>
      <KeyValue label="known">{run.known}장</KeyValue>
      {(run.inputTokens !== undefined || run.outputTokens !== undefined) && (
        <KeyValue label="토큰">{tokensText(run)}</KeyValue>
      )}
    </dl>
  )
}
