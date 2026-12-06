import { describe, expect, it } from 'vitest'
import { ApiError, type AnalysisProgress } from '../api'
import {
  analysisBatchErrorText,
  analysisBatchLeftText,
  analysisProgressText,
  analyzableRest,
  hasExampleNotes,
  isAnalysisBusy,
} from './connectionsHome'

const idle: AnalysisProgress = {
  noteCount: 120,
  analyzedCount: 37,
  runningCount: 0,
  waitingCount: 0,
  failedCount: 3,
  excludedCount: 0,
}

describe('찾은 연결의 분석 현황 한 줄', () => {
  it('"N개 중 M개 분석함". 빠진 노트는 분모에서 뺀다', () => {
    expect(analysisProgressText(idle)).toBe('120개 중 37개 분석함')
    expect(analysisProgressText({ ...idle, excludedCount: 20 })).toBe('100개 중 37개 분석함')
  })

  it('분석할 노트가 없으면 줄을 그리지 않는다', () => {
    expect(
      analysisProgressText({ ...idle, noteCount: 2, excludedCount: 2, analyzedCount: 0 }),
    ).toBe(null)
  })

  it('대기·진행 중일 때만 분석 중이다', () => {
    expect(isAnalysisBusy(idle)).toBe(false)
    expect(isAnalysisBusy({ ...idle, waitingCount: 1 })).toBe(true)
    expect(isAnalysisBusy({ ...idle, runningCount: 1 })).toBe(true)
  })

  it('남은 노트는 분석되지 않았고 대기·진행 중도 아닌 노트다 (실패 포함)', () => {
    expect(analyzableRest(idle)).toBe(83)
    expect(analyzableRest({ ...idle, runningCount: 1, waitingCount: 82 })).toBe(0)
  })
})

describe('예시 노트와 일괄 접수 실패', () => {
  it('예시 노트가 하나라도 있으면 지우기를 보인다', () => {
    expect(hasExampleNotes(undefined)).toBe(false)
    expect(hasExampleNotes([{}, { example: true }])).toBe(true)
    expect(hasExampleNotes([{}])).toBe(false)
  })

  it('대기 상한 때문에 맡기지 못한 노트가 남으면 그 수를 알리고, 다 맡겼으면 알리지 않는다', () => {
    const queued = { ...idle, analyzedCount: 37, waitingCount: 80 }
    expect(analysisBatchLeftText({ accepted: 80, progress: queued })).toContain(
      '노트 3개는 맡기지 못했습니다',
    )
    expect(
      analysisBatchLeftText({ accepted: 83, progress: { ...idle, waitingCount: 83 } }),
    ).toBeNull()
  })

  it('AI가 꺼진 503은 error.code로 가려 따로 알린다', () => {
    const off = new ApiError('AI_UNAVAILABLE', 'off', 503)
    expect(analysisBatchErrorText(off)).toBe(
      '지금은 분석을 시작할 수 없습니다. 잠시 뒤 다시 시도하세요.',
    )
    const other = new ApiError('INTERNAL', '서버 오류', 500)
    expect(analysisBatchErrorText(other)).toContain('분석을 시작하지 못했습니다.')
  })
})
