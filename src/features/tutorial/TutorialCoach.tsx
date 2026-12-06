import { useEffect, useRef, useState } from 'react'
import { Button } from '../../components/Button'
import { findTutorialTarget } from './findTarget'
import {
  activeTarget,
  afterLine,
  currentInstruction,
  FINISH_LABEL,
  placeCoach,
  placeCoachCorner,
  progressLabel,
  type Box,
  type TutorialState,
} from './tutorialSteps'
import styles from './TutorialCoach.module.css'

interface Props {
  state: TutorialState
  /** 예시 작업 공간을 감싼 요소. 강조할 곳을 이 안에서 찾고, 안내 상자도 이 안에 놓는다 */
  root: HTMLElement | null
  /** 4단계를 마친 뒤 "마치기" */
  onFinish: () => void
}

/** 진행 표시 "2 / 4". 시작 전에는 그리지 않는다 */
export function TutorialProgress({ state }: { state: TutorialState }) {
  const label = progressLabel(state)
  return label === null ? null : <span className={styles.progress}>{label}</span>
}

function toBox(r: DOMRect | Box): Box {
  return { left: r.left, top: r.top, width: r.width, height: r.height }
}

function sameBox(a: Box | null, b: Box | null): boolean {
  if (a === null || b === null) return a === b
  return a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height
}

/** 스크롤 영역에 잘린 만큼 뺀, 실제로 보이는 부분. 스크롤로 밖에 나갔으면 null */
function visibleBox(el: HTMLElement, root: HTMLElement): Box | null {
  const r = el.getBoundingClientRect()
  if (r.width === 0 && r.height === 0) return null
  let left = r.left
  let top = r.top
  let right = r.right
  let bottom = r.bottom
  for (let p = el.parentElement; p && p !== root.parentElement; p = p.parentElement) {
    const s = getComputedStyle(p)
    if (s.overflowX === 'visible' && s.overflowY === 'visible') continue
    const c = p.getBoundingClientRect()
    left = Math.max(left, c.left)
    top = Math.max(top, c.top)
    right = Math.min(right, c.right)
    bottom = Math.min(bottom, c.bottom)
  }
  if (right <= left || bottom <= top) return null
  return { left, top, width: right - left, height: bottom - top }
}

/**
 * 그래프가 그려지는 곳: 작업 공간 안에서 가장 큰 canvas. 그래프 화면의 오른쪽 목록은 canvas 밖이라
 * 이 영역의 위쪽 구석에 두면 목록도, 노드·연결도 가리지 않는다. 없으면 null
 */
function graphArea(root: HTMLElement): DOMRect | null {
  let best: DOMRect | null = null
  for (const c of root.querySelectorAll('canvas')) {
    const r = c.getBoundingClientRect()
    if (r.width > 0 && r.height > 0 && (!best || r.width * r.height > best.width * best.height))
      best = r
  }
  return best
}

interface Layout {
  target: Box | null
  area: Box | null
  size: { width: number; height: number } | null
}

const EMPTY: Layout = { target: null, area: null, size: null }

/** 강조 테두리와 대상 사이 여백 */
const RING_GAP = 4

/**
 * 단계 안내: 지금 할 일 한 문장과 방금 한 일의 한 줄을 보이는 안내 상자, 강조 테두리, 단계가 바뀐 것을 읽어 주는 aria-live.
 * 강조는 화면마다(requestAnimationFrame) 대상을 다시 찾아 자리를 맞춘다. 그래서 스크롤·크기 변화·나중에 나타나는 요소를 따라간다.
 * 강조와 안내 상자는 포인터를 막지 않는다. 실제 요소는 사용자가 직접 누른다.
 */
export function TutorialCoach({ state, root, onFinish }: Props) {
  const target = activeTarget(state)
  const instruction = currentInstruction(state)
  const after = afterLine(state)
  const progress = progressLabel(state)
  const showBox = state.phase === 'step' || state.phase === 'review'
  const boxRef = useRef<HTMLDivElement>(null)
  const finishRef = useRef<HTMLButtonElement>(null)
  const [layout, setLayout] = useState<Layout>(EMPTY)

  // 4단계를 마치고 그래프를 보는 동안에는 할 일이 "마치기"뿐이라 초점을 옮긴다 (작업 공간을 Tab으로 다 지나지 않게)
  useEffect(() => {
    if (state.phase === 'review') finishRef.current?.focus()
  }, [state.phase])

  useEffect(() => {
    if (!showBox || root === null) return
    let frame = 0
    let scrolled = false
    const tick = () => {
      const el = target === null ? null : findTutorialTarget(root, target)
      // 단계마다 한 번, 대상이 스크롤 밖에 있으면 보이는 곳까지만 옮긴다 (초점은 옮기지 않는다)
      if (el && !scrolled) {
        scrolled = true
        el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      }
      const box = boxRef.current?.getBoundingClientRect()
      const next: Layout = {
        target: el ? visibleBox(el, root) : null,
        area: toBox((state.phase === 'review' && graphArea(root)) || root.getBoundingClientRect()),
        size: box ? { width: box.width, height: box.height } : null,
      }
      setLayout((prev) =>
        sameBox(prev.target, next.target) &&
        sameBox(prev.area, next.area) &&
        prev.size?.width === next.size?.width &&
        prev.size?.height === next.size?.height
          ? prev
          : next,
      )
      frame = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(frame)
    // 단계가 바뀌면 다시 찾고 한 번 스크롤한다
  }, [showBox, root, target, state.step, state.phase])

  const spoken = [progress, after, instruction].filter(Boolean).join(' ')
  const highlight = showBox && target !== null ? layout.target : null
  // 그래프를 보는 동안은 노드·연결을 가리지 않게 위쪽 구석에 둔다
  const pos =
    layout.area && layout.size
      ? state.phase === 'review'
        ? placeCoachCorner(layout.size, layout.area)
        : placeCoach(highlight, layout.size, layout.area)
      : null

  return (
    <>
      <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {spoken}
      </p>
      {highlight && (
        <div
          className={styles.highlight}
          aria-hidden="true"
          style={{
            left: highlight.left - RING_GAP,
            top: highlight.top - RING_GAP,
            width: highlight.width + RING_GAP * 2,
            height: highlight.height + RING_GAP * 2,
          }}
        />
      )}
      {showBox && (
        <div
          ref={boxRef}
          className={styles.box}
          data-corner={state.phase === 'review' || undefined}
          data-placed={pos ? true : undefined}
          style={pos ? { left: pos.left, top: pos.top } : undefined}
        >
          {after && (
            <p key={`after-${state.lastDone}`} className={styles.after}>
              {after}
            </p>
          )}
          {instruction && (
            <p key={`step-${state.step}`} className={styles.instruction}>
              {instruction}
            </p>
          )}
          {state.phase === 'review' && (
            <div className={styles.actions}>
              <Button ref={finishRef} onClick={onFinish}>
                {FINISH_LABEL}
              </Button>
            </div>
          )}
        </div>
      )}
    </>
  )
}
