import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { KEY_STEP, PANEL_WIDTHS, type Side } from './panelLayout'
import styles from './ResizeHandle.module.css'

/** 끄는 동안 문서 전체에 붙인다: 어디서든 좌우 화살표 커서, 글자 선택 막기 */
const DRAGGING_CLASS = 'resizing-panel'
/** 이보다 적게 움직이고 놓으면 누른 것으로 본다 */
const DRAG_THRESHOLD = 3
/** 두 번 누르기를 기다리는 시간. 그 안에 다시 누르지 않으면 접는다 */
const DOUBLE_PRESS_MS = 250
/** 경계선에 이만큼 머물면 안내를 띄운다 */
const TIP_DELAY_MS = 500

interface ResizeHandleProps {
  side: Side
  /** 칸의 지금 너비. 경계선은 사이드바면 왼쪽 끝에서, 패널이면 오른쪽 끝에서 이만큼 떨어져 있다 */
  width: number
  /** 끌어서 넓힐 수 있는 가장 큰 너비 */
  maxWidth: number
  /** 칸이 가운데 위에 겹쳐 떠 있는지 */
  overlay: boolean
  /** 접는 단축키 표시 (⌘\ 등) */
  shortcut: string
  onResize: (width: number) => void
  onReset: () => void
  onClose: () => void
}

/**
 * 칸의 경계선 (#116): 끌어서 너비를 바꾸고, 누르면 접고, 두 번 누르면 기본 너비로 돌린다.
 * 키보드로는 초점을 두고 ←→로 너비를, Enter로 접는다. 터치에서는 끌지 않고 누르기만 받는다.
 */
export function ResizeHandle({
  side,
  width,
  maxWidth,
  overlay,
  shortcut,
  onResize,
  onReset,
  onClose,
}: ResizeHandleProps) {
  const drag = useRef<{
    startX: number
    startWidth: number
    moved: boolean
    touch: boolean
  } | null>(null)
  const pressTimer = useRef<number | undefined>(undefined)
  const tipTimer = useRef<number | undefined>(undefined)
  const [dragging, setDragging] = useState(false)
  const [tip, setTip] = useState<{ x: number; y: number } | null>(null)
  /** 사이드바는 오른쪽으로 끌면 넓어지고, 패널은 왼쪽으로 끌면 넓어진다 */
  const dir = side === 'sidebar' ? 1 : -1
  const { min } = PANEL_WIDTHS[side]

  useEffect(
    () => () => {
      window.clearTimeout(pressTimer.current)
      window.clearTimeout(tipTimer.current)
      document.documentElement.classList.remove(DRAGGING_CLASS)
    },
    [],
  )

  function hideTip() {
    window.clearTimeout(tipTimer.current)
    setTip(null)
  }

  /** 마우스가 머무는 높이에 안내를 띄운다. 움직이면 시간을 다시 잰다 */
  function scheduleTip(e: PointerEvent<HTMLDivElement>) {
    if (e.pointerType === 'touch' || tip) return
    window.clearTimeout(tipTimer.current)
    const rect = e.currentTarget.getBoundingClientRect()
    const y = e.clientY
    tipTimer.current = window.setTimeout(() => {
      setTip({ x: side === 'sidebar' ? rect.right + 6 : rect.left - 6, y })
    }, TIP_DELAY_MS)
  }

  function endDrag() {
    drag.current = null
    setDragging(false)
    document.documentElement.classList.remove(DRAGGING_CLASS)
  }

  function press() {
    if (pressTimer.current !== undefined) {
      window.clearTimeout(pressTimer.current)
      pressTimer.current = undefined
      onReset()
      return
    }
    pressTimer.current = window.setTimeout(() => {
      pressTimer.current = undefined
      onClose()
    }, DOUBLE_PRESS_MS)
  }

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return
    // 글자 선택과 초점 이동을 막는다
    e.preventDefault()
    hideTip()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = {
      startX: e.clientX,
      startWidth: width,
      moved: false,
      touch: e.pointerType === 'touch',
    }
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current
    if (!d) {
      scheduleTip(e)
      return
    }
    if (d.touch) return
    const dx = e.clientX - d.startX
    if (!d.moved) {
      if (Math.abs(dx) < DRAG_THRESHOLD) return
      d.moved = true
      setDragging(true)
      document.documentElement.classList.add(DRAGGING_CLASS)
    }
    onResize(Math.min(maxWidth, Math.max(min, d.startWidth + dir * dx)))
  }

  function onPointerUp() {
    const d = drag.current
    if (!d) return
    if (d.moved) endDrag()
    else {
      drag.current = null
      press()
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault()
      const sign = e.key === 'ArrowRight' ? 1 : -1
      onResize(Math.min(maxWidth, Math.max(min, width + sign * dir * KEY_STEP)))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      onClose()
    }
  }

  const offset = width - 4
  return (
    <>
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={side === 'sidebar' ? '사이드바 너비' : '패널 너비'}
        aria-valuemin={min}
        aria-valuemax={maxWidth}
        aria-valuenow={width}
        tabIndex={0}
        className={[styles.handle, overlay && styles.overlay, dragging && styles.dragging]
          .filter(Boolean)
          .join(' ')}
        style={side === 'sidebar' ? { left: offset } : { right: offset }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={endDrag}
        onPointerLeave={hideTip}
        onKeyDown={onKeyDown}
      />
      {tip && !dragging && (
        <div
          role="tooltip"
          className={styles.tip}
          style={
            side === 'sidebar'
              ? { left: tip.x, top: tip.y }
              : { right: window.innerWidth - tip.x, top: tip.y }
          }
        >
          <span>
            <strong>닫기</strong> 누르거나 {shortcut}
          </span>
          <span>
            <strong>크기 조정</strong> 끌기
          </span>
          <span>
            <strong>기본 너비</strong> 두 번 누르기
          </span>
        </div>
      )}
    </>
  )
}
