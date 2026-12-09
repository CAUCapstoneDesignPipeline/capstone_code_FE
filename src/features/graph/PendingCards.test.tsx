import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { OpenRecommendation } from '../../api'
import { openLink } from '../../test/linkCardFixture'
import {
  LINK_NO_SOURCE_NOTICE,
  LINK_SOURCE_LABEL,
  LINK_WARNING_TEXT,
  LINK_WEB_NOTICE,
} from '../recommend/linkCardText'
import { PendingCards } from './PendingCards'

const render = (cards: OpenRecommendation[]) =>
  renderToStaticMarkup(<PendingCards cards={cards} onAnswer={() => {}} onOpenEvidence={() => {}} />)
const text = (html: string) => html.replace(/<[^>]+>/g, '')

describe('그래프의 확인할 연결: 연결형 카드 (kind=link, docs #92)', () => {
  it('웹 출처 · 경고 · 안내를 노트 패널의 카드와 같은 문구로 보인다', () => {
    const html = render([openLink('ln-1', { reach: 'hop', warnings: ['note_may_be_wrong'] })])
    expect(text(html)).toContain(`${LINK_SOURCE_LABEL} · rfc-editor.org/rfc/rfc9110`)
    expect(text(html)).toContain(LINK_WARNING_TEXT.note_may_be_wrong)
    expect(text(html)).toContain(LINK_WEB_NOTICE)
  })

  it('출처가 없으면 출처 줄 없이 보증하지 않는다는 안내만 보인다', () => {
    const html = render([openLink('ln-1', undefined, null)])
    expect(text(html)).not.toContain(LINK_SOURCE_LABEL)
    expect(text(html)).toContain(LINK_NO_SOURCE_NOTICE)
  })

  it('새 결론 카드는 그대로다', () => {
    const { kind: _k, link: _l, ...plain } = openLink('c-1')
    const html = render([plain])
    expect(text(html)).not.toContain(LINK_WEB_NOTICE)
    expect(text(html)).not.toContain(LINK_SOURCE_LABEL)
  })
})
