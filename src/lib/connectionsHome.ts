// "찾은 연결" 첫 화면의 문구와 판단 (design.md 찾은 연결, docs #63 제안). 화면은 features/connections/ConnectionsHome.tsx
import { isApiError, type AnalysisBatch, type AnalysisProgress, type NoteSummary } from '../api'

/** 분석 대상 수와 끝난 수. 대상은 비었거나 너무 길어 빠진 노트를 뺀 수다 (docs api/rules.md "분석 진행 현황") */
export function analysisCounts(progress: AnalysisProgress): { done: number; total: number } {
  return {
    done: progress.analyzedCount,
    total: Math.max(0, progress.noteCount - progress.excludedCount),
  }
}

/** 대기·진행 중인 노트가 있다. 이때만 진행 현황을 다시 받는다 */
export function isAnalysisBusy(progress: AnalysisProgress): boolean {
  return progress.runningCount + progress.waitingCount > 0
}

/** "120개 중 37개 분석함". 분석할 노트가 없으면 null (줄을 그리지 않는다) */
export function analysisProgressText(progress: AnalysisProgress): string | null {
  const { done, total } = analysisCounts(progress)
  return total > 0 ? `${total}개 중 ${done}개 분석함` : null
}

/**
 * 아직 분석하지 않았고 대기·진행 중도 아닌 노트 수 (실패한 노트 포함). 일괄 접수가 새로 받을 수 있는 노트다.
 * 0보다 크고 분석 중이 아닐 때 "남은 노트 분석"을 보인다
 */
export function analyzableRest(progress: AnalysisProgress): number {
  const { done, total } = analysisCounts(progress)
  return Math.max(0, total - done - progress.runningCount - progress.waitingCount)
}

/** 계정에 예시 노트가 있다 (지우기 버튼) */
export function hasExampleNotes(
  notes: readonly Pick<NoteSummary, 'example'>[] | undefined,
): boolean {
  return notes?.some((n) => n.example === true) ?? false
}

/** 일괄 분석 접수가 실패했을 때 알림. AI가 꺼져 있으면(503) 접수되지 않았다 */
export function analysisBatchErrorText(error: unknown): string {
  if (isApiError(error, 'AI_UNAVAILABLE'))
    return '지금은 분석을 시작할 수 없습니다. 잠시 뒤 다시 시도하세요.'
  return `분석을 시작하지 못했습니다. ${error instanceof Error ? error.message : ''}`.trim()
}

/**
 * 일괄 접수 뒤에도 맡기지 못한 노트가 남았을 때 알림. 계정마다 대기·진행 중인 일괄 작업 수에 상한이 있어
 * 자리가 모자라면 최근에 고친 노트부터 받고 나머지는 넘어간다(오류가 아니다). 다 받았으면 null
 */
export function analysisBatchLeftText(batch: AnalysisBatch): string | null {
  const left = analyzableRest(batch.progress)
  if (left === 0) return null
  return `기다리는 분석이 많아 노트 ${left}개는 맡기지 못했습니다. 앞의 분석이 끝난 뒤 "${ANALYZE_REST_TEXT}"을 다시 눌러 주세요.`
}

export const CONNECTIONS_TITLE = '찾은 연결'
export const CONNECTIONS_EMPTY_TEXT = '아직 찾은 연결이 없습니다.'
export const CONNECTIONS_EMPTY_HINT =
  '노트를 분석하면 노트 사이의 연결을 찾아 최근 순으로 여기에 모읍니다.'
export const NO_NOTES_TEXT = '아직 노트가 없습니다.'
export const NO_NOTES_HINT =
  '예시 노트를 넣으면 노트 사이의 연결을 어떻게 찾는지 바로 볼 수 있습니다. 예시 노트는 한 번에 지울 수 있습니다.'
export const TRY_EXAMPLES_TEXT = '예시 노트로 체험하기'
export const DELETE_EXAMPLES_TEXT = '예시 노트 지우기'
export const DELETE_EXAMPLES_CONFIRM =
  '넣은 예시 노트와 그 분석 결과를 모두 지웁니다. 직접 쓴 노트는 그대로입니다.'
export const EXAMPLES_DELETED_TOAST = '예시 노트를 지웠습니다.'
/** 예시 노트를 하나도 넣지 못했을 때 (200, noteCount 0) */
export const EXAMPLES_NONE_TOAST =
  '예시 노트와 같은 제목의 노트가 이미 있어 새로 넣은 예시 노트가 없습니다.'
export const ANALYZE_REST_TEXT = '남은 노트 분석'
/** 사이드바와 주제 화면에서 이 화면으로 가는 글 */
export const CONNECTIONS_OPEN_ALL_TEXT = '찾은 연결에서 모두 보기'
/** 처음 보이는 항목 수. 나머지는 "N개 더 보기" */
export const CONNECTIONS_PAGE_SIZE = 30
