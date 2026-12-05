import { useEffect, useRef, useSyncExternalStore, type CSSProperties, type RefObject } from 'react'
import type { BridgeCanvasHandle } from './BridgeCanvas'
import styles from './BridgeZoomBar.module.css'
import {
  scalePercent,
  scaleToSlider,
  SLIDER_MAX,
  SLIDER_MIN,
  sliderKeyStep,
  sliderToScale,
  ZOOM_STEP,
  type ScaleStore,
} from './zoomScale'

interface BridgeZoomBarProps {
  canvas: RefObject<BridgeCanvasHandle | null>
  scale: ScaleStore
}

/**
 * 전체 그래프 v2 왼쪽 아래의 확대 막대: −, 배율 슬라이더, +, 지금 배율.
 * 휠·트랙패드로 바꾼 배율도 따라 움직인다. 배율을 누르면 처음 보기(100%)로 돌아간다
 */
export function BridgeZoomBar({ canvas, scale }: BridgeZoomBarProps) {
  const k = useSyncExternalStore(scale.subscribe, scale.get, scale.get)
  const value = scaleToSlider(k)
  const percent = scalePercent(k)

  // 끌기·키 입력을 시작할 때의 배율. 손을 떼면 바뀌었는지 보고 확대로 펼치기를 한 번 잰다
  const startRef = useRef<number | null>(null)
  const begin = () => {
    if (startRef.current === null) startRef.current = scale.get()
  }
  const settle = () => {
    const from = startRef.current
    if (from === null) return
    startRef.current = null
    canvas.current?.settleZoom(from !== scale.get())
  }
  const settleRef = useRef(settle)
  useEffect(() => {
    settleRef.current = settle
  })

  // 슬라이더 밖에서 손을 떼도 끝을 안다
  const onPointerDown = () => {
    begin()
    const up = () => {
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      settleRef.current()
    }
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  const fill = ((value - SLIDER_MIN) / (SLIDER_MAX - SLIDER_MIN)) * 100

  return (
    <div className={styles.bar} role="group" aria-label="그래프 배율">
      <button
        type="button"
        className={styles.step}
        aria-label="축소"
        onClick={() => canvas.current?.zoomBy(1 / ZOOM_STEP)}
      >
        −
      </button>
      <input
        type="range"
        className={styles.slider}
        style={{ '--fill': `${fill}%` } as CSSProperties}
        min={SLIDER_MIN}
        max={SLIDER_MAX}
        step={1}
        value={value}
        aria-label="배율"
        aria-valuetext={`${percent}%`}
        onPointerDown={onPointerDown}
        onKeyDown={(event) => {
          const step = sliderKeyStep(event.key)
          if (step === null) return
          event.preventDefault()
          begin()
          canvas.current?.zoomTo(sliderToScale(scaleToSlider(scale.get()) + step))
        }}
        onKeyUp={settle}
        onBlur={settle}
        onChange={(event) => {
          begin()
          canvas.current?.zoomTo(sliderToScale(Number(event.currentTarget.value)))
        }}
      />
      <button
        type="button"
        className={styles.step}
        aria-label="확대"
        onClick={() => canvas.current?.zoomBy(ZOOM_STEP)}
      >
        +
      </button>
      <button
        type="button"
        className={styles.percent}
        aria-label={`배율 ${percent}%, 누르면 처음 보기로 돌아갑니다`}
        title="처음 보기로"
        onClick={() => canvas.current?.resetView()}
      >
        {percent}%
      </button>
    </div>
  )
}
