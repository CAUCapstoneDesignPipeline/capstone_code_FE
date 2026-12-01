import cytoscape from 'cytoscape'
import { describe, expect, it } from 'vitest'
import type { GalaxyNodeData } from './galaxy'
import { drawMarks, markId, MARK_LINE } from './galaxyMarks'

function node(data: Partial<GalaxyNodeData> & { id: string }, x = 0, y = 0) {
  const full: GalaxyNodeData = {
    label: data.id,
    kind: 'keyword',
    size: 20,
    colorKey: 'topic-1',
    confused: false,
    marks: [],
    ...data,
  }
  return { group: 'nodes' as const, data: full, position: { x, y } }
}

describe('라벨 아래 줄 (drawMarks)', () => {
  it('줄이 있는 노드 밑에 누를 수 없는 줄 노드를 위→아래로 쌓는다', () => {
    const cy = cytoscape({ headless: true })
    cy.add([
      node(
        { id: 'k', confused: true, marks: [{ kind: 'confused', text: '? 이해 안 됨' }] },
        10,
        100,
      ),
      node({ id: 'plain' }),
    ])
    drawMarks(cy)
    const marks = cy.nodes('.mark')
    expect(marks.map((m) => m.id())).toEqual([markId('k', 0)])
    const m = marks[0]
    expect(m.data('label')).toBe('? 이해 안 됨')
    expect(m.hasClass('mark-confused')).toBe(true)
    expect(m.position().x).toBe(10)
    // 키워드 라벨보다 아래
    expect(m.position().y).toBeGreaterThan(100 + 10)
  })

  it('주제는 원 바로 밑에서 시작하고, 여러 줄은 한 줄 높이씩 내려간다', () => {
    const cy = cytoscape({ headless: true })
    cy.add(
      node({
        id: 't',
        kind: 'topic',
        size: 100,
        marks: [
          { kind: 'confused', text: 'a' },
          { kind: 'confused', text: 'b' },
        ],
      }),
    )
    drawMarks(cy)
    const [a, b] = [cy.getElementById(markId('t', 0)), cy.getElementById(markId('t', 1))]
    expect(a.position().y).toBeGreaterThan(50)
    expect(b.position().y - a.position().y).toBe(MARK_LINE)
  })

  it('다시 그리면 이전 줄을 지운다 (표시가 풀리면 사라진다)', () => {
    const cy = cytoscape({ headless: true })
    cy.add(node({ id: 'k', marks: [{ kind: 'confused', text: '? 이해 안 됨' }] }))
    drawMarks(cy)
    cy.getElementById('k').data('marks', [])
    drawMarks(cy)
    expect(cy.nodes('.mark').length).toBe(0)
  })
})
