import { useMemo, useState } from 'react'
import { TOPIC_SLOTS, type TopicColorKey } from '../../lib/topicColors'
import { BridgeCanvas } from '../graph/BridgeCanvas'
import { BRIDGE_GRAPH_EXAMPLE } from '../graph/bridgeFixture'
import { buildBridgeModel, type BridgeSelection } from '../graph/bridges'

/**
 * 랜딩의 살아 있는 작은 그래프 (작업계획 3장 "그래프"). 전체 그래프 v2의 캔버스를 예시 데이터로 다시 쓴다.
 * 포인터를 올리면 이어진 선이 밝아지고 끌 수 있다. 휠은 확대 대신 페이지 스크롤로 넘긴다.
 * 이 파일은 그래프 구간이 화면에 가까워질 때 따로 불러온다 (d3를 첫 화면 묶음에 넣지 않는다).
 */
export default function LandingGraph() {
  const [selection, setSelection] = useState<BridgeSelection>(null)
  const model = useMemo(() => {
    const keys = new Map<string, TopicColorKey>(
      BRIDGE_GRAPH_EXAMPLE.topics
        .slice(0, TOPIC_SLOTS)
        .map((t, i) => [t.id, `topic-${i + 1}` as TopicColorKey]),
    )
    return buildBridgeModel(BRIDGE_GRAPH_EXAMPLE, keys)
  }, [])
  return (
    <BridgeCanvas
      model={model}
      selection={selection}
      onSelect={setSelection}
      seenAt={null}
      wheelZoom={false}
    />
  )
}
