// 전체 그래프 v2의 WebGL 배경 (다크 모드 별 무리, 라이트 모드 모래알). FieldEngine에 층을 얹어 그린다.
// BridgeCanvas가 기능 플래그를 보고 따로 불러온다 (three.js가 이 묶음에만 들어간다).
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import styles from './BridgeCanvas.module.css'
import type { BridgeModel } from './bridges'
import {
  FieldEngine,
  type FieldKind,
  type FieldSceneLink,
  type FieldSceneNode,
} from './fieldEngine'
import { SandLayer } from './sandLayer'
import { StarLayer } from './starLayer'
import type { StarView } from './starfieldCamera'
import { MAX_LINKS, MAX_TOPICS } from './starfieldModel'
import { markStarfieldBroken } from './starfieldSupport'

export interface BridgeFieldHandle {
  /** BridgeBackdrop과 같은 계약: 그래프의 확대·이동 (d3-zoom의 x, y, k) */
  setView: (x: number, y: number, k: number) => void
  /** 그래프가 그린 프레임의 노드·선 상태. 받으면 바로 같은 프레임에 그린다 */
  setScene: (
    nodes: readonly FieldSceneNode[],
    links: readonly FieldSceneLink[],
    view: StarView,
    quiet: number,
  ) => void
}

export type { FieldKind }

export interface BridgeFieldProps {
  /** 그릴 층: 다크 모드의 별 무리, 라이트 모드의 모래알. 바뀌면 같은 렌더러에서 겹쳐 바뀐다 */
  kind: FieldKind
  /** 움직임 줄이기: 멈춘 그림 한 장만 그린다 */
  still: boolean
  model: BridgeModel
  /** 배치의 씨앗 (사용자 id) */
  seed: string
  /** 첫 프레임을 그렸다 */
  onReady: () => void
  /** WebGL 배경을 쓸 수 없다. 2D 배경으로 돌아간다 */
  onFail: (reason: string) => void
  ref?: Ref<BridgeFieldHandle>
}

/** lazy로 불러오는 WebGL 배경. 실패하면 onFail만 부르고 아무것도 그리지 않는다 */
export default function BridgeField({
  kind,
  still,
  model,
  seed,
  onReady,
  onFail,
  ref,
}: BridgeFieldProps) {
  const layerRef = useRef<HTMLDivElement>(null)
  const engineRef = useRef<FieldEngine | null>(null)
  const [ready, setReady] = useState(false)
  const latest = useRef({ model, onReady, onFail, kind, still })

  useEffect(() => {
    latest.current = { model, onReady, onFail, kind, still }
  })

  useEffect(() => {
    const layer = layerRef.current
    if (!layer) return
    // 엔진마다 새 캔버스를 쓴다. 지운 엔진은 컨텍스트를 돌려주므로 같은 캔버스를 다시 쓸 수 없다 (StrictMode의 두 번 붙이기 등)
    const canvas = document.createElement('canvas')
    canvas.className = styles.starfield
    layer.prepend(canvas)
    let engine: FieldEngine
    try {
      engine = new FieldEngine(
        canvas,
        latest.current.model,
        seed,
        latest.current.kind,
        { stars: (context) => new StarLayer(context), sand: (context) => new SandLayer(context) },
        { topics: MAX_TOPICS, links: MAX_LINKS },
        () => {
          setReady(true)
          latest.current.onReady()
        },
        (reason) => latest.current.onFail(reason),
      )
    } catch {
      canvas.remove()
      markStarfieldBroken()
      latest.current.onFail('webgl')
      return
    }
    engine.setStill(latest.current.still)
    engineRef.current = engine
    return () => {
      engineRef.current = null
      engine.destroy()
      canvas.remove()
    }
  }, [seed])

  useEffect(() => engineRef.current?.setModel(model), [model])
  useEffect(() => engineRef.current?.setKind(kind), [kind])
  useEffect(() => engineRef.current?.setStill(still), [still])

  useImperativeHandle(ref, () => ({
    setView: (x, y, k) => engineRef.current?.setView({ x, y, k }),
    setScene: (nodes, links, view, quiet) => engineRef.current?.setScene(nodes, links, view, quiet),
  }))

  return (
    <div ref={layerRef} className={styles.starLayer} data-ready={ready} aria-hidden="true">
      <div className={styles.starVignette} />
    </div>
  )
}
