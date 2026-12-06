// 이해한 결론을 다른 곳에 붙여 넣을 Markdown (찾은 연결, docs #63). 서버 API 없이 카드 내용만으로 만든다.
// 노트에 끌어다 놓을 때의 인용 블록(insertedKnowledge.ts)과 달리 바깥 문서에 붙이는 글이라 라벨 없이 결론과 근거만 둔다.
import type { Recommendation } from '../api'
import { escapeMarkdown } from './insertedKnowledge'

/** 결론을 만드는 데 쓰는 카드의 부분 */
export type CopiedConclusion = Pick<Recommendation, 'conclusion' | 'evidenceA' | 'evidenceB'>

/** 한 줄로 합치고 Markdown 특수문자를 이스케이프한다 (목록 한 줄에 들어가야 한다) */
const plain = (text: string) => escapeMarkdown(text.replace(/\s*\r?\n\s*/g, ' ').trim())

/**
 * 결론 한 문단 + 근거 두 줄 (노트 제목과 근거 문장). 끝에 줄바꿈은 없다.
 *
 * ```
 * **결론** TCP 혼잡 제어도 대기열이 넘치기 전에 보내는 양을 줄인다.
 *
 * - 네트워크 혼잡 제어: 혼잡 창을 줄여 손실을 막는다.
 * - 운영체제 스케줄링: 대기열이 길어지면 들어오는 작업을 늦춘다.
 * ```
 */
export function conclusionMarkdown(r: CopiedConclusion): string {
  return [
    `**결론** ${plain(r.conclusion)}`,
    '',
    `- ${plain(r.evidenceA.noteTitle)}: ${plain(r.evidenceA.quote)}`,
    `- ${plain(r.evidenceB.noteTitle)}: ${plain(r.evidenceB.quote)}`,
  ].join('\n')
}

/** 복사한 뒤 알림 */
export const CONCLUSION_COPIED_TOAST = '결론을 Markdown으로 복사했습니다.'
/** 클립보드를 쓸 수 없을 때 (권한 거부, 보안 연결이 아님) */
export const CONCLUSION_COPY_FAILED_TOAST = '결론을 복사하지 못했습니다.'
