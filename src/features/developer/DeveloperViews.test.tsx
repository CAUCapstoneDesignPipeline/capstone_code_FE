import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { ApiError, setSession } from '../../api'
import { DeveloperDashboard } from './DeveloperDashboard'
import type { DeveloperAnalysisJob } from '../../api/developer'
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
