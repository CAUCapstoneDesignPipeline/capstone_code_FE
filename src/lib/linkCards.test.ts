// 연결형 카드(kind=link, docs #92): 종류 가리기, 순서·묶음·장수, 노트에 넣는 블록, 작업 대기
import { describe, expect, it } from 'vitest'
import type { Recommendation } from '../api'
import { analogyCard } from '../test/analogyFixture'
import { linkCard, LINK_CONCLUSION, openLink, RETRY_ID } from '../test/linkCardFixture'
import { insertedKnowledgeMarkdown } from './insertedKnowledge'
import { cardsForNote } from './openRecommendations'
import {
  conclusionsFirst,
  isLinkPending,
  linkOf,
  MAX_VISIBLE_LINKS,
  notePairKey,
  recommendationKind,
  splitRecommendations,
} from './recommendations'

const conclusion = (id: string) => {
  const { kind: _k, link: _l, ...rest } = linkCard(id)
  return { ...rest, externalKnowledge: null } as Recommendation
}
/** 상대 노트만 다른 연결형 카드 (묶음이 따로다) */
const linkTo = (id: string, other: string): Recommendation => {
  const card = linkCard(id)
  return { ...card, evidenceB: { ...card.evidenceB, noteId: other } }
}

describe('연결형 카드의 종류', () => {
  it('kind=link면 link가 빠져도 연결형 카드로 센다. linkOf는 그때 null이다', () => {
    expect(recommendationKind(linkCard())).toBe('link')
    const { link: _omit, ...bare } = linkCard()
    expect(recommendationKind(bare)).toBe('link')
    expect(linkOf(bare)).toBeNull()
    expect(linkOf(linkCard('x', { reach: 'hop', warnings: ['note_may_be_wrong'] }))).toEqual({
      reach: 'hop',
      warnings: ['note_may_be_wrong'],
    })
    expect(linkOf(conclusion('c'))).toBeNull()
  })

  it('새 결론 → 비슷한 개념 → 연결형 순서로 놓는다 (추천 작업 조회와 같다)', () => {
    const list = [linkCard('l1'), analogyCard('a1'), conclusion('c1'), linkCard('l2')]
    expect(conclusionsFirst(list).map((r) => r.id)).toEqual(['c1', 'a1', 'l1', 'l2'])
  })

  it('같은 두 노트라도 새 결론 추천과 연결형 카드는 따로 묶는다', () => {
    expect(notePairKey(linkCard('l1'))).not.toBe(notePairKey(conclusion('c1')))
    expect(notePairKey(linkCard('l1'))).toBe(notePairKey(linkCard('l2')))
    expect(notePairKey(linkCard('l1')).startsWith('link:')).toBe(true)
  })

  it('연결형 카드는 따로 세어 앞 3묶음이 보이고 새 결론 추천의 자리를 줄이지 않는다', () => {
    const links = [0, 1, 2, 3].map((i) =>
      linkTo(`l${i}`, `00000000-0000-4000-8000-00000000000${i}`),
    )
    const { visible, waiting } = splitRecommendations([conclusion('c1'), ...links], {})
    expect(MAX_VISIBLE_LINKS).toBe(3)
    expect(visible.map((r) => r.id)).toEqual(['c1', 'l0', 'l1', 'l2'])
    expect(waiting.map((r) => r.id)).toEqual(['l3'])
  })

  it('목록 항목에서 카드로 바꿀 때 link를 남기고, 근거를 돌려도 link는 그대로다', () => {
    const open = openLink('l1', { reach: 'extended', warnings: ['conclusion_may_be_wrong'] })
    const [mine] = cardsForNote([open], RETRY_ID)
    expect(mine.link).toEqual(open.link)
    const [flipped] = cardsForNote([open], open.evidenceB.noteId)
    expect(flipped.evidenceA.noteId).toBe(open.evidenceB.noteId)
    expect(flipped.link).toEqual(open.link)
    expect(flipped.kind).toBe('link')
  })

  it('작업의 linkStatus가 pending이고 작업이 끝났을 때만 대기다', () => {
    expect(isLinkPending({ status: 'completed', linkStatus: 'pending' })).toBe(true)
    expect(isLinkPending({ status: 'completed', linkStatus: 'completed' })).toBe(false)
    expect(isLinkPending({ status: 'completed' })).toBe(false)
    expect(isLinkPending({ status: 'pending', linkStatus: 'pending' })).toBe(false)
    expect(isLinkPending(null)).toBe(false)
  })
})

describe('연결형 카드를 노트에 넣는 블록 (docs api/rules.md "노트에 넣는 블록")', () => {
  it('결론 · 두 근거 · 웹 출처와 링크를 넣고 경고는 넣지 않는다', () => {
    const md = insertedKnowledgeMarkdown(
      linkCard('l1', { reach: 'hop', warnings: ['conclusion_may_be_wrong', 'note_may_be_wrong'] }),
    )
    expect(md).toBe(
      [
        '> **새로 이해한 지식**',
        '>',
        `> **${LINK_CONCLUSION}**`,
        '>',
        '> A · 클라이언트는 응답 시간이 초과되면 같은 요청을 재전송한다. (재시도 정책)',
        '>',
        '> B · 멱등한 연산은 여러 번 실행해도 한 번 실행한 것과 결과가 같다. (HTTP 메서드)',
        '>',
        '> 웹 출처 · HTTP 명세는 PUT·DELETE를 멱등 메서드로 정하고, 멱등한 요청은 응답을 받기 전에 연결이 끊겨도 자동으로 다시 보내도 된다고 설명한다.',
        '>',
        '> <https://www.rfc-editor.org/rfc/rfc9110>',
      ].join('\n'),
    )
    expect(md).not.toContain('틀렸을 수 있음')
    expect(md).not.toContain('hop')
  })

  it('출처가 없으면 웹 출처 줄을 빼고, 깨진 주소면 링크 줄만 뺀다', () => {
    const none = insertedKnowledgeMarkdown(linkCard('l1', undefined, null))
    expect(none).not.toContain('웹 출처')
    expect(none.split('\n').at(-1)).toContain('(HTTP 메서드)')
    const broken = insertedKnowledgeMarkdown(
      linkCard('l1', undefined, { summary: '요약', sourceUrl: 'ht!tp:/broken url' }),
    )
    expect(broken.split('\n').at(-1)).toBe('> 웹 출처 · 요약')
  })
})
