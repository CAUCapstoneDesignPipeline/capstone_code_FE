// docs `api/fixtures/graph-v2/bridges.example.json`과 같은 예시 응답. 캔버스 개발과 테스트의 고정 데이터로 쓴다.
import type { BridgeGraph } from '../../api/bridges'

export const BRIDGE_GRAPH_EXAMPLE: BridgeGraph = {
  topics: [
    {
      id: 'd209413c-3628-5cd4-b731-b8d6d3e4f152',
      name: '운영체제',
      noteCount: 8,
      crossCount: 5,
      internalCount: 1,
      confusedCount: 1,
    },
    {
      id: '93f556b9-1326-5255-b357-c943b16731c2',
      name: '데이터베이스',
      noteCount: 6,
      crossCount: 5,
      internalCount: 1,
      confusedCount: 1,
    },
    {
      id: 'bfdce372-6158-5ad5-91e9-a3e3b712f87a',
      name: '네트워크',
      noteCount: 5,
      crossCount: 4,
      internalCount: 0,
      confusedCount: 0,
    },
    {
      id: '12a90766-9274-547d-843f-f9debf0fc1d8',
      name: '알고리즘·자료구조',
      noteCount: 7,
      crossCount: 4,
      internalCount: 0,
      confusedCount: 1,
    },
    {
      id: '9c00b054-e3fd-5f6a-8a80-0f16b44f92c3',
      name: '보안',
      noteCount: 3,
      crossCount: 2,
      internalCount: 0,
      confusedCount: 1,
    },
    {
      id: '05889df7-3cbf-5bd3-886c-4c7aa02b1ac5',
      name: '인공지능',
      noteCount: 4,
      crossCount: 1,
      internalCount: 0,
      confusedCount: 0,
    },
    {
      id: 'cb0a56b9-6356-5a97-a224-bc9df55274d9',
      name: '소프트웨어공학',
      noteCount: 4,
      crossCount: 0,
      internalCount: 0,
      confusedCount: 0,
    },
    {
      id: '3a75d86e-318f-5966-a352-753a1aac510a',
      name: '데이터사이언스',
      noteCount: 2,
      crossCount: 0,
      internalCount: 0,
      confusedCount: 0,
    },
  ],
  unassigned: {
    noteCount: 1,
    crossCount: 1,
    internalCount: 0,
    confusedCount: 0,
  },
  bridges: [
    {
      id: '948b2995-58b4-5006-9254-78b29fabf388',
      revision: 2,
      status: 'understood',
      answeredAt: '2026-11-30T05:12:00Z',
      conclusion:
        'DB와 OS가 같은 페이지를 각자 캐시하면 메모리를 두 번 쓴다. 그래서 DB는 O_DIRECT로 OS 캐시를 건너뛴다.',
      relatedKeywords: ['버퍼 풀', '페이지 캐시', '이중 버퍼링'],
      a: {
        topic: {
          id: '93f556b9-1326-5255-b357-c943b16731c2',
          name: '데이터베이스',
        },
        evidence: {
          noteId: '8593d453-6055-5ae2-958e-a4da88df99d3',
          noteTitle: 'WAL과 버퍼 풀',
          noteVersion: 2,
          startOffset: 12,
          endOffset: 51,
          quote: 'InnoDB는 버퍼 풀에 페이지를 올려 두고 변경을 먼저 로그에 쓴다.',
        },
      },
      b: {
        topic: {
          id: 'd209413c-3628-5cd4-b731-b8d6d3e4f152',
          name: '운영체제',
        },
        evidence: {
          noteId: '43582967-49b1-5bcf-ae49-abbf86608912',
          noteTitle: '페이지 캐시',
          noteVersion: 4,
          startOffset: 72,
          endOffset: 111,
          quote: '커널은 읽은 파일 블록을 페이지 캐시에 남겨 다음 읽기를 빠르게 한다.',
        },
      },
      externalKnowledge: {
        summary:
          'InnoDB는 innodb_flush_method=O_DIRECT로 데이터 파일의 OS 캐시 사용을 피할 수 있다.',
        sourceUrl: 'https://dev.mysql.com/doc/refman/8.4/en/innodb-parameters.html',
      },
      crossTopic: true,
      evidenceLost: false,
    },
    {
      id: '5d6c5659-9ebc-5825-b428-e35927b59249',
      revision: 1,
      status: 'confused',
      answeredAt: '2026-11-29T11:40:00Z',
      conclusion:
        '단순 LRU는 한 번의 큰 스캔에 오염된다. DB 버퍼 풀이 목록을 young·old로 나누는 이유다.',
      relatedKeywords: ['LRU', '버퍼 풀'],
      a: {
        topic: {
          id: 'd209413c-3628-5cd4-b731-b8d6d3e4f152',
          name: '운영체제',
        },
        evidence: {
          noteId: '3f569073-2338-513e-9d54-d78a0185ecc9',
          noteTitle: '페이지 교체 알고리즘',
          noteVersion: 3,
          startOffset: 24,
          endOffset: 52,
          quote: 'LRU는 가장 오래 쓰이지 않은 페이지를 내보낸다.',
        },
      },
      b: {
        topic: {
          id: '93f556b9-1326-5255-b357-c943b16731c2',
          name: '데이터베이스',
        },
        evidence: {
          noteId: '2c50e6e8-ea41-58fe-8aba-159b3824f63d',
          noteTitle: '버퍼 관리',
          noteVersion: 2,
          startOffset: 84,
          endOffset: 121,
          quote: '테이블 전체 스캔은 버퍼 풀의 자주 쓰는 페이지를 밀어낼 수 있다.',
        },
      },
      externalKnowledge: null,
      crossTopic: true,
      evidenceLost: false,
    },
    {
      id: 'bf8a2549-bd61-5990-be2a-fb11d32f8bb6',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-11-28T08:03:00Z',
      conclusion:
        '행 잠금도 순환 대기를 만들 수 있어 DB는 대기 그래프로 교착을 찾아 한쪽을 되돌린다.',
      relatedKeywords: ['교착 상태', '잠금'],
      a: {
        topic: {
          id: '93f556b9-1326-5255-b357-c943b16731c2',
          name: '데이터베이스',
        },
        evidence: {
          noteId: '3312f7f3-d947-5ffa-b2ec-7ebeccc107e9',
          noteTitle: '트랜잭션 격리 수준',
          noteVersion: 4,
          startOffset: 36,
          endOffset: 69,
          quote: '잠금은 두 트랜잭션이 같은 행을 동시에 고치지 못하게 한다.',
        },
      },
      b: {
        topic: {
          id: 'd209413c-3628-5cd4-b731-b8d6d3e4f152',
          name: '운영체제',
        },
        evidence: {
          noteId: '89c4927d-6966-5c52-8bee-06f95d181d55',
          noteTitle: '교착 상태',
          noteVersion: 3,
          startOffset: 96,
          endOffset: 129,
          quote: '교착 상태는 점유 대기와 순환 대기가 함께 있을 때 생긴다.',
        },
      },
      externalKnowledge: null,
      crossTopic: true,
      evidenceLost: false,
    },
    {
      id: '5692f482-0913-50cc-96d9-080402e812b3',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-11-27T02:15:00Z',
      conclusion: '커밋의 내구성은 fsync가 실제로 디스크까지 쓰는지에 달려 있다.',
      relatedKeywords: ['fsync', 'WAL'],
      a: {
        topic: {
          id: 'd209413c-3628-5cd4-b731-b8d6d3e4f152',
          name: '운영체제',
        },
        evidence: {
          noteId: '7e55138b-8253-52a6-a788-a54ad454f3ad',
          noteTitle: 'fsync와 내구성',
          noteVersion: 2,
          startOffset: 48,
          endOffset: 87,
          quote: 'write는 커널 버퍼에 쓰고 돌아오며 디스크 반영은 나중에 일어난다.',
        },
      },
      b: {
        topic: {
          id: '93f556b9-1326-5255-b357-c943b16731c2',
          name: '데이터베이스',
        },
        evidence: {
          noteId: '8593d453-6055-5ae2-958e-a4da88df99d3',
          noteTitle: 'WAL과 버퍼 풀',
          noteVersion: 4,
          startOffset: 108,
          endOffset: 138,
          quote: '커밋은 로그가 디스크에 닿은 뒤에야 끝난 것으로 본다.',
        },
      },
      externalKnowledge: {
        summary: 'PostgreSQL은 wal_sync_method로 WAL을 디스크에 밀어내는 방법을 고른다.',
        sourceUrl: 'https://www.postgresql.org/docs/current/runtime-config-wal.html',
      },
      crossTopic: true,
      evidenceLost: false,
    },
    {
      id: '249c5cdc-0478-58c3-bcda-5353e11a3cc0',
      revision: 2,
      status: 'understood',
      answeredAt: '2026-11-26T13:30:00Z',
      conclusion:
        '혼잡 제어는 망을, 흐름 제어는 받는 쪽 커널 버퍼를 지킨다. 둘 중 작은 창이 보내는 양을 정한다.',
      relatedKeywords: ['혼잡 창', '수신 창'],
      a: {
        topic: {
          id: 'bfdce372-6158-5ad5-91e9-a3e3b712f87a',
          name: '네트워크',
        },
        evidence: {
          noteId: 'c5c1b41b-8fb1-53f0-a49b-1f3758243813',
          noteTitle: 'TCP 혼잡 제어',
          noteVersion: 3,
          startOffset: 60,
          endOffset: 83,
          quote: '혼잡 창은 손실이 생기면 절반으로 줄인다.',
        },
      },
      b: {
        topic: {
          id: 'd209413c-3628-5cd4-b731-b8d6d3e4f152',
          name: '운영체제',
        },
        evidence: {
          noteId: 'ce8e5e17-16d4-5e63-ad61-ee20284f39d8',
          noteTitle: '소켓 버퍼',
          noteVersion: 2,
          startOffset: 120,
          endOffset: 148,
          quote: '수신 버퍼가 차면 커널은 창 크기를 0으로 알린다.',
        },
      },
      externalKnowledge: null,
      crossTopic: true,
      evidenceLost: false,
    },
    {
      id: 'cc3c65eb-5b5c-54f9-aa6e-aa61a73a214d',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-11-25T09:00:00Z',
      conclusion: 'TLS는 공개 키 암호로 세션 키를 나눈 뒤 빠른 대칭 키 암호로 본문을 보호한다.',
      relatedKeywords: ['TLS', '세션 키'],
      a: {
        topic: {
          id: 'bfdce372-6158-5ad5-91e9-a3e3b712f87a',
          name: '네트워크',
        },
        evidence: {
          noteId: '302d00c8-25f0-50ff-b56d-88e2d08cb625',
          noteTitle: 'TLS 핸드셰이크',
          noteVersion: 4,
          startOffset: 72,
          endOffset: 96,
          quote: '서버는 인증서로 자신의 공개 키를 증명한다.',
        },
      },
      b: {
        topic: {
          id: '9c00b054-e3fd-5f6a-8a80-0f16b44f92c3',
          name: '보안',
        },
        evidence: {
          noteId: 'e1c1ef74-0fce-5777-bf3f-4f360752484f',
          noteTitle: '공개 키 암호',
          noteVersion: 3,
          startOffset: 132,
          endOffset: 166,
          quote: '공개 키로 암호화한 값은 짝이 되는 개인 키로만 풀 수 있다.',
        },
      },
      externalKnowledge: {
        summary: 'TLS 1.3은 핸드셰이크에서 (EC)DHE로 키를 합의한다.',
        sourceUrl: 'https://www.rfc-editor.org/rfc/rfc8446',
      },
      crossTopic: true,
      evidenceLost: false,
    },
    {
      id: '717b6c5c-d8a7-5dbe-9c42-7990ed587c25',
      revision: 1,
      status: 'confused',
      answeredAt: '2026-11-24T16:45:00Z',
      conclusion:
        '충돌을 고를 수 있는 해시를 쓰면 공격자가 해시 테이블을 느리게 만들 수 있다(해시 플러딩).',
      relatedKeywords: ['해시 충돌', '해시 플러딩'],
      a: {
        topic: {
          id: '9c00b054-e3fd-5f6a-8a80-0f16b44f92c3',
          name: '보안',
        },
        evidence: {
          noteId: '01f311bf-6ce1-5de8-8f53-2c62dd0d70d9',
          noteTitle: '해시 함수',
          noteVersion: 2,
          startOffset: 84,
          endOffset: 120,
          quote: '암호학적 해시는 같은 출력을 내는 두 입력을 찾기 어려워야 한다.',
        },
      },
      b: {
        topic: {
          id: '12a90766-9274-547d-843f-f9debf0fc1d8',
          name: '알고리즘·자료구조',
        },
        evidence: {
          noteId: '2f66ea28-ebd1-54bd-a47e-08839a129145',
          noteTitle: '해시 테이블',
          noteVersion: 4,
          startOffset: 144,
          endOffset: 176,
          quote: '해시 테이블은 충돌이 몰리면 탐색이 O(n)으로 느려진다.',
        },
      },
      externalKnowledge: null,
      crossTopic: true,
      evidenceLost: false,
    },
    {
      id: '5479c139-22fd-5ba9-a13e-8f426eb86aff',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-11-23T07:20:00Z',
      conclusion: 'B-트리의 노드 크기를 디스크 페이지에 맞추면 높이가 곧 디스크 읽기 횟수가 된다.',
      relatedKeywords: ['B-트리', '인덱스'],
      a: {
        topic: {
          id: '12a90766-9274-547d-843f-f9debf0fc1d8',
          name: '알고리즘·자료구조',
        },
        evidence: {
          noteId: '3d83a5a1-a8d4-5e87-92a7-75619266276b',
          noteTitle: 'B-트리',
          noteVersion: 3,
          startOffset: 96,
          endOffset: 126,
          quote: 'B-트리는 노드 하나에 키를 많이 담아 높이를 낮춘다.',
        },
      },
      b: {
        topic: {
          id: '93f556b9-1326-5255-b357-c943b16731c2',
          name: '데이터베이스',
        },
        evidence: {
          noteId: '4010e28c-da7f-5a85-b6db-effff64dd8c4',
          noteTitle: '인덱스',
          noteVersion: 2,
          startOffset: 156,
          endOffset: 186,
          quote: '인덱스 탐색 비용은 읽는 디스크 페이지 수에 비례한다.',
        },
      },
      externalKnowledge: null,
      crossTopic: true,
      evidenceLost: false,
    },
    {
      id: '7a6f0e2a-115a-53d8-9bab-942853908346',
      revision: 2,
      status: 'understood',
      answeredAt: '2026-11-22T10:10:00Z',
      conclusion: 'OSPF는 망 지도 위에서 다익스트라를 돌려 최단 경로 표를 만든다.',
      relatedKeywords: ['다익스트라', 'OSPF'],
      a: {
        topic: {
          id: '12a90766-9274-547d-843f-f9debf0fc1d8',
          name: '알고리즘·자료구조',
        },
        evidence: {
          noteId: '84391fe7-e314-54a0-86ca-80778e78e015',
          noteTitle: '그래프 탐색',
          noteVersion: 4,
          startOffset: 108,
          endOffset: 136,
          quote: '다익스트라는 가장 가까운 정점부터 거리를 확정한다.',
        },
      },
      b: {
        topic: {
          id: 'bfdce372-6158-5ad5-91e9-a3e3b712f87a',
          name: '네트워크',
        },
        evidence: {
          noteId: 'c8dfc6a5-943f-5f06-a61c-73bbe048c54a',
          noteTitle: '라우팅',
          noteVersion: 3,
          startOffset: 168,
          endOffset: 200,
          quote: '링크 상태 라우팅은 모든 라우터가 같은 망 지도를 가진다.',
        },
      },
      externalKnowledge: null,
      crossTopic: true,
      evidenceLost: false,
    },
    {
      id: '323ab5aa-1af2-550e-bc63-0be66bdb3aa1',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-11-21T04:55:00Z',
      conclusion:
        '경사 하강법은 지금 자리의 기울기만 보는 탐욕적 탐색이라 지역 최솟값에 멈출 수 있다.',
      relatedKeywords: ['경사 하강법', '지역 최솟값'],
      a: {
        topic: {
          id: '05889df7-3cbf-5bd3-886c-4c7aa02b1ac5',
          name: '인공지능',
        },
        evidence: {
          noteId: 'dafbcd9b-ea6a-58aa-8ecf-b8eea2ac3c89',
          noteTitle: '경사 하강법',
          noteVersion: 2,
          startOffset: 120,
          endOffset: 137,
          quote: '학습률이 크면 손실이 발산한다.',
        },
      },
      b: {
        topic: {
          id: '12a90766-9274-547d-843f-f9debf0fc1d8',
          name: '알고리즘·자료구조',
        },
        evidence: {
          noteId: '7d3799ef-2c0e-5d7f-af9b-06b9454202a2',
          noteTitle: '탐욕 알고리즘',
          noteVersion: 4,
          startOffset: 180,
          endOffset: 209,
          quote: '탐욕 알고리즘은 지금 가장 좋아 보이는 선택을 한다.',
        },
      },
      externalKnowledge: null,
      crossTopic: true,
      evidenceLost: false,
    },
    {
      id: '4ed6743d-48a0-5ce9-9ec0-31511b9a879e',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-11-20T12:00:00Z',
      conclusion: '시간 조각이 짧으면 응답은 빨라지지만 문맥 교환 비용이 처리량을 깎는다.',
      relatedKeywords: ['시간 조각', '문맥 교환'],
      a: {
        topic: {
          id: 'd209413c-3628-5cd4-b731-b8d6d3e4f152',
          name: '운영체제',
        },
        evidence: {
          noteId: '15b7821a-335b-5e12-a967-7dc64fed3528',
          noteTitle: '스케줄링',
          noteVersion: 3,
          startOffset: 132,
          endOffset: 161,
          quote: '라운드 로빈은 각 프로세스에 같은 시간 조각을 준다.',
        },
      },
      b: {
        topic: {
          id: 'd209413c-3628-5cd4-b731-b8d6d3e4f152',
          name: '운영체제',
        },
        evidence: {
          noteId: '9e4af382-9c51-571b-abab-48e115657672',
          noteTitle: '문맥 교환',
          noteVersion: 2,
          startOffset: 192,
          endOffset: 224,
          quote: '문맥 교환마다 레지스터와 캐시 상태를 바꾸는 비용이 든다.',
        },
      },
      externalKnowledge: null,
      crossTopic: false,
      evidenceLost: false,
    },
    {
      id: '5eb4b342-955b-56f8-928b-c2a2aac21a65',
      revision: 1,
      status: 'understood',
      answeredAt: '2026-11-19T06:30:00Z',
      conclusion: '정규화로 줄인 중복은 읽을 때의 조인 비용으로 돌아온다.',
      relatedKeywords: ['정규화', '조인'],
      a: {
        topic: {
          id: '93f556b9-1326-5255-b357-c943b16731c2',
          name: '데이터베이스',
        },
        evidence: {
          noteId: '4b6f0517-c325-5db7-a0c2-f4e9f5aa4419',
          noteTitle: '정규화',
          noteVersion: 4,
          startOffset: 144,
          endOffset: 167,
          quote: '정규화는 같은 사실을 한 곳에만 저장한다.',
        },
      },
      b: {
        topic: {
          id: '93f556b9-1326-5255-b357-c943b16731c2',
          name: '데이터베이스',
        },
        evidence: {
          noteId: '28a20b20-b079-523b-a41f-7bf13f67aa75',
          noteTitle: '조인',
          noteVersion: 3,
          startOffset: 204,
          endOffset: 226,
          quote: '조인은 나뉜 테이블을 키로 다시 잇는다.',
        },
      },
      externalKnowledge: null,
      crossTopic: false,
      evidenceLost: false,
    },
    {
      id: '6312696b-62f6-5ef8-8928-2a9fabc75060',
      revision: 2,
      status: 'understood',
      answeredAt: '2026-11-18T03:05:00Z',
      conclusion: 'DNS 레코드를 바꿔도 TTL이 지나야 모든 사용자에게 닿는다.',
      relatedKeywords: ['TTL', '캐시 무효화'],
      a: {
        topic: {
          id: 'bfdce372-6158-5ad5-91e9-a3e3b712f87a',
          name: '네트워크',
        },
        evidence: {
          noteId: '8acb50a2-aef8-5db2-9567-4e4c4ca46cbd',
          noteTitle: 'DNS',
          noteVersion: 2,
          startOffset: 156,
          endOffset: 176,
          quote: 'DNS 응답은 TTL 동안 캐시된다.',
        },
      },
      b: {
        topic: {
          id: 'none',
          name: '미분류',
        },
        evidence: {
          noteId: 'e0eb26b8-e505-5ab6-82cb-f24f0a06c406',
          noteTitle: '캐시 메모',
          noteVersion: 4,
          startOffset: 216,
          endOffset: 244,
          quote: '캐시는 원본이 바뀌어도 만료 전까지 옛 값을 준다.',
        },
      },
      externalKnowledge: null,
      crossTopic: true,
      evidenceLost: false,
    },
  ],
  pending: [
    {
      a: { id: '05889df7-3cbf-5bd3-886c-4c7aa02b1ac5', name: '인공지능' },
      b: { id: '3a75d86e-318f-5966-a352-753a1aac510a', name: '데이터사이언스' },
      count: 3,
      crossTopic: true,
    },
    {
      a: { id: '9c00b054-e3fd-5f6a-8a80-0f16b44f92c3', name: '보안' },
      b: { id: 'd209413c-3628-5cd4-b731-b8d6d3e4f152', name: '운영체제' },
      count: 2,
      crossTopic: true,
    },
    {
      a: { id: 'bfdce372-6158-5ad5-91e9-a3e3b712f87a', name: '네트워크' },
      b: { id: 'bfdce372-6158-5ad5-91e9-a3e3b712f87a', name: '네트워크' },
      count: 1,
      crossTopic: false,
    },
  ],
  pendingNotes: [
    {
      a: {
        noteId: '105b4857-dfe9-5999-a189-63add01caa5f',
        noteTitle: '시스템 콜',
        topic: {
          id: 'd209413c-3628-5cd4-b731-b8d6d3e4f152',
          name: '운영체제',
        },
      },
      b: {
        noteId: '76dfe49b-8e66-53f3-b51c-ad94c791c7fd',
        noteTitle: '권한 상승',
        topic: {
          id: '9c00b054-e3fd-5f6a-8a80-0f16b44f92c3',
          name: '보안',
        },
      },
      count: 2,
    },
    {
      a: {
        noteId: '7ce212e5-e542-502d-8c62-f231fb14cdce',
        noteTitle: '교차 검증',
        topic: {
          id: '3a75d86e-318f-5966-a352-753a1aac510a',
          name: '데이터사이언스',
        },
      },
      b: {
        noteId: 'd8c89eeb-1fa9-548a-8616-1e8f51e09c02',
        noteTitle: '과적합과 정규화',
        topic: {
          id: '05889df7-3cbf-5bd3-886c-4c7aa02b1ac5',
          name: '인공지능',
        },
      },
      count: 2,
    },
    {
      a: {
        noteId: 'c5c1b41b-8fb1-53f0-a49b-1f3758243813',
        noteTitle: 'TCP 혼잡 제어',
        topic: {
          id: 'bfdce372-6158-5ad5-91e9-a3e3b712f87a',
          name: '네트워크',
        },
      },
      b: {
        noteId: 'c8dfc6a5-943f-5f06-a61c-73bbe048c54a',
        noteTitle: '라우팅',
        topic: {
          id: 'bfdce372-6158-5ad5-91e9-a3e3b712f87a',
          name: '네트워크',
        },
      },
      count: 1,
    },
    {
      a: {
        noteId: 'dafbcd9b-ea6a-58aa-8ecf-b8eea2ac3c89',
        noteTitle: '경사 하강법',
        topic: {
          id: '05889df7-3cbf-5bd3-886c-4c7aa02b1ac5',
          name: '인공지능',
        },
      },
      b: {
        noteId: 'e1dccf31-88a5-5c4d-844a-7d7e894ffe73',
        noteTitle: '특성 스케일링',
        topic: {
          id: '3a75d86e-318f-5966-a352-753a1aac510a',
          name: '데이터사이언스',
        },
      },
      count: 1,
    },
  ],
  summary: {
    understood: 11,
    confused: 2,
    known: 4,
    evidenceLost: 1,
    pending: 6,
  },
}
