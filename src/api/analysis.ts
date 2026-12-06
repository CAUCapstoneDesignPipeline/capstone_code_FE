// 분석 진행 현황과 일괄 접수 (docs #63, 팀 확인 전 제안).
//
// 계약: docs `api/openapi.yaml`의 `GET /analysis/progress`, `POST /analysis/batch`, 규칙은 `api/rules.md`의
// "분석 진행 현황", "일괄 분석 접수와 분석 순서". 둘 다 기능 플래그 connections_home과 folder_link가 모두 꺼진 계정에는
// 404 NOT_FOUND다(본문이 틀려도 404). 그래서 앱은 `Features.connectionsHomeEnabled`나 `folderLinkEnabled`가 true일 때만 부른다.
import { request } from './client'
import type { AnalysisBatch, AnalysisProgress } from './types'

/** 노트 수로 센 분석 현황. 작업을 만들거나 바꾸지 않는다. AI가 꺼져 있어도 저장된 값으로 답한다 */
export function getAnalysisProgress(signal?: AbortSignal): Promise<AnalysisProgress> {
  return request('GET', '/analysis/progress', { signal })
}

/**
 * 노트를 한꺼번에 분석 대기열에 넣는다 (202). noteIds를 주지 않으면 지금 본문이 분석되지 않았고 대기·진행 중이 아닌 내 노트 전부다.
 * 빈 본문·50,000자 초과·이미 분석됨·이미 대기 중인 노트는 오류 없이 넘어가므로 accepted가 0이어도 성공이다.
 * noteIds는 1~500개이고 중복이 없어야 한다(400). 남의 노트가 섞이면 404, AI가 꺼져 있으면 503 AI_UNAVAILABLE이다
 */
export function requestAnalysisBatch(noteIds?: string[]): Promise<AnalysisBatch> {
  return request('POST', '/analysis/batch', noteIds === undefined ? {} : { body: { noteIds } })
}
