// 예시 노트 (docs #63, 팀 확인 전 제안). 노트가 없는 사용자가 연결을 바로 볼 수 있게 팀이 쓴 CS 노트 묶음을 계정에 넣는다.
//
// 넣기는 기능 플래그 connections_home이 꺼진 계정에 404 NOT_FOUND다. 지우기는 플래그를 보지 않는다(만든 것을 치울 수 있어야 한다).
// 넣기는 분석 작업을 만들지 않으므로 앱이 이어서 requestAnalysisBatch를 보낸다.
import { request } from './client'
import type { ExampleNotes } from './types'

/** 묶음을 계정의 노트로 복사한다. 이미 예시 노트가 있으면 더 넣지 않고 지금 수를 준다 (201 또는 200) */
export function installExampleNotes(): Promise<ExampleNotes> {
  return request('POST', '/example-notes')
}

/** 계정의 예시 노트를 모두 지운다. 고친 것도 지우고, 넣기가 만든 주제는 비었을 때만 지운다. 없어도 204 */
export function deleteExampleNotes(): Promise<void> {
  return request('DELETE', '/example-notes')
}
