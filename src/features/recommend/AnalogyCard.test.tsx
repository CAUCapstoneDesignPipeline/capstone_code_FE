import { isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { RecommendationEvidence } from '../../api'
import {
  ANALOGY_DIFFERENCE_LABEL,
  ANALOGY_IDEA_LABEL,
  ANALOGY_KIND_LABEL,
  ANALOGY_TABLE_LABEL,
  AnalogyCardView,
} from './AnalogyCard'
import { ANALOGY, analogyCard } from '../../test/analogyFixture'

type ViewProps = Parameters<typeof AnalogyCardView>[0]

function props(extra: Partial<ViewProps> = {}): ViewProps {
  return {
    recommendation: analogyCard(),
    analogy: ANALOGY,
    shownEvidence: null,
    onOpenEvidence: () => {},
    topicA: '네트워크',
    topicB: '운영체제',
    ...extra,
  }
}

const text = (html: string) => html.replace(/<[^>]+>/g, '')

/** 그린 요소를 펼쳐 버튼만 모은다. 이 카드의 부품은 훅을 쓰지 않아 함수로 바로 부를 수 있다 */
function buttons(node: ReactNode): ReactElement<{ 'aria-label'?: string; onClick?: () => void }>[] {
  if (Array.isArray(node)) return node.flatMap(buttons)
  if (!isValidElement(node)) return []
  const el = node as ReactElement<{ children?: ReactNode }>
  if (typeof el.type === 'function') {
    return buttons((el.type as (p: unknown) => ReactNode)(el.props))
  }
  const own = el.type === 'button' ? [el as ReactElement<{ onClick?: () => void }>] : []
  return [...own, ...buttons(el.props.children)]
}

describe('비슷한 개념 카드', () => {
  it('공통 발상, 대응 표(왼쪽 이 노트 · 오른쪽 다른 노트), 다른 점 순서다 (종류 머리는 패널이 그린다)', () => {
    const html = renderToStaticMarkup(<AnalogyCardView {...props()} />)
    const t = text(html)
    expect(html).not.toContain(ANALOGY_KIND_LABEL)
    const order = [ANALOGY_IDEA_LABEL, ANALOGY.idea, '<table', ANALOGY_DIFFERENCE_LABEL]
    const at = order.map((s) => html.indexOf(s))
    expect(at.every((i) => i >= 0)).toBe(true)
    expect([...at].sort((x, y) => x - y)).toEqual(at)
    expect(t).toContain(ANALOGY.difference)
    // 표에는 화면 낭독기가 읽을 이름이 있다
    expect(html).toMatch(new RegExp(`<table[^>]*aria-label="${ANALOGY_TABLE_LABEL}"`))
    // 머리글: 노트 제목 › 문단 제목 · 주제 (노트 제목과 같은 첫 제목은 한 번만)
    const head = html.slice(html.indexOf('<thead'), html.indexOf('</thead>'))
    expect(text(head)).toBe(
      '이더넷 › 프레임 길이 상한 · 네트워크CPU 스케줄링 › Round Robin · 운영체제',
    )
    expect(head.match(/scope="col"/g)).toHaveLength(2)
    // 대응 항목은 한 줄에 왼쪽·오른쪽, 칸마다 항목 이름과 근거 문장
    const rows = html.slice(html.indexOf('<tbody')).split('<tr>').slice(1)
    expect(rows).toHaveLength(2)
    expect(text(rows[1])).toContain(
      '프레임 길이 상한 1500바이트프레임 길이를 1500바이트로 제한하고',
    )
    expect(text(rows[1])).toContain(
      'time quantumtime quantum이 끝나면 실행 중인 프로세스를 선점하고',
    )
  })

  it('종류는 글로만 알린다: 색을 정하는 style이나 이모지가 없다', () => {
    const html = renderToStaticMarkup(<AnalogyCardView {...props()} />)
    expect(html).not.toContain('style=')
    expect(html).not.toMatch(/\p{Extended_Pictographic}/u)
  })

  it('주제를 모르면 노트 제목만 보인다', () => {
    const html = renderToStaticMarkup(
      <AnalogyCardView {...props({ topicA: null, topicB: null })} />,
    )
    const head = html.slice(html.indexOf('<thead'), html.indexOf('</thead>'))
    expect(text(head)).toBe('이더넷 › 프레임 길이 상한CPU 스케줄링 › Round Robin')
  })

  it('칸을 누르면 그 항목의 근거로 노트를 연다. 오른쪽 칸은 다른 노트의 그 문장이다', () => {
    const onOpenEvidence = vi.fn<(key: string, evidence: RecommendationEvidence) => void>()
    const found = buttons(AnalogyCardView(props({ onOpenEvidence })))
    expect(found).toHaveLength(4)
    const right = found.find((b) => b.props['aria-label']?.startsWith('time quantum, CPU 스케줄링'))
    right?.props.onClick?.()
    expect(onOpenEvidence).toHaveBeenCalledWith('b1', ANALOGY.mappings[1].evidenceB)
    const left = found.find((b) => b.props['aria-label']?.startsWith('버스, 이더넷'))
    left?.props.onClick?.()
    expect(onOpenEvidence).toHaveBeenLastCalledWith('a0', ANALOGY.mappings[0].evidenceA)
  })

  it('누른 칸만 눌린 상태다 (기존 근거의 aria-pressed와 같다)', () => {
    const key = `${analogyCard().id}:b1`
    const html = renderToStaticMarkup(<AnalogyCardView {...props({ shownEvidence: key })} />)
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1)
    const at = html.indexOf('aria-pressed="true"')
    const pressed = html.slice(at, html.indexOf('>', at))
    expect(pressed).toContain('time quantum, CPU 스케줄링')
  })

  it('계약의 최대 길이(항목 80자, 공통 발상 300자, 다른 점 500자)도 줄이지 않고 그대로 보인다', () => {
    const long = (n: number) => '가'.repeat(n)
    const analogy = {
      ...ANALOGY,
      idea: long(300),
      difference: long(500),
      mappings: ANALOGY.mappings.map((m) => ({ ...m, itemA: long(80), itemB: long(80) })),
    }
    const html = renderToStaticMarkup(<AnalogyCardView {...props({ analogy })} />)
    expect(html).toContain(long(500))
    expect(html.split(long(80)).length - 1).toBeGreaterThanOrEqual(4)
  })
})
