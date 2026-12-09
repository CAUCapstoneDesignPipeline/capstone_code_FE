// 테스트 전용 자료. 앱 코드에서 불러오지 않는다.
// 연결형 카드의 예시 (docs api/openapi.yaml 추천 작업 조회의 link 예시와 api/examples/link-cards/card-response-ready·warnings.json).
import type {
  ExternalKnowledge,
  OpenRecommendation,
  Recommendation,
  RecommendationLink,
} from '../api'
import { evidence } from './analogyFixture'

export const RETRY_ID = '8a1d2f60-3c4b-4d8e-9f10-2b3c4d5e6f70'
export const HTTP_ID = '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f'

export const LINK_CONCLUSION =
  '타임아웃이 나면 클라이언트는 같은 요청을 다시 보내기 때문에 서버는 같은 요청을 두 번 받을 수 있어요. 쓰기 요청을 멱등하게(여러 번 실행해도 결과가 같게) 만들면 다시 보낸 요청이 중복 결제나 중복 행을 만들지 않아요.'

export const LINK_SOURCE: ExternalKnowledge = {
  summary:
    'HTTP 명세는 PUT·DELETE를 멱등 메서드로 정하고, 멱등한 요청은 응답을 받기 전에 연결이 끊겨도 자동으로 다시 보내도 된다고 설명한다.',
  sourceUrl: 'https://www.rfc-editor.org/rfc/rfc9110',
}

/** 계약대로 기존 필드를 채운 연결형 카드: A = 재시도 정책(지금 노트), B = HTTP 메서드, 외부 지식 = 첫 웹 출처 */
export function linkCard(
  id = 'ln-1',
  link: RecommendationLink = { reach: 'derived', warnings: [] },
  externalKnowledge: ExternalKnowledge | null = LINK_SOURCE,
): Recommendation {
  return {
    id,
    revision: 1,
    freshness: 'current',
    kind: 'link',
    evidenceA: evidence(
      RETRY_ID,
      '재시도 정책',
      '클라이언트는 응답 시간이 초과되면 같은 요청을 재전송한다.',
    ),
    evidenceB: evidence(
      HTTP_ID,
      'HTTP 메서드',
      '멱등한 연산은 여러 번 실행해도 한 번 실행한 것과 결과가 같다.',
    ),
    externalKnowledge,
    conclusion: LINK_CONCLUSION,
    relatedKeywords: [],
    link,
  }
}

/** 목록(GET /recommendations)의 항목 모양 */
export function openLink(...args: Parameters<typeof linkCard>): OpenRecommendation {
  return {
    ...linkCard(...args),
    status: 'pending',
    topicA: { id: 'net', name: '네트워크' },
    topicB: { id: 'web', name: '웹 프로그래밍' },
    createdAt: '2026-12-09T05:12:20Z',
    answeredSameNotes: 0,
  }
}
