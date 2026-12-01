// Galaxy 노드 라벨 아래에 다른 색으로 그리는 줄 (GalaxyNodeData.marks).
// Cytoscape 노드 라벨은 한 색뿐이라 "? 이해 안 됨"(빨강) 같은 줄은 누를 수 없는 작은 노드(node.mark)로 따로 그린다.
import type { Core, ElementDefinition } from 'cytoscape'
import type { GalaxyNodeData } from './galaxy'

/** 키워드 라벨 글자 크기 (GalaxyCanvas 스타일과 같다) */
export const KEYWORD_FONT_SIZE = 12
/** 키워드 라벨의 노드와의 간격 (text-margin-y) */
export const KEYWORD_LABEL_MARGIN = 4
/** 따로 그리는 줄 하나의 높이 */
export const MARK_LINE = 15

/** 라벨 아래 줄의 노드 id */
export const markId = (ownerId: string, i: number) => `${ownerId}::mark:${i}`

/**
 * 라벨 아래 줄을 그 노드 밑에 둔다. 키워드는 이름(아래 라벨) 밑, 주제는 원(라벨이 안쪽) 밑에서부터 위→아래로 쌓는다.
 * 노드는 배치 뒤 움직이지 않으므로(끌 수 없다) 배치가 끝난 뒤 그리면 된다. 이전 줄은 지우고 다시 그린다.
 */
export function drawMarks(cy: Core): void {
  cy.nodes('.mark').remove()
  const added: ElementDefinition[] = []
  cy.nodes().forEach((n) => {
    const data = n.data() as GalaxyNodeData
    if (!data.marks?.length) return
    const p = n.position()
    // 키워드는 라벨 한 줄(간격 + 글자)을 건너뛴다
    const top =
      data.size / 2 +
      KEYWORD_LABEL_MARGIN +
      (data.kind === 'keyword' ? KEYWORD_FONT_SIZE * 1.3 + 2 : 0)
    data.marks.forEach((mark, i) => {
      added.push({
        group: 'nodes',
        // home 줄은 home 주제 색으로 그린다 (GalaxyCanvas: node.mark-home[colorKey])
        data: {
          id: markId(data.id, i),
          label: mark.text,
          ...(mark.kind === 'home' ? { colorKey: mark.colorKey } : {}),
        },
        classes: `mark mark-${mark.kind}`,
        position: { x: p.x, y: p.y + top + MARK_LINE * (i + 0.5) },
      })
    })
  })
  if (added.length > 0) cy.add(added)
}
