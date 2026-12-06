import { describe, expect, it } from 'vitest'
import type { Recommendation } from '../api'
import {
  INITIAL_ANALOGY_WAIT,
  mergeToast,
  nextAnalogyWait,
  REFRESHED_TOAST,
  viewingIndex,
  cardAfterAnswer,
  closeCard,
  currentIndex,
  insertOnlyIntoMessage,
  viewAfterAnswer,
  mergeRecommendations,
  newRecommendationsToast,
  remainingRecommendations,
  removeRecommendation,
  splitRecommendations,
  focusCard,
  groupByNotePair,
  notePairKey,
  analogyOf,
  conclusionsFirst,
  recommendationKind,
} from './recommendations'
import { ANALOGY } from '../test/analogyFixture'

const rec = (id: string, conclusion = `${id} 결론`) =>
  ({ id, conclusion, freshness: 'current', revision: 1 }) as Recommendation
const ids = (list: readonly Recommendation[]) => list.map((r) => r.id)

describe('remainingRecommendations', () => {
  it("'이해함'·'알고 있던 내용'은 빼고, '이해가 안 됨'과 답하지 않은 것은 순서대로 남긴다", () => {
    const list = [rec('a'), rec('b'), rec('c'), rec('d')]
    expect(
      remainingRecommendations(list, { a: 'understood', b: 'confused', c: 'known' }).map(
        (r) => r.id,
      ),
    ).toEqual(['b', 'd'])
  })

  it('모두 답하면 빈 배열', () => {
    expect(remainingRecommendations([rec('a')], { a: 'known' })).toEqual([])
  })
})

describe('보고 있는 카드', () => {
  const list = [rec('a'), rec('b'), rec('c')]

  it('id로 자리를 찾는다. 없으면 0', () => {
    expect(currentIndex(list, 'c')).toBe(2)
    expect(currentIndex(list, 'x')).toBe(0)
    expect(currentIndex(list, null)).toBe(0)
  })

  it('답하면 같은 자리에 오는 다음 카드, 마지막이면 앞 카드, 하나뿐이면 없음', () => {
    expect(cardAfterAnswer(list, 'a')).toBe('b')
    expect(cardAfterAnswer(list, 'c')).toBe('b')
    expect(cardAfterAnswer([rec('a')], 'a')).toBeNull()
  })

  it('앞의 카드가 실패로 돌아와도 보던 카드는 그대로, 개수만 는다', () => {
    // a에 답해 빠짐 → b를 보는 중 → a 전송 실패로 a가 원래 자리(맨 앞)에 돌아옴
    const after = [rec('b'), rec('c')]
    expect(after[currentIndex(after, 'b')].id).toBe('b')
    expect(list[currentIndex(list, 'b')].id).toBe('b')
    expect(currentIndex(list, 'b')).toBe(1)
  })
})

describe('mergeRecommendations (11/04 회의)', () => {
  it('처음 받으면 BE 순서 그대로, 앞 5장만 보이고 나머지는 대기', () => {
    const incoming = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => rec(id))
    const { cards, added } = mergeRecommendations([], null, incoming, {})
    expect(ids(cards)).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g'])
    expect(added).toBe(7)
    const { visible, waiting } = splitRecommendations(cards, {})
    expect(ids(visible)).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(ids(waiting)).toEqual(['f', 'g'])
  })

  it('같은 id는 내용만 새 것으로 바꾼다 (고정된 카드도, 뒤쪽 카드도)', () => {
    const before = [rec('a'), rec('b'), rec('c')]
    const { cards, added } = mergeRecommendations(
      before,
      'a',
      [rec('c', 'c 새 결론'), rec('a', 'a 새 결론')],
      {},
    )
    expect(cards.map((r) => r.conclusion)).toEqual(['a 새 결론', 'c 새 결론'])
    expect(added).toBe(0)
  })

  it('보고 있는 카드와 그 앞 카드는 자리와 순서를 그대로 둔다', () => {
    const before = [rec('a'), rec('b'), rec('c'), rec('d')]
    // c를 보는 중. 새 목록은 순서가 바뀌었다
    const { cards } = mergeRecommendations(
      before,
      'c',
      [rec('d'), rec('c'), rec('b'), rec('a'), rec('x')],
      {},
    )
    expect(ids(cards)).toEqual(['a', 'b', 'c', 'd', 'x'])
  })

  it('새 목록에 없는 카드는 보고 있는 카드여도 뺀다 (근거를 잃어 거둠). 그 자리의 다음 카드를 본다', () => {
    const before = [rec('a'), rec('b'), rec('c'), rec('d')]
    const merged = mergeRecommendations(before, 'c', [rec('a'), rec('d'), rec('x')], {})
    expect(ids(merged.cards)).toEqual(['a', 'd', 'x'])
    expect(merged.currentId).toBe('d')
  })

  it('뒤쪽은 새 결과의 BE 순서대로 다시 채운다', () => {
    const before = [rec('a'), rec('b'), rec('c'), rec('d')]
    const { cards } = mergeRecommendations(
      before,
      'a',
      [rec('d'), rec('x'), rec('b'), rec('a')],
      {},
    )
    expect(ids(cards)).toEqual(['a', 'd', 'x', 'b'])
  })

  it('새 결과에 없는 뒤쪽 카드는 뺀다 (대기 카드도)', () => {
    const before = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => rec(id))
    const { cards } = mergeRecommendations(before, 'a', [rec('b'), rec('e'), rec('a')], {})
    expect(ids(cards)).toEqual(['a', 'b', 'e'])
  })

  it("이미 답한 카드는 다시 넣지 않는다 ('이해가 안 됨'은 넣는다)", () => {
    const answers = { b: 'understood', c: 'known', d: 'confused' } as const
    const before = [rec('a'), rec('b'), rec('c'), rec('d')]
    const { cards } = mergeRecommendations(
      before,
      'a',
      [rec('b'), rec('c'), rec('d'), rec('x'), rec('a')],
      answers,
    )
    expect(ids(cards)).toEqual(['a', 'd', 'x'])
  })

  it('답해서 빠진 카드는 고정 범위를 셀 때 빼고 본다', () => {
    // a에 답해 빠짐 → b를 보는 중. 고정은 b까지 (a는 다시 넣지 않는다)
    const before = [rec('a'), rec('b'), rec('c')]
    const { cards } = mergeRecommendations(before, 'b', [rec('a'), rec('c'), rec('b')], {
      a: 'known',
    })
    expect(ids(cards)).toEqual(['b', 'c'])
  })

  it('같은 id가 두 번 들어가지 않는다', () => {
    const { cards } = mergeRecommendations(
      [rec('a'), rec('b')],
      'b',
      [rec('b'), rec('a'), rec('c'), rec('c')],
      {},
    )
    expect(ids(cards)).toEqual(['a', 'b', 'c'])
  })

  it('넘기지 않았으면(currentId 없음) 첫 카드를 보는 것으로 보고 그 카드만 고정한다', () => {
    const merged = mergeRecommendations(
      [rec('a'), rec('b')],
      null,
      [rec('x'), rec('b'), rec('a')],
      {},
    )
    expect(ids(merged.cards)).toEqual(['a', 'x', 'b'])
    expect(merged.currentId).toBe('a')
  })

  it('처음 받으면 첫 카드를 본다. 카드가 없으면 null', () => {
    expect(mergeRecommendations([], null, [rec('a'), rec('b')], {}).currentId).toBe('a')
    expect(mergeRecommendations([], null, [], {}).currentId).toBeNull()
  })

  it('offered: 답이 확정돼 넣지 않은 카드까지 센다 (모두 답했으면 W3-11)', () => {
    const merged = mergeRecommendations([], null, [rec('a'), rec('b')], {
      a: 'known',
      b: 'understood',
    })
    expect(merged.cards).toEqual([])
    expect(merged.offered).toBe(2)
    expect(mergeRecommendations([], null, [], {}).offered).toBe(0)
  })

  it('5장을 넘으면 대기하고, 답해서 빠지면 대기 카드가 끝에 붙는다', () => {
    const before = ['a', 'b', 'c'].map((id) => rec(id))
    const incoming = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => rec(id))
    const { cards } = mergeRecommendations(before, 'b', incoming, {})
    expect(ids(splitRecommendations(cards, {}).visible)).toEqual(['a', 'b', 'c', 'd', 'e'])

    const answered = { b: 'understood' } as const
    const after = splitRecommendations(cards, answered)
    expect(ids(after.visible)).toEqual(['a', 'c', 'd', 'e', 'f'])
    expect(ids(after.waiting)).toEqual(['g'])
    // 보이는 카드의 마지막에 답하면 그 자리에 붙는 대기 카드를 본다
    const all = [...after.visible, ...after.waiting]
    expect(cardAfterAnswer(all, 'f')).toBe('g')
  })

  it('새 추천 개수는 이전 목록(대기 포함)에 없던 id 수', () => {
    const before = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => rec(id))
    // f는 대기 중이던 카드라 새 추천이 아니다
    const { added } = mergeRecommendations(
      before,
      'a',
      [rec('f'), rec('x'), rec('y'), rec('b')],
      {},
    )
    expect(added).toBe(2)
    expect(mergeRecommendations(before, 'a', [rec('b')], {}).added).toBe(0)
    expect(newRecommendationsToast(2)).toBe('새 추천 2개')
  })

  describe('답을 전송하는 중에 합칠 때', () => {
    // a, b, c, d 중 b에 '이해함'을 눌러 전송 중 → 같은 자리에 온 c를 보는 중
    const before = ['a', 'b', 'c', 'd'].map((id) => rec(id))
    const sending = new Set(['b'])
    const answered = { b: 'understood' } as const
    const incoming = [rec('d'), rec('b', 'b 새 결론'), rec('x'), rec('a'), rec('c')]

    it('전송 중인 답의 카드는 덱에 남고, 화면에서는 숨긴다', () => {
      const { cards } = mergeRecommendations(before, 'c', incoming, answered, sending)
      expect(ids(cards)).toEqual(['a', 'b', 'c', 'd', 'x'])
      expect(ids(splitRecommendations(cards, answered).visible)).toEqual(['a', 'c', 'd', 'x'])
    })

    it('전송이 실패하면(답이 되돌려지면) 원래 자리로 돌아온다', () => {
      const { cards } = mergeRecommendations(before, 'c', incoming, answered, sending)
      const restored = splitRecommendations(cards, {}).visible
      expect(ids(restored)).toEqual(['a', 'b', 'c', 'd', 'x'])
      // 내용은 새 결과로 갱신되어 있다
      expect(restored[1].conclusion).toBe('b 새 결론')
      // 보던 카드는 그대로
      expect(restored[currentIndex(restored, 'c')].id).toBe('c')
    })

    it('전송이 성공하면 덱에서 빠지고, 다음에 합칠 때도 다시 들어오지 않는다', () => {
      const { cards } = mergeRecommendations(before, 'c', incoming, answered, sending)
      const after = removeRecommendation(cards, 'b')
      expect(ids(after)).toEqual(['a', 'c', 'd', 'x'])
      // 확정된 답(sending에 없음)은 새 결과에 있어도 넣지 않는다
      expect(ids(mergeRecommendations(after, 'c', incoming, answered).cards)).toEqual([
        'a',
        'c',
        'd',
        'x',
      ])
    })

    it('보고 있는 카드 뒤에 있던 전송 중 카드는 새 결과에 없어도 바로 뒤에 남는다', () => {
      // 마지막 카드 d에 답해 전송 중 → 앞 카드 c를 보는 중. 새 결과에 d가 없다
      const { cards } = mergeRecommendations(
        before,
        'c',
        [rec('x'), rec('a'), rec('b'), rec('c')],
        { d: 'known' },
        new Set(['d']),
      )
      expect(ids(cards)).toEqual(['a', 'b', 'c', 'd', 'x'])
      expect(ids(splitRecommendations(cards, {}).visible)).toEqual(['a', 'b', 'c', 'd', 'x'])
    })
  })

  it('보고 있던 카드가 새 목록에 있으면 그 카드를 그대로 본다', () => {
    const merged = mergeRecommendations([rec('a'), rec('b')], 'b', [rec('x'), rec('b')], {})
    expect(merged.currentId).toBe('b')
  })
})

describe('viewingIndex', () => {
  const cards = ['1', '2', '3', '4', '5', '6'].map((id) => rec(id))

  it('보이는 카드면 그 자리, 없으면 0', () => {
    const { visible, waiting } = splitRecommendations(cards, {})
    expect(viewingIndex(visible, waiting, '3')).toBe(2)
    expect(viewingIndex(visible, waiting, 'x')).toBe(0)
    expect(viewingIndex(visible, waiting, null)).toBe(0)
  })

  it('마지막 카드에 답해 대기 카드로 넘어갔는데 전송이 실패하면, 첫 카드가 아니라 돌아온 카드를 본다', () => {
    // 5를 보다가 '이해함' → 패널은 답하기 전 목록(대기 포함)으로 다음 카드를 정한다 → 6이 끝에 붙어 6을 본다
    const shown = splitRecommendations(cards, {})
    const currentId = cardAfterAnswer([...shown.visible, ...shown.waiting], '5')
    expect(currentId).toBe('6')
    const answered = splitRecommendations(cards, { '5': 'understood' })
    expect(answered.visible[viewingIndex(answered.visible, answered.waiting, currentId)].id).toBe(
      '6',
    )
    // 전송 실패로 답이 되돌려짐 → 5가 제자리로, 6은 다시 대기
    const restored = splitRecommendations(cards, {})
    expect(ids(restored.waiting)).toEqual(['6'])
    expect(restored.visible[viewingIndex(restored.visible, restored.waiting, currentId)].id).toBe(
      '5',
    )
  })

  it('합칠 때도 같은 규칙으로 보고 있는 카드를 정해 고정한다', () => {
    // 위와 같은 상태(6을 보는 중인데 6이 대기)에서 합치면 5까지 고정
    const merged = mergeRecommendations(cards, '6', [rec('x'), ...cards], {})
    expect(ids(merged.cards)).toEqual(['1', '2', '3', '4', '5', 'x', '6'])
    expect(merged.currentId).toBe('5')
  })
})

describe('같은 id로 다시 온 카드 (revision)', () => {
  const card = (id: string, revision = 1, conclusion = `${id} 결론`) =>
    ({ id, conclusion, freshness: 'current', revision }) as Recommendation

  it('새 revision으로 오면 내용을 바꾸고 갱신으로 센다 (보고 있지 않은 카드도)', () => {
    const before = [card('a'), card('b'), card('c')]
    const merged = mergeRecommendations(
      before,
      'a',
      [card('a'), card('b', 2, 'b 새 결론'), card('c', 1, 'c 같은 revision 새 문장')],
      {},
    )
    expect(merged.cards.map((r) => r.conclusion)).toEqual([
      'a 결론',
      'b 새 결론',
      'c 같은 revision 새 문장',
    ])
    expect(merged.refreshed).toBe(1)
  })

  it('근거를 잃어 목록에서 빠진 카드는 조용히 빠진다 (새 추천으로 세지 않는다)', () => {
    const merged = mergeRecommendations([card('a'), card('b'), card('c')], 'a', [card('c')], {})
    expect(ids(merged.cards)).toEqual(['c'])
    expect(merged.currentId).toBe('c')
    expect(merged.added).toBe(0)
  })

  it('합친 뒤 알림: 새 추천과 내용 갱신을 한 문장으로, 없으면 null', () => {
    expect(mergeToast(2, 0)).toBe('새 추천 2개')
    expect(mergeToast(0, 1)).toBe(REFRESHED_TOAST)
    expect(mergeToast(2, 1)).toBe(`새 추천 2개 · ${REFRESHED_TOAST}`)
    expect(mergeToast(0, 0)).toBeNull()
  })
})

describe('카드를 빼고 다음 카드로 (답 버튼과 노트에 넣기가 함께 씀, Issue #43)', () => {
  const deck = (cards: Recommendation[], currentId: string | null) => ({
    cards,
    currentId,
    jobId: 'j',
  })

  it('보고 있던 카드를 닫으면 같은 자리의 다음 카드, 마지막이면 앞 카드를 본다', () => {
    const d = deck([rec('a'), rec('b'), rec('c')], 'b')
    expect(closeCard(d, 'b', {})).toEqual({ ...d, cards: [rec('a'), rec('c')], currentId: 'c' })
    expect(closeCard(deck([rec('a'), rec('b')], 'b'), 'b', {}).currentId).toBe('a')
    expect(closeCard(deck([rec('a')], 'a'), 'a', {}).currentId).toBeNull()
  })

  it('그 사이 다른 카드로 넘겼으면 보던 카드를 그대로 본다 (완료 시점의 덱으로 정한다)', () => {
    // 카드 a를 노트에 넣고 저장을 기다리는 사이 c로 넘겼다
    const d = deck([rec('a'), rec('b'), rec('c')], 'c')
    expect(viewAfterAnswer(d, 'a', {})).toBe('c')
    expect(closeCard(d, 'a', {})).toMatchObject({ cards: [rec('b'), rec('c')], currentId: 'c' })
  })

  it('다음 카드는 완료 시점의 카드로 고른다 (그 사이 합쳐진 카드·답한 카드 반영)', () => {
    // 넣을 때는 [a, b]였지만, 저장이 끝날 때는 b에 답했고 새 카드 n이 합쳐져 있다
    const d = deck([rec('a'), rec('b'), rec('n')], 'a')
    expect(viewAfterAnswer(d, 'a', { b: 'known' })).toBe('n')
  })

  it('보고 있는 카드가 정해지지 않았으면(null) 닫는 카드를 보고 있던 것으로 본다', () => {
    expect(viewAfterAnswer(deck([rec('a'), rec('b')], null), 'a', {})).toBe('b')
  })
})

describe('다른 노트에 넣을 수 없을 때 툴팁', () => {
  it('추천 패널의 노트 제목을 알린다', () => {
    expect(insertOnlyIntoMessage('재시도 정책')).toBe(
      "이 추천은 '재시도 정책' 노트에만 넣을 수 있습니다.",
    )
    expect(insertOnlyIntoMessage('')).toBe('이 추천은 추천을 받은 노트에만 넣을 수 있습니다.')
  })
})

describe('"발견"에서 고른 카드를 앞세우기 (focusCard, #107)', () => {
  const deck = (cards: Recommendation[], currentId: string | null = null) => ({ cards, currentId })

  it('쌓여 있으면 맨 앞으로 옮기고 그 카드를 본다', () => {
    const next = focusCard(deck([rec('a'), rec('b'), rec('c')], 'a'), rec('c'))
    expect(ids(next.cards)).toEqual(['c', 'a', 'b'])
    expect(next.currentId).toBe('c')
  })

  it('없으면 맨 앞에 넣는다. 다음에 합쳐도 그 카드를 계속 본다', () => {
    const next = focusCard(deck([rec('a')], 'a'), rec('z'))
    expect(ids(next.cards)).toEqual(['z', 'a'])
    const merged = mergeRecommendations(next.cards, next.currentId, [rec('a'), rec('z')], {})
    expect(merged.currentId).toBe('z')
    expect(ids(merged.cards)).toEqual(['z', 'a'])
  })
})

describe('같은 두 노트의 묶음 (#110)', () => {
  const ev = (noteId: string) => ({
    noteId,
    noteTitle: noteId,
    noteVersion: 1,
    startOffset: 0,
    endOffset: 1,
    quote: 'q',
  })
  const card = (id: string, a: string, b: string) =>
    ({
      id,
      conclusion: id,
      freshness: 'current',
      revision: 1,
      evidenceA: ev(a),
      evidenceB: ev(b),
    }) as Recommendation

  it('두 노트가 같으면 순서와 관계없이 같은 묶음이다', () => {
    expect(notePairKey(card('1', 'p', 'q'))).toBe(notePairKey(card('2', 'q', 'p')))
    expect(notePairKey(card('1', 'p', 'q'))).not.toBe(notePairKey(card('3', 'p', 'r')))
  })

  it('패널의 5장 상한은 묶음을 센다. 한 노트 쌍이 패널을 다 차지하지 않는다', () => {
    const cards = [
      card('a1', 'p', 'q'),
      card('a2', 'p', 'q'),
      card('a3', 'q', 'p'),
      card('b', 'p', 'r'),
      card('c', 'p', 's'),
      card('d', 'p', 't'),
      card('e', 'p', 'u'),
      card('f', 'p', 'v'),
    ]
    const { visible, waiting } = splitRecommendations(cards, {})
    expect(ids(visible)).toEqual(['a1', 'a2', 'a3', 'b', 'c', 'd', 'e'])
    expect(ids(waiting)).toEqual(['f'])
    expect(groupByNotePair(visible).map((g) => g.length)).toEqual([3, 1, 1, 1, 1])
    // 묶음의 카드에 모두 답하면 대기 묶음이 끝에 붙는다
    const answered = { a1: 'known', a2: 'understood', a3: 'known' } as const
    expect(ids(splitRecommendations(cards, answered).visible)).toEqual(['b', 'c', 'd', 'e', 'f'])
  })
})

describe('답한 뒤 같은 묶음에 머물기 (#110)', () => {
  const ev = (noteId: string) => ({
    noteId,
    noteTitle: noteId,
    noteVersion: 1,
    startOffset: 0,
    endOffset: 1,
    quote: 'q',
  })
  const card = (id: string, a: string, b: string) =>
    ({
      id,
      conclusion: id,
      freshness: 'current',
      revision: 1,
      evidenceA: ev(a),
      evidenceB: ev(b),
    }) as Recommendation

  it('같은 두 노트의 카드가 남아 있으면 떨어져 있어도 그 카드를 본다', () => {
    const list = [card('a1', 'p', 'q'), card('b', 'p', 'r'), card('a2', 'q', 'p')]
    expect(cardAfterAnswer(list, 'a1')).toBe('a2')
    expect(cardAfterAnswer(list, 'b')).toBe('a2')
  })
})

describe('비슷한 개념 추천 (docs api/rules.md "카드 상한과 기존 필드")', () => {
  const ev = (noteId: string) => ({
    noteId,
    noteTitle: noteId,
    noteVersion: 1,
    startOffset: 0,
    endOffset: 1,
    quote: 'q',
  })
  const card = (id: string, a: string, b: string, kind?: 'conclusion' | 'analogy') =>
    ({
      id,
      conclusion: id,
      freshness: 'current',
      revision: 1,
      evidenceA: ev(a),
      evidenceB: ev(b),
      ...(kind && { kind }),
      ...(kind === 'analogy' && { analogy: ANALOGY }),
    }) as Recommendation

  it('kind가 없으면 새 결론 추천이다. analogy인데 대응 내용이 없으면 새 결론 카드로 그린다', () => {
    expect(recommendationKind(card('a', 'p', 'q'))).toBe('conclusion')
    expect(recommendationKind(card('a', 'p', 'q', 'conclusion'))).toBe('conclusion')
    expect(recommendationKind(card('a', 'p', 'q', 'analogy'))).toBe('analogy')
    expect(recommendationKind({ kind: 'analogy' })).toBe('conclusion')
    expect(analogyOf(card('a', 'p', 'q', 'analogy'))).toBe(ANALOGY)
    expect(analogyOf(card('a', 'p', 'q'))).toBeNull()
  })

  it('같은 두 노트라도 종류가 다르면 다른 묶음이다. 새 결론 추천의 묶음 key는 그대로다', () => {
    expect(notePairKey(card('1', 'p', 'q', 'conclusion'))).toBe(notePairKey(card('2', 'q', 'p')))
    expect(notePairKey(card('1', 'p', 'q'))).toBe('p|q')
    expect(notePairKey(card('3', 'p', 'q', 'analogy'))).not.toBe(notePairKey(card('1', 'p', 'q')))
    expect(groupByNotePair([card('1', 'p', 'q'), card('2', 'p', 'q', 'analogy')])).toHaveLength(2)
  })

  it('비슷한 개념은 따로 3묶음까지 보이고, 새 결론 추천의 5묶음은 줄지 않는다', () => {
    const conclusions = ['b', 'c', 'd', 'e', 'f', 'g'].map((x) => card(x, 'p', x))
    const analogies = ['h', 'i', 'j', 'k'].map((x) => card(`an-${x}`, 'p', x, 'analogy'))
    const { visible, waiting } = splitRecommendations([...conclusions, ...analogies], {})
    expect(ids(visible)).toEqual(['b', 'c', 'd', 'e', 'f', 'an-h', 'an-i', 'an-j'])
    expect(ids(waiting)).toEqual(['g', 'an-k'])
  })

  it('새 결론 추천을 앞에 두고, 종류 안의 순서는 그대로다', () => {
    const list = [
      card('an-1', 'p', 'q', 'analogy'),
      card('a', 'p', 'r'),
      card('an-2', 'p', 's', 'analogy'),
      card('b', 'p', 't'),
    ]
    expect(ids(conclusionsFirst(list))).toEqual(['a', 'b', 'an-1', 'an-2'])
    const plain = [card('a', 'p', 'r'), card('b', 'p', 't')]
    expect(conclusionsFirst(plain)).toEqual(plain)
  })

  it('답한 뒤 다음 카드는 같은 구역에서 먼저 찾고, 구역이 비면 다른 구역으로 간다', () => {
    const list = [card('a', 'p', 'q'), card('an-1', 'p', 'r', 'analogy'), card('b', 'p', 's')]
    // 덱 순서로는 a 다음이 an-1이지만 같은 구역의 b를 본다
    expect(cardAfterAnswer(list, 'a')).toBe('b')
    expect(cardAfterAnswer(list, 'b')).toBe('a')
    expect(cardAfterAnswer(list, 'an-1')).toBe('b')
    expect(cardAfterAnswer([card('a', 'p', 'q'), card('an-1', 'p', 'r', 'analogy')], 'a')).toBe(
      'an-1',
    )
  })

  it('새 결론 구역의 마지막 카드에 답했다가 전송이 실패하면 같은 구역의 돌아온 카드를 본다', () => {
    // 새 결론 6묶음 + 비슷한 개념 2묶음: 6은 대기, 보이는 카드의 끝은 비슷한 개념 카드다
    const conclusions = ['1', '2', '3', '4', '5', '6'].map((x) => card(x, 'p', x))
    const analogies = ['h', 'i'].map((x) => card(`an-${x}`, 'p', x, 'analogy'))
    const cards = [...conclusions, ...analogies]
    // 5를 보다가 '이해함' → 같은 구역의 대기 카드 6이 끝에 붙어 6을 본다
    const shown = splitRecommendations(cards, {})
    const currentId = cardAfterAnswer([...shown.visible, ...shown.waiting], '5')
    expect(currentId).toBe('6')
    const answered = splitRecommendations(cards, { '5': 'understood' })
    expect(answered.visible[viewingIndex(answered.visible, answered.waiting, currentId)].id).toBe(
      '6',
    )
    // 전송 실패로 답이 되돌려짐 → 5가 제자리로, 6은 다시 대기. 비슷한 개념 카드(an-i)로 건너가지 않는다
    const restored = splitRecommendations(cards, {})
    expect(ids(restored.waiting)).toEqual(['6'])
    expect(restored.visible[viewingIndex(restored.visible, restored.waiting, currentId)].id).toBe(
      '5',
    )
  })

  it('대기로 밀린 비슷한 개념 카드면 비슷한 개념 구역의 마지막 보이는 카드를 본다', () => {
    const cards = [
      card('a', 'p', 'a'),
      ...['h', 'i', 'j', 'k'].map((x) => card(`an-${x}`, 'p', x, 'analogy')),
    ]
    const { visible, waiting } = splitRecommendations(cards, {})
    expect(ids(waiting)).toEqual(['an-k'])
    expect(visible[viewingIndex(visible, waiting, 'an-k')].id).toBe('an-j')
    // 같은 종류의 보이는 카드가 없으면 보이는 카드의 마지막
    const lone = splitRecommendations([card('a', 'p', 'a')], {})
    expect(viewingIndex(lone.visible, [card('an-z', 'p', 'z', 'analogy')], 'an-z')).toBe(0)
  })
})

describe('nextAnalogyWait: 대기가 끝난 직후에 "추천 없음"이 잠깐 보이지 않게', () => {
  const waiting = nextAnalogyWait(INITIAL_ANALOGY_WAIT, 'n1', true, false)

  it('대기 중에는 대기 표시이고 목록을 받는지와 상관없다', () => {
    expect(waiting).toEqual({ noteId: 'n1', pending: true, holding: false })
    expect(nextAnalogyWait(waiting, 'n1', true, true).holding).toBe(false)
  })

  it('대기가 끝나면 목록을 받는 동안 유지하고, 다 받으면 푼다', () => {
    const ended = nextAnalogyWait(waiting, 'n1', false, true)
    expect(ended).toEqual({ noteId: 'n1', pending: false, holding: true })
    // 받는 동안 몇 번을 다시 그려도 유지
    expect(nextAnalogyWait(ended, 'n1', false, true).holding).toBe(true)
    const done = nextAnalogyWait(ended, 'n1', false, false)
    expect(done.holding).toBe(false)
    // 푼 뒤 60초 주기 갱신이 와도 다시 잡지 않는다
    expect(nextAnalogyWait(done, 'n1', false, true).holding).toBe(false)
  })

  it('대기한 적 없으면 목록을 받아도 아무것도 하지 않는다 (필드 없는 계정의 화면은 그대로)', () => {
    let state = INITIAL_ANALOGY_WAIT
    for (const fetching of [false, true, true, false, true]) {
      state = nextAnalogyWait(state, 'n1', false, fetching)
      expect(state.holding).toBe(false)
    }
  })

  it('대기가 끝날 때 이미 다 받았다면 유지하지 않는다', () => {
    expect(nextAnalogyWait(waiting, 'n1', false, false).holding).toBe(false)
  })

  it('다른 노트로 바뀌면 이전 노트의 대기를 이어받지 않는다', () => {
    expect(nextAnalogyWait(waiting, 'n2', false, true)).toEqual({
      noteId: 'n2',
      pending: false,
      holding: false,
    })
  })

  it('끝난 직후 다시 대기가 시작되면 유지를 풀고 대기 표시다', () => {
    const ended = nextAnalogyWait(waiting, 'n1', false, true)
    expect(nextAnalogyWait(ended, 'n1', true, true)).toEqual({
      noteId: 'n1',
      pending: true,
      holding: false,
    })
  })
})
