import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { ApiError, setSession } from '../../api'
import { DeveloperDashboard } from './DeveloperDashboard'
import type {
  DeveloperAnalogyRun,
  DeveloperAnalysisJob,
  DeveloperLinkRun,
} from '../../api/developer'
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
  const section = (html: string) => {
    const start = html.indexOf('aria-label="비슷한 개념 추천 실행 기록"')
    return html.slice(start, html.indexOf('</dl>', start))
  }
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

const linkRun: DeveloperLinkRun = {
  status: 'completed',
  reason: null,
  queuedAt: '2026-12-11T02:30:00Z',
  startedAt: '2026-12-11T02:30:05Z',
  finishedAt: '2026-12-11T02:30:50Z',
  sentences: 64,
  candidates: 60,
  useful: 10,
  attempts: 2,
  cards: 1,
  held: 1,
  known: 0,
  heldReasons: { WEAK_EVIDENCE: 1 },
  inputTokens: 16038,
  outputTokens: 2100,
  calls: ['2026-12-11T02:30:22Z', '2026-12-11T02:30:38Z'],
}
const published: DeveloperAnalysisJob = {
  ...job,
  noteTitle: '재시도 정책',
  status: 'succeeded',
  failureCode: null,
  startedAt: '2026-12-11T02:29:01Z',
  finishedAt: '2026-12-11T02:29:40Z',
  createdAt: '2026-12-11T02:29:00Z',
  stages: [{ ...job.stages[0], attempts: 1, completed: true, durationMs: 9000 }],
}
const timeline = (html: string) =>
  html.slice(html.indexOf('aria-label="작업 시간축"'), html.indexOf('</ol>'))
const linkSection = (html: string) => {
  const start = html.indexOf('aria-label="연결형 카드 실행 기록"')
  return html.slice(start, html.indexOf('</dl>', start))
}

it('연결형 실행 완료: 시간축에 호출마다 칸을 두고 저장한 카드와 짝 노트를 보인다', () => {
  const html = renderToStaticMarkup(
    <DeveloperJobView
      job={{
        ...published,
        link: linkRun,
        cards: [
          {
            kind: 'link',
            otherNoteTitle: '메시지 큐',
            conclusion: '재시도는 멱등 키가 있어야 안전하다',
            createdAt: '2026-12-11T02:30:22Z',
          },
          {
            kind: 'conclusion',
            otherNoteTitle: null,
            conclusion: '지수 백오프',
            createdAt: '2026-12-11T02:29:40Z',
          },
        ],
      }}
      error={null}
      loading={false}
    />,
  )
  const line = timeline(html)
  for (const text of [
    '요청',
    '결과 게시',
    '연결형 · 줄에 들어감',
    '문장 64개 · 후보 쌍 60개 · useful 10개',
    '카드 만들기 1번째 호출',
    '카드 만들기 2번째 호출',
    '연결형 · 완료',
    '연결형 카드 저장',
    '짝 노트 메시지 큐',
    '재시도는 멱등 키가 있어야 안전하다',
    '새로운 지식 카드 저장',
    '짝 노트 없음',
    '+12.0초',
    '카드 만들기 1번째 호출부터 같은 시각',
  ])
    expect(line).toContain(text)
  const run = linkSection(html)
  expect(run).toMatch(/상태<\/dt><dd>완료</)
  expect(run).toContain('1장 (WEAK_EVIDENCE 1)')
  expect(run).toContain('입력 16038 · 출력 2100')
  expect(html).toContain('<dt>노트 제목</dt><dd>재시도 정책</dd>')
  // 모두 끝났으면 자동 갱신 안내가 없다
  expect(html).not.toContain('초마다 다시 받습니다')
  // 상태는 아이콘과 글로 나눈다. 시간축에 오류색 글자를 쓰지 않는다
  expect(line).not.toContain('_danger_')
})
it('연결형 실행 실패: 이유 코드와 실패 칸을 보이고 작업 상태는 성공 그대로다', () => {
  const html = renderToStaticMarkup(
    <DeveloperJobView
      job={{
        ...published,
        link: { ...linkRun, status: 'failed', reason: 'AI_UNAVAILABLE', cards: 0, calls: [] },
      }}
      error={null}
      loading={false}
    />,
  )
  expect(timeline(html)).toMatch(/data-state="failed"[^]*연결형 · 실패/)
  expect(linkSection(html)).toContain('AI_UNAVAILABLE')
  expect(html).toContain('분석 완료')
  expect(html).not.toContain('카드 만들기 1번째 호출')
})
it('연결형 실행 중: 아직 끝나지 않은 칸은 시각 없이 진행 중이고 자동 갱신 안내를 보인다', () => {
  const html = renderToStaticMarkup(
    <DeveloperJobView
      job={{
        ...published,
        link: { ...linkRun, status: 'running', finishedAt: null, calls: linkRun.calls.slice(0, 1) },
      }}
      error={null}
      loading={false}
    />,
  )
  const line = timeline(html)
  expect(line).toMatch(/data-state="live"[^]*연결형 · 실행 중/)
  expect(line).toContain('카드 만들기 1번째 호출')
  expect(line).not.toContain('카드 만들기 2번째 호출')
  expect(html).toContain('3초마다 다시 받습니다')
})
it('옛 서버 응답(noteTitle·link·cards·실행 시각 없음)도 그대로 그린다', () => {
  const html = renderToStaticMarkup(
    <DeveloperJobView
      job={{ ...published, noteTitle: undefined, analogy: run }}
      error={null}
      loading={false}
    />,
  )
  expect(html).toContain('작업 시간축')
  expect(html).toContain('비슷한 개념 추천 실행 기록')
  expect(html).not.toContain('노트 제목')
  expect(html).not.toContain('연결형 ·')
  expect(html).not.toContain('연결형 카드 실행 기록')
  expect(html).not.toContain('카드 저장')
  expect(html).not.toContain('초마다 다시 받습니다')
  const list = renderToStaticMarkup(
    <DeveloperJobsView jobs={[job]} error={null} loading={false} query="" onSelect={() => {}} />,
  )
  expect(list).toContain('note-1 노트의 작업만 보기')
})
it('작업 목록: 노트 제목이 있으면 제목을 보이고 그 노트로 거를 수 있다', () => {
  const html = renderToStaticMarkup(
    <DeveloperJobsView
      jobs={[{ ...job, noteTitle: '재시도 정책' }]}
      error={null}
      loading={false}
      query=""
      onSelect={() => {}}
      onSelectNote={() => {}}
    />,
  )
  expect(html).toContain('>재시도 정책<')
  expect(html).toContain('aria-label="재시도 정책 노트의 작업만 보기"')
})
