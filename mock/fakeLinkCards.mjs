// @ts-check
import { createHash } from 'node:crypto'
// 연결형 카드(docs #92, 팀 확인 전 제안)의 가짜 데이터. `npm run mock -- --link-cards`일 때만 쓴다.
// 카드 모양은 docs `api/examples/link-cards/card-response-*.json`(내부 AI 예시)을 공개 계약의 Recommendation(kind=link)으로 옮긴 것이다.
//
// 이 옵션이 없으면 이 파일은 쓰이지 않고 모든 응답이 옵션이 생기기 전과 같다.
// 옵션이 있으면:
//   - 기능 플래그 link_cards가 켜진 채로 시작한다(audience developers. 계약의 처음 값은 꺼짐이지만 데모라 켜 둔다).
//     끄면 GET /features의 linkCardsEnabled, 추천·그래프의 kind=link 카드와 link·linkStatus가 모두 사라지고, 그 카드의 id로 답·챗봇을 부르면 404다.
//   - 시작할 때 가짜 노트 4개와 연결형 카드를 만든다(아래 CARDS). 모두 '재시도 정책' 노트가 근거 A다.
//       정상(ready 예시), 경고 둘(warnings 예시, 긴 요약·긴 주소), 출처 없음(externalKnowledge null), 깨진 주소
//     카드 넷 가운데 앞의 셋이 '재시도 정책' 패널에 보이고(노트당 3장) 깨진 주소 카드는 상대 노트 '메시지 큐' 패널에서 본다.
//   - '근거가 사라짐': 이미 '이해함'으로 답한 연결형 카드 하나의 근거 문장이 지금 노트에 없다. 전체 그래프 v2(--graph-v2-demo)의 연결 목록에
//     근거 소실로 보인다. 답 대기 카드의 근거 문장을 노트에서 지우면 그 카드는 목록에서 빠지고, 이미 열어 둔 카드에 답하면 409 RECOMMENDATION_STALE이다.

/**
 * @typedef {{ topic: string, title: string, body: string }} DemoNote
 * @typedef {{ noteA: string, quoteA: string, noteB: string, quoteB: string, conclusion: string,
 *   external: { summary: string, sourceUrl: string } | null, reach: 'derived' | 'extended' | 'hop',
 *   warnings: ('conclusion_may_be_wrong' | 'note_may_be_wrong')[], answered?: string, lostQuote?: string }} DemoCard
 * @typedef {{
 *   listTopics: () => { topics: { id: string, parentId: string | null, name: string }[] },
 *   createTopic: (input: unknown) => { id: string },
 *   listNotes: (params: URLSearchParams) => { notes: { id: string, topicId: string | null, title: string }[] },
 *   createNote: (input: unknown) => { id: string },
 *   getNote: (id: string) => { id: string, title: string, topicId: string | null, body: string, version: number },
 *   registerRecommendation: (card: any, action?: string | null) => void,
 * }} LinkStore server.mjs createStore 중 여기서 쓰는 것
 */

/** 고정 id (UUID 모양). 같은 글이면 늘 같은 id다 @param {string} text */
function demoId(text) {
  const h = createHash('sha1').update(text).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`
}

/** @type {DemoNote[]} */
const NOTES = [
  {
    topic: '네트워크',
    title: '재시도 정책',
    body: [
      '# 재시도 정책',
      '## 타임아웃',
      '클라이언트는 응답 시간이 초과되면 같은 요청을 재전송한다. 재전송 간격은 지수적으로 늘린다.',
      '## 순서',
      '재전송한 요청은 처음 요청보다 늦게 도착할 수 있다. 그래서 서버는 요청이 온 순서를 믿지 않는다.',
    ].join('\n\n'),
  },
  {
    topic: '웹 프로그래밍',
    title: 'HTTP 메서드',
    body: [
      '# HTTP 메서드',
      '## 멱등성',
      '멱등한 연산은 여러 번 실행해도 한 번 실행한 것과 결과가 같다. GET, PUT, DELETE가 멱등하다.',
    ].join('\n\n'),
  },
  {
    topic: '데이터베이스',
    title: '트랜잭션',
    body: [
      '# 트랜잭션',
      '## 원자성',
      '트랜잭션 안의 쓰기는 모두 반영되거나 모두 반영되지 않는다.',
      '## 유일 제약',
      '유일 제약이 걸린 열에 같은 값을 두 번 넣으면 두 번째 쓰기는 실패한다.',
    ].join('\n\n'),
  },
  {
    topic: '분산 시스템',
    title: '메시지 큐',
    body: [
      '# 메시지 큐',
      '## 전달 보장',
      '최소 한 번 전달은 소비자가 확인하지 않은 메시지를 다시 보낸다. 그래서 소비자는 같은 메시지를 두 번 받을 수 있다.',
    ].join('\n\n'),
  },
]

const LONG_SUMMARY =
  'HTTP 명세는 PUT·DELETE를 멱등 메서드로 정하고, 멱등한 요청은 응답을 받기 전에 연결이 끊겨도 자동으로 다시 보내도 된다고 설명한다. ' +
  '반면 POST는 멱등하지 않으므로 클라이언트가 자동으로 다시 보내면 서버에 같은 자원이 두 번 만들어질 수 있고, 그래서 결제처럼 중복이 문제가 되는 API는 ' +
  '요청마다 멱등 키를 받아 같은 키로 다시 온 요청을 한 번만 처리하며, 이미 처리한 요청에는 처음 응답을 그대로 돌려준다. 키를 얼마나 오래 보관할지는 서비스가 정한다.'

const LONG_URL =
  'https://developer.example.com/docs/api/reference/payments/idempotent-requests/retries-and-timeouts/best-practices-for-safely-retrying-requests-without-accidentally-performing-the-same-operation-twice?utm_source=search&utm_medium=web&section=network-errors#idempotency-keys'

/** @type {DemoCard[]} */
const CARDS = [
  {
    // 정상: card-response-ready.json
    noteA: '재시도 정책',
    quoteA: '클라이언트는 응답 시간이 초과되면 같은 요청을 재전송한다.',
    noteB: 'HTTP 메서드',
    quoteB: '멱등한 연산은 여러 번 실행해도 한 번 실행한 것과 결과가 같다.',
    conclusion:
      '타임아웃이 나면 클라이언트는 같은 요청을 다시 보내기 때문에 서버는 같은 요청을 두 번 받을 수 있어요. 쓰기 요청을 멱등하게(여러 번 실행해도 결과가 같게) 만들면 다시 보낸 요청이 중복 결제나 중복 행을 만들지 않아요.',
    external: {
      summary:
        'HTTP 명세는 PUT·DELETE를 멱등 메서드로 정하고, 멱등한 요청은 응답을 받기 전에 연결이 끊겨도 자동으로 다시 보내도 된다고 설명한다.',
      sourceUrl: 'https://www.rfc-editor.org/rfc/rfc9110',
    },
    reach: 'derived',
    warnings: [],
  },
  {
    // 경고 둘: card-response-warnings.json의 경고·reach에 긴 요약과 긴 주소를 붙였다
    noteA: '재시도 정책',
    quoteA: '재전송한 요청은 처음 요청보다 늦게 도착할 수 있다.',
    noteB: '트랜잭션',
    quoteB: '유일 제약이 걸린 열에 같은 값을 두 번 넣으면 두 번째 쓰기는 실패한다.',
    conclusion:
      '늦게 도착한 재전송 요청이 같은 주문 번호로 행을 넣으면 유일 제약이 두 번째 쓰기를 막아 중복 주문이 생기지 않아요. 다만 재전송은 시간 초과가 아니라 연결이 끊겼을 때도 일어날 수 있어요.',
    external: { summary: LONG_SUMMARY, sourceUrl: LONG_URL },
    reach: 'hop',
    warnings: ['note_may_be_wrong', 'conclusion_may_be_wrong'],
  },
  {
    // 출처 없음: 계약상 연결형 카드는 늘 출처가 있지만, 없어도 카드가 깨지지 않는지 본다
    noteA: '재시도 정책',
    quoteA: '그래서 서버는 요청이 온 순서를 믿지 않는다.',
    noteB: '메시지 큐',
    quoteB: '그래서 소비자는 같은 메시지를 두 번 받을 수 있다.',
    conclusion:
      '요청도 메시지도 두 번 오거나 순서가 바뀌어 올 수 있으니, 받는 쪽은 처리한 요청의 id를 기억해 두고 같은 id가 다시 오면 건너뛰어야 해요.',
    external: null,
    reach: 'extended',
    warnings: [],
  },
  {
    // 깨진 주소: http·https가 아닌 주소는 링크로 열지 않고 글로만 보인다
    noteA: '메시지 큐',
    quoteA: '최소 한 번 전달은 소비자가 확인하지 않은 메시지를 다시 보낸다.',
    noteB: '트랜잭션',
    quoteB: '트랜잭션 안의 쓰기는 모두 반영되거나 모두 반영되지 않는다.',
    conclusion:
      '메시지를 처리한 결과와 "처리함" 표시를 한 트랜잭션으로 쓰면, 같은 메시지가 다시 와도 표시를 보고 건너뛸 수 있어요.',
    external: {
      summary: '트랜잭셔널 아웃박스는 업무 데이터와 보낼 메시지를 한 트랜잭션에 함께 쓴다.',
      sourceUrl: 'ht!tp:/broken url',
    },
    reach: 'derived',
    warnings: ['conclusion_may_be_wrong'],
  },
  {
    // 근거가 사라짐: '이해함'으로 답했고 근거 문장이 지금 노트에 없다 (그래프 v2 연결의 근거 소실)
    noteA: '재시도 정책',
    quoteA: '재전송 간격은 지수적으로 늘린다.',
    noteB: 'HTTP 메서드',
    quoteB: 'GET, PUT, DELETE가 멱등하다.',
    lostQuote: '재전송 간격은 고정된 값으로 둔다.',
    conclusion:
      '재전송 간격을 늘려도 POST는 멱등하지 않아 다시 보내면 중복이 생길 수 있어요. 자동 재전송은 멱등한 메서드에만 두는 것이 안전해요.',
    external: {
      summary:
        '지수 백오프는 재시도할 때마다 기다리는 시간을 두 배로 늘려 서버에 몰리는 요청을 줄인다.',
      sourceUrl: 'https://example.com/exponential-backoff',
    },
    reach: 'extended',
    warnings: [],
    answered: 'understood',
  },
]

/**
 * 기능 플래그 link_cards와 같은 세 단계 플래그는 fakeAnalogy.mjs의 createAnalogyFlag(now, 'link_cards')를 쓴다.
 * 가짜 노트와 연결형 카드를 저장소에 만들고 추천 흉내에 등록한다. 같은 이름의 최상위 주제나 같은 주제 안의 같은 제목 노트가
 * 이미 있으면 그것을 쓴다(본문은 그대로이고 근거 문장이 없으면 그 카드는 근거가 사라진 카드가 된다).
 * @param {LinkStore} store
 */
export function seedLinkCardsDemo(store) {
  /** @param {string} name */
  const rootId = (name) => {
    const found = store.listTopics().topics.find((t) => t.parentId === null && t.name === name)
    return found ? found.id : store.createTopic({ name, parentId: null }).id
  }
  /** @type {Map<string, string>} 노트 제목 → 저장소 노트 id */
  const noteIds = new Map()
  for (const n of NOTES) {
    const topicId = rootId(n.topic)
    const existing = store
      .listNotes(new URLSearchParams({ topicId }))
      .notes.find((x) => x.title === n.title && x.topicId === topicId)
    noteIds.set(
      n.title,
      existing ? existing.id : store.createNote({ title: n.title, topicId, body: n.body }).id,
    )
  }

  /** 근거. 본문에 없는 문장이면 위치를 0으로 둔다 (근거가 사라진 카드) @param {string} title @param {string} quote */
  const evidence = (title, quote) => {
    const note = store.getNote(/** @type {string} */ (noteIds.get(title)))
    const start = Math.max(0, note.body.indexOf(quote))
    return {
      noteId: note.id,
      noteTitle: note.title,
      noteVersion: note.version,
      startOffset: start,
      endOffset: start + quote.length,
      quote,
    }
  }

  for (const c of CARDS) {
    store.registerRecommendation(
      {
        id: demoId(`link|${c.noteA}|${c.noteB}|${c.conclusion}`),
        revision: 1,
        freshness: 'current',
        kind: 'link',
        evidenceA: evidence(c.noteA, c.lostQuote ?? c.quoteA),
        evidenceB: evidence(c.noteB, c.quoteB),
        externalKnowledge: c.external,
        conclusion: c.conclusion,
        relatedKeywords: [],
        link: { reach: c.reach, warnings: c.warnings },
      },
      c.answered ?? null,
    )
  }
}
