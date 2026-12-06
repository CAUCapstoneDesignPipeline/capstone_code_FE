// @ts-check
// Issue #50: 실사용자·노트 원문을 포함하지 않는 개발자 조회 전용 fixture.
// docs main 9c6cb86의 DeveloperAnalysisJob* 계약. --developer-demo / --developer-empty 전용.
// analogy(--analogy)면 끝난 작업 대부분에 비슷한 개념 추천 흐름의 실행 기록(DeveloperAnalysisJob.analogy)과 AI 단계를 붙인다 (fakeAnalogy.mjs).
// 없으면 이전과 같다.
import { demoAnalogyRun } from './fakeAnalogy.mjs'

/** @param {boolean} [empty] @param {boolean} [analogy] */
export function createDeveloperDemo(empty = false, analogy = false) {
  const now = Date.now()
  const id = (/** @type {number} */ n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
  /** @type {('pending' | 'running' | 'succeeded' | 'failed')[]} */
  const statuses = ['running', 'succeeded', 'failed', 'succeeded', 'pending', 'failed', 'succeeded']
  const jobs = empty
    ? []
    : Array.from({ length: 56 }, (_, i) => {
        const status = statuses[i % statuses.length]
        const createdAt = new Date(now - (i + 1) * 600_000).toISOString()
        const startedAt =
          status === 'pending' ? null : new Date(Date.parse(createdAt) + 1000).toISOString()
        const finished = status === 'succeeded' || status === 'failed'
        const durationMs = finished ? (i + 1) * 1200 : null
        const run = analogy ? demoAnalogyRun(i, status, createdAt) : null
        return {
          id: id(i + 1),
          user: {
            id: id(100 + (i % 3)),
            email: i % 3 === 0 ? null : `fixture-${i % 3}@example.test`,
          },
          noteId: id(1000 + i),
          noteVersion: i % 8,
          status,
          lifecycleState: status === 'pending' ? 'queued' : status,
          failureCode: status === 'failed' ? 'INVALID_RESPONSE' : null,
          attempt: status === 'pending' ? 0 : 1,
          createdAt,
          startedAt,
          finishedAt:
            durationMs === null
              ? null
              : new Date(Date.parse(/** @type {string} */ (startedAt)) + durationMs).toISOString(),
          durationMs,
          extractor: 'developer-demo-1',
          deadline: new Date(Date.parse(createdAt) + 120_000).toISOString(),
          stages:
            status === 'pending'
              ? []
              : [
                  {
                    stageKey: 'facts:fixture-a',
                    operation: 'FACTS',
                    attempts: 1,
                    durationMs: 0,
                    completed: true,
                    createdAt,
                  },
                  {
                    stageKey: 'derive:fixture',
                    operation: 'DERIVE',
                    attempts: status === 'failed' ? 3 : 1,
                    durationMs: status === 'succeeded' ? 1200 : 0,
                    completed: status === 'succeeded',
                    createdAt,
                  },
                  ...(run?.stages ?? []),
                ],
          inputs: [
            { noteId: id(1000 + i), factsCacheHit: false },
            { noteId: id(2000 + i), factsCacheHit: null },
            { noteId: id(3000 + i), factsCacheHit: true },
          ],
          results: {
            total: status === 'succeeded' ? 4 : 0,
            recommendable: status === 'succeeded' ? 3 : 0,
            // 같은 카드의 여러 피드백 이벤트도 포함하므로 합이 추천 수보다 클 수 있다.
            feedback: {
              understood: status === 'succeeded' ? 2 : 0,
              known: 0,
              confused: status === 'succeeded' ? 3 : 0,
            },
          },
          ...(run?.analogy && { analogy: run.analogy }),
        }
      })
  return {
    /** @param {URLSearchParams} params */
    list(params) {
      const status = params.get('status')
      if (status !== null && !statuses.some((s) => s === status)) return { field: 'status' }
      const dates = { from: params.get('from'), to: params.get('to') }
      for (const [field, value] of Object.entries(dates))
        if (
          value !== null &&
          (!/^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/i.test(value) ||
            !Number.isFinite(Date.parse(value)))
        )
          return { field }
      if (dates.from && dates.to && Date.parse(dates.from) >= Date.parse(dates.to))
        return { field: 'to' }
      const rawLimit = params.get('limit') ?? '50'
      const limit = Number(rawLimit)
      if (!/^\d+$/.test(rawLimit) || !Number.isInteger(limit) || limit < 1 || limit > 100)
        return { field: 'limit' }
      const page = jobs
        .filter(
          (j) =>
            (!status || j.status === status) &&
            (!dates.from || Date.parse(j.createdAt) >= Date.parse(dates.from)) &&
            (!dates.to || Date.parse(j.createdAt) < Date.parse(dates.to)),
        )
        .slice(0, limit)
      return {
        jobs: page.map(
          ({
            extractor: _extractor,
            deadline: _deadline,
            stages: _stages,
            inputs: _inputs,
            results: _results,
            analogy: _analogy,
            ...summary
          }) => summary,
        ),
      }
    },
    /** @param {string} jobId */
    get(jobId) {
      return jobs.find((j) => j.id === jobId)
    },
  }
}
