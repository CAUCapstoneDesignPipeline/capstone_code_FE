// 테스트 전용 자료. 앱 코드에서 불러오지 않는다.
// 비슷한 개념 카드의 예시 (docs api/openapi.yaml RecommendationAnalogy의 example, 제안서 2장의 이더넷 ↔ Round Robin).
import type {
  OpenRecommendation,
  Recommendation,
  RecommendationAnalogy,
  RecommendationEvidence,
} from '../api'

export const ETHERNET_ID = '543e9018-3291-5bf1-bf67-b0e8757f8b4f'
export const SCHEDULING_ID = '4f73a57d-08ef-57d4-bcea-0c490c096add'

export function evidence(noteId: string, noteTitle: string, quote: string): RecommendationEvidence {
  return { noteId, noteTitle, noteVersion: 3, startOffset: 0, endOffset: quote.length, quote }
}

const a = (quote: string) => evidence(ETHERNET_ID, '이더넷', quote)
const b = (quote: string) => evidence(SCHEDULING_ID, 'CPU 스케줄링', quote)

/** A = 이더넷(네트워크), B = CPU 스케줄링(운영체제) */
export const ANALOGY: RecommendationAnalogy = {
  idea: '먼저 자원을 잡은 쪽이 계속 쓰지 못하도록 한 번에 쓸 수 있는 양에 상한을 두고, 상한에 닿으면 다른 쪽에 기회를 준다.',
  mappings: [
    {
      itemA: '버스',
      itemB: 'CPU',
      evidenceA: a('여러 노드가 버스 하나를 함께 쓴다.'),
      evidenceB: b('FCFS에서는 먼저 온 프로세스가 끝날 때까지 CPU를 쓴다.'),
    },
    {
      itemA: '프레임 길이 상한 1500바이트',
      itemB: 'time quantum',
      evidenceA: a('프레임 길이를 1500바이트로 제한하고'),
      evidenceB: b('time quantum이 끝나면 실행 중인 프로세스를 선점하고'),
    },
  ],
  difference:
    'Round Robin은 ready queue의 다음 프로세스에 CPU를 주지만, 이더넷은 프레임 하나를 보낸 뒤 모든 노드가 다시 경쟁한다.',
  headingPathA: ['이더넷', '프레임 길이 상한'],
  headingPathB: ['CPU 스케줄링', 'Round Robin'],
}

/** 계약대로 기존 필드를 채운 비슷한 개념 카드: conclusion = idea, 근거 = 첫 대응 항목의 근거 */
export function analogyCard(id = 'an-1', analogy = ANALOGY): Recommendation {
  return {
    id,
    revision: 1,
    freshness: 'current',
    evidenceA: analogy.mappings[0].evidenceA,
    evidenceB: analogy.mappings[0].evidenceB,
    externalKnowledge: null,
    conclusion: analogy.idea,
    relatedKeywords: [],
    kind: 'analogy',
    analogy,
  }
}

/** 목록(GET /recommendations)의 항목 모양 */
export function openAnalogy(id = 'an-1', analogy = ANALOGY): OpenRecommendation {
  return {
    ...analogyCard(id, analogy),
    status: 'pending',
    topicA: { id: 'net', name: '네트워크' },
    topicB: { id: 'os', name: '운영체제' },
    createdAt: '2026-12-01T00:00:00Z',
    answeredSameNotes: 0,
  }
}
