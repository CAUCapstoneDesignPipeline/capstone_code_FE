import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { ApiError, setSession } from '../../api'
import { DeveloperDashboard } from './DeveloperDashboard'
import type { DeveloperAnalogyRun, DeveloperAnalysisJob } from '../../api/developer'
import { DeveloperJobsView, DeveloperJobView } from './DeveloperViews'

const job: DeveloperAnalysisJob = {
  id: 'task-1',
  user: { id: 'user-1', email: 'fixture@example.test' },
  noteId: 'note-1',
  noteVersion: 1,
  status: 'failed',
  lifecycleState: 'failed',
  failureCode: 'TIMEOUT',
  attempt: 1,
  createdAt: '2026-11-29T00:00:00Z',
  startedAt: null,
  finishedAt: null,
  durationMs: null,
  extractor: 'fixture-1',
  deadline: null,
  stages: [
    {
      stageKey: 'facts:one',
      operation: 'FACTS',
      attempts: 3,
      durationMs: 0,
      completed: false,
      createdAt: '2026-11-29T00:00:00Z',
    },
  ],
  inputs: [{ noteId: 'note-1', factsCacheHit: null }],
  results: { total: 0, recommendable: 0, feedback: { understood: 0, known: 0, confused: 0 } },
}
it('FORBIDDEN이면 이전에 받은 목록·상세 데이터가 있어도 노출하지 않는다', () => {
  const error = new ApiError('FORBIDDEN', '개발자 계정만 사용할 수 있습니다.', 403)
  const list = renderToStaticMarkup(
    <DeveloperJobsView jobs={[job]} error={error} loading={false} query="" onSelect={() => {}} />,
  )
  const detail = renderToStaticMarkup(<DeveloperJobView job={job} error={error} loading={false} />)
  for (const html of [list, detail]) {
    expect(html).toContain('개발자 계정만 볼 수 있습니다')
    expect(html).not.toContain('fixture@example.test')
    expect(html).not.toContain('task-1')
    expect(html).not.toContain('초기화')
  }
})
it('로딩·빈 결과를 구분하고 오류 때 과거 목록을 보여 주지 않는다', () => {
  const props = { jobs: [job], query: '', onSelect: () => {} }
  expect(renderToStaticMarkup(<DeveloperJobsView {...props} loading error={null} />)).toContain(
    '불러오는 중',
  )
  expect(
    renderToStaticMarkup(<DeveloperJobsView {...props} jobs={[]} loading={false} error={null} />),
  ).toContain('조건에 맞는 작업이 없습니다')
  const error = renderToStaticMarkup(
    <DeveloperJobsView {...props} loading={false} error={new Error('실패')} />,
  )
  expect(error).toContain('불러오지 못했습니다')
  expect(error).not.toContain('task-1')
})
it('실패 단계·시도 횟수를 표시하되 미완료 소요와 cache null은 지어내지 않는다', () => {
  const html = renderToStaticMarkup(<DeveloperJobView job={job} error={null} loading={false} />)
  expect(html).toContain('FACTS 단계에서 3번 시도한 뒤 TIMEOUT으로 실패')
  expect(html).toContain('판단 기록 없음')
  expect(html).not.toContain('0.0초')
  expect(html).not.toContain('초기화')
})
it('피드백 이벤트 합이 추천 수보다 커도 답 없음 수·결론을 만들지 않는다', () => {
  const success = {
    ...job,
    status: 'succeeded' as const,
    failureCode: null,
    stages: [],
    results: { total: 4, recommendable: 3, feedback: { understood: 2, known: 1, confused: 3 } },
  }
  const html = renderToStaticMarkup(<DeveloperJobView job={success} error={null} loading={false} />)
  expect(html).toContain('이해가 안 됨 3')
  expect(html).toContain('피드백 기록 수')
  expect(html).not.toContain('답 없음')
})

it('로그인 만료 창을 닫은 뒤에도 현재 경로에서 다시 로그인할 수 있다', () => {
  setSession(null)
  const html = renderToStaticMarkup(<DeveloperDashboard />)
  expect(html).toContain('로그인이 만료되었습니다')
  expect(html).toMatch(/<button[^>]*>다시 로그인<\/button>/)
  expect(html).not.toContain('fixture@example.test')
})

const run: DeveloperAnalogyRun = {
  status: 'partial',
  reason: 'TIMEOUT',
  queries: 18,
  candidates: 2140,
  attempts: 2,
  cards: 1,
  durationMs: 300000,
  inputTokens: 212000,
  outputTokens: 9800,
  feedback: { understood: 1, known: 0, confused: 2 },
}
it('비슷한 개념 추천 실행 기록: 상태, 이유 코드, 수를 보인다', () => {
  const html = renderToStaticMarkup(
    <DeveloperJobView job={{ ...job, analogy: run }} error={null} loading={false} />,
  )
  expect(html).toContain('비슷한 개념 추천')
  expect(html).toMatch(/<dt>상태<\/dt><dd[^>]*>도중에 멈춤</)
  expect(html).not.toContain('끝난 모양')
  expect(html).toContain('TIMEOUT')
  for (const text of ['18개', '2140개', '2번', '1장', '300.0초']) expect(html).toContain(text)
  expect(html).toContain('입력 212000 · 출력 9800')
  expect(html).toContain('이해함 1 · 알고 있던 내용 0 · 이해가 안 됨 2')
  // 작업의 상태와 실패 코드는 이 흐름과 따로 보인다
  expect(html).toContain('FACTS 단계에서 3번 시도한 뒤 TIMEOUT으로 실패')
})
it('비슷한 개념 추천: 상태마다 글이 다르고, 건너뜀은 이유와 소요 0을 지어내지 않는다', () => {
  const view = (analogy: DeveloperAnalogyRun) =>
    renderToStaticMarkup(
      <DeveloperJobView job={{ ...job, analogy }} error={null} loading={false} />,
    )
  const done = view({ ...run, status: 'completed', reason: null, durationMs: 1200 })
  expect(done).toContain('>완료<')
  expect(done).toContain('1.2초')
  const skipped = view({
    status: 'skipped',
    reason: 'NO_CANDIDATES',
    queries: 0,
    candidates: 0,
    attempts: 0,
    cards: 0,
    durationMs: 0,
  })
  expect(skipped).toContain('건너뜀')
  expect(skipped).toContain('NO_CANDIDATES')
  expect(skipped).not.toContain('0.0초')
  // 토큰·피드백이 오지 않으면 줄을 만들지 않는다
  expect(skipped).not.toContain('토큰')
  expect(skipped).not.toContain('피드백</dt>')
  expect(view({ ...run, status: 'failed', reason: 'INVALID_RESPONSE', cards: 0 })).toContain(
    'INVALID_RESPONSE',
  )
})
it('비슷한 개념 추천: 대기·실행 중은 글이 따로 있고 채우기 전의 0을 소요·수로 지어내지 않는다', () => {
  const view = (analogy: DeveloperAnalogyRun) =>
    renderToStaticMarkup(
      <DeveloperJobView job={{ ...job, analogy }} error={null} loading={false} />,
    )
  const unfinished = {
    reason: null,
    queries: 0,
    candidates: 0,
    attempts: 0,
    cards: 0,
    durationMs: 0,
    feedback: { understood: 0, known: 0, confused: 0 },
  }
  // 작업 요약에도 0이 있으니 이 흐름의 기록만 본다
  const section = (html: string) =>
    html.slice(html.indexOf('aria-label="비슷한 개념 추천 실행 기록"'))
  const queued = section(view({ ...unfinished, status: 'queued' }))
  expect(queued).toContain('>대기<')
  expect(queued).not.toContain('0.0초')
  expect(queued).not.toContain('0개')
  expect(queued).not.toContain('0장')
  expect(queued).not.toContain('이해함 0')
  const running = section(view({ ...unfinished, status: 'running' }))
  expect(running).toContain('>실행 중<')
  expect(running).not.toContain('0번')
  // 이유 코드는 비어 있으니 —다
  expect(running).toMatch(/이유 코드<\/dt><dd[^>]*>—</)
})
it('비슷한 개념 추천: 기다리는 동안 꺼진 실행은 건너뜀과 이유 DISABLED로 보인다', () => {
  const html = renderToStaticMarkup(
    <DeveloperJobView
      job={{
        ...job,
        analogy: {
          status: 'skipped',
          reason: 'DISABLED',
          queries: 0,
          candidates: 0,
          attempts: 0,
          cards: 0,
          durationMs: 0,
        },
      }}
      error={null}
      loading={false}
    />,
  )
  expect(html).toContain('건너뜀')
  expect(html).toContain('DISABLED')
})
it('비슷한 개념 추천: 모르는 상태값이 와도 깨지지 않고 받은 값을 그대로 보인다', () => {
  const html = renderToStaticMarkup(
    <DeveloperJobView
      job={{ ...job, analogy: { ...run, status: 'paused' as DeveloperAnalogyRun['status'] } }}
      error={null}
      loading={false}
    />,
  )
  expect(html).toContain('>paused<')
  expect(html).toContain('TIMEOUT')
})
it('analogy가 없는 작업은 비슷한 개념 추천 구역을 그리지 않는다', () => {
  const html = renderToStaticMarkup(<DeveloperJobView job={job} error={null} loading={false} />)
  expect(html).not.toContain('비슷한 개념')
  expect(html).not.toContain('비슷한 개념 추천 실행 기록')
})
