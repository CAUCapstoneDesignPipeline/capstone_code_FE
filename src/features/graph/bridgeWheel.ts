/**
 * 전체 그래프 v2의 휠 입력. 맥 트랙패드의 두 손가락 쓸기와 마우스 휠은 화면 이동,
 * 핀치(브라우저가 ctrlKey를 붙인 wheel로 보낸다)와 Ctrl·Cmd+휠은 확대다.
 * 마우스 휠과 트랙패드 쓸기는 구별할 수 없어 둘 다 이동으로 받는다
 */

/** WheelEvent.deltaMode: 1은 줄 단위, 2는 페이지 단위 */
const DOM_DELTA_LINE = 1
const DOM_DELTA_PAGE = 2
/** 줄 단위 휠의 한 줄 (px). Firefox의 마우스 휠이 줄 단위로 온다 */
export const WHEEL_LINE_PX = 16

export type WheelInput = Pick<
  WheelEvent,
  'deltaX' | 'deltaY' | 'deltaMode' | 'shiftKey' | 'ctrlKey' | 'metaKey'
>

/** 이 휠 입력이 확대인지. 핀치(ctrlKey)와 Ctrl·Cmd+휠 */
export function wheelZooms(event: Pick<WheelEvent, 'ctrlKey' | 'metaKey'>): boolean {
  return event.ctrlKey || event.metaKey
}

/**
 * 휠 한 번으로 화면을 얼마나 옮기는지 (화면 px). 보기는 반대로 움직인다: 아래로 쓸면 내용이 위로 올라간다.
 * page는 페이지 단위 휠의 한 페이지 크기 (보통 그래프 영역의 너비·높이)
 */
export function wheelPan(
  event: Pick<WheelInput, 'deltaX' | 'deltaY' | 'deltaMode' | 'shiftKey'>,
  page: { width: number; height: number },
): { dx: number; dy: number } {
  let { deltaX: dx, deltaY: dy } = event
  // Shift+휠은 가로 이동이다. 맥은 브라우저가 이미 deltaX로 바꿔 보내고, 윈도우는 deltaY로 온다
  if (event.shiftKey && dx === 0) {
    dx = dy
    dy = 0
  }
  if (event.deltaMode === DOM_DELTA_LINE) {
    dx *= WHEEL_LINE_PX
    dy *= WHEEL_LINE_PX
  } else if (event.deltaMode === DOM_DELTA_PAGE) {
    dx *= page.width
    dy *= page.height
  }
  return { dx: -dx || 0, dy: -dy || 0 }
}

/** Safari 핀치(GestureEvent)의 배율. scale은 핀치를 시작할 때를 1로 둔 값이다 */
export function pinchScale(startK: number, scale: number, min: number, max: number): number {
  if (!Number.isFinite(scale) || scale <= 0) return startK
  return Math.max(min, Math.min(max, startK * scale))
}
