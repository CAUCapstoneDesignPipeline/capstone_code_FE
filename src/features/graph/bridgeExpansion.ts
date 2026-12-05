// 전체 그래프 v2 노트 단계의 펼침 상태와 그것을 바꾸는 입력의 판정. 화면(BridgeView)과 캔버스(BridgeCanvas)가 함께 쓰는 순수 함수만 둔다.

/** 펼친 까닭. 확대로 펼친 주제만 축소하면 접힌다 */
export type ExpandSource = 'click' | 'zoom'

/** 펼친 주제 id → 펼친 까닭 */
export type Expansion = ReadonlyMap<string, ExpandSource>

export type ExpansionAction =
  /** 빈 곳 누르기·Esc·"모두 접기": 모두 접는다 */
  | { type: 'clear' }
  /** 주제 누르기: 접혀 있으면 펼치고, 펼쳐져 있으면 그 주제만 접는다 */
  | { type: 'toggle'; id: string }
  /** 주제 사이 선 누르기: 양쪽 주제를 펼친다 */
  | { type: 'expand'; ids: readonly string[] }
  /** 확대로 펼치기(open에 주제 id)와 축소로 접기(open이 null). 확대로 펼친 주제는 한 번에 하나다 */
  | { type: 'zoom'; open: string | null }

/** 확대로 펼치는 배율과, 확대로 펼친 주제를 접는 배율. 사이를 두어 문턱에서 깜박이지 않게 한다 */
export const EXPAND_ZOOM = 1.8
export const COLLAPSE_ZOOM = 1.35

/** 누르기로 보는 최대 이동 (px). 넘으면 끌기(화면 옮기기, 노드 끌기)다 */
const TAP_SLOP = { mouse: 4, touch: 8 }

/**
 * 다음 펼침 상태. expandable은 그 주제를 펼칠 수 있는지(연결에 걸린 노트가 있는지)다.
 * 바뀐 것이 없으면 prev를 그대로 돌려준다 (React가 다시 그리지 않는다).
 */
export function nextExpansion(
  prev: Expansion,
  action: ExpansionAction,
  expandable: (id: string) => boolean,
): Expansion {
  const next = new Map(prev)
  switch (action.type) {
    case 'clear':
      next.clear()
      break
    case 'toggle':
      if (next.has(action.id)) next.delete(action.id)
      else if (expandable(action.id)) next.set(action.id, 'click')
      break
    case 'expand':
      for (const id of action.ids) if (expandable(id)) next.set(id, 'click')
      break
    case 'zoom':
      // 눌러서 펼친 주제는 축소해도 그대로 둔다
      for (const [id, source] of prev) if (source === 'zoom') next.delete(id)
      if (action.open && !prev.has(action.open) && expandable(action.open))
        next.set(action.open, 'zoom')
      break
  }
  return next.size === prev.size && [...next].every(([id, v]) => prev.get(id) === v) ? prev : next
}

/** 누른 뒤 이만큼 움직였어도 누르기인지 (아니면 끌기). 손가락은 마우스보다 넉넉하다 */
export function isTap(dx: number, dy: number, touch: boolean): boolean {
  return Math.hypot(dx, dy) <= (touch ? TAP_SLOP.touch : TAP_SLOP.mouse)
}

/**
 * 확대·이동 한 번이 끝났을 때 확대로 펼치기를 어떻게 할지.
 * - 보기가 바뀌지 않은 끝(그냥 누르기)은 아무것도 하지 않는다.
 * - 접는 문턱 아래면 확대로 펼친 주제를 접는다.
 * - 펼치는 문턱 위면 가운데 주제를 펼친다. 단 사용자가 문턱 위에서 직접 접은 뒤에는(armed=false)
 *   펼치는 문턱 아래로 한 번 내려갔다가 다시 올라와야 펼친다. 그러지 않으면 화면을 옮기기만 해도 접은 주제가 다시 펼쳐진다.
 */
export function zoomGestureEnd(
  armed: boolean,
  k: number,
  moved: boolean,
): { armed: boolean; action: 'open' | 'close' | null } {
  if (!moved) return { armed, action: null }
  if (k < COLLAPSE_ZOOM) return { armed: true, action: 'close' }
  if (k < EXPAND_ZOOM) return { armed: true, action: null }
  return { armed, action: armed ? 'open' : null }
}

/** 사용자가 주제를 접었을 때(빈 곳 누르기, Esc, 주제 다시 누르기, "모두 접기") 확대로 펼치기를 다시 켤지. 펼치는 문턱 위면 끈다 */
export function zoomArmAfterCollapse(k: number): boolean {
  return k < EXPAND_ZOOM
}
