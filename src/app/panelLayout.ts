/** 접고 펴며 너비를 바꿀 수 있는 양옆 칸: 왼쪽 사이드바, 오른쪽 추천·챗봇 패널 (#116) */
export type Side = 'sidebar' | 'panel'

/** 칸마다 끌어서 바꿀 수 있는 너비. 기본값은 Figma 폭(260, 300)이다 */
export const PANEL_WIDTHS: Record<Side, { min: number; initial: number; max: number }> = {
  sidebar: { min: 200, initial: 260, max: 420 },
  panel: { min: 260, initial: 300, max: 480 },
}

/** 양옆 칸을 넓혀도 가운데(편집기·그래프)에 남기는 너비 */
export const MAIN_MIN_WIDTH = 400

/** 창이 이보다 좁으면 그 칸을 접어 두고, 펴면 가운데 위에 겹쳐 띄운다. 오른쪽 패널부터 접는다 */
export const NARROW_BELOW: Record<Side, number> = { sidebar: 800, panel: 1100 }

/** 겹쳐 띄운 칸 옆에 남기는 틈 (바깥을 눌러 닫을 자리) */
const OVERLAY_GAP = 48

/** 화살표 키로 한 번에 바꾸는 너비 */
export const KEY_STEP = 16

export function isNarrow(side: Side, viewportWidth: number): boolean {
  return viewportWidth < NARROW_BELOW[side]
}

/** docked: 가운데 옆에 나란히 / overlay: 가운데 위에 겹쳐 / hidden: 접힘 */
export type Placement = 'docked' | 'overlay' | 'hidden'

/**
 * 칸이 지금 놓이는 자리. 좁은 창에서는 저장한 접힘 상태와 상관없이 접어 두고, 펴면 겹쳐 띄운다.
 * 창을 다시 넓히면 저장한 상태로 돌아간다.
 */
export function placement(collapsed: boolean, overlayOpen: boolean, narrow: boolean): Placement {
  if (narrow) return overlayOpen ? 'overlay' : 'hidden'
  return collapsed ? 'hidden' : 'docked'
}

export function clampWidth(side: Side, width: number): number {
  const { min, initial, max } = PANEL_WIDTHS[side]
  if (!Number.isFinite(width)) return initial
  return Math.min(max, Math.max(min, Math.round(width)))
}

/** 브라우저에 저장한 너비. 없거나 읽을 수 없으면 기본 너비 */
export function parseStoredWidth(side: Side, raw: string | null): number {
  if (raw === null || raw.trim() === '') return PANEL_WIDTHS[side].initial
  return clampWidth(side, Number(raw))
}

/**
 * 나란히 놓인 칸의 실제 너비. 저장한 너비를 다 쓰면 가운데가 MAIN_MIN_WIDTH보다 좁아질 때
 * 오른쪽 패널부터 최소 너비까지 줄이고, 그래도 모자라면 사이드바를 줄인다. 저장한 값은 바꾸지 않는다.
 * null은 나란히 놓이지 않은 칸이다.
 */
export function fitWidths(
  viewportWidth: number,
  sidebar: number | null,
  panel: number | null,
): { sidebar: number | null; panel: number | null } {
  let over = (sidebar ?? 0) + (panel ?? 0) + MAIN_MIN_WIDTH - viewportWidth
  let p = panel
  let s = sidebar
  if (over > 0 && p !== null) {
    const cut = Math.min(over, p - PANEL_WIDTHS.panel.min)
    p -= cut
    over -= cut
  }
  if (over > 0 && s !== null) s -= Math.min(over, s - PANEL_WIDTHS.sidebar.min)
  return { sidebar: s, panel: p }
}

/** 겹쳐 띄운 칸의 너비: 옆에 바깥을 누를 틈을 남긴다 */
export function overlayWidth(side: Side, width: number, viewportWidth: number): number {
  return Math.max(
    Math.min(PANEL_WIDTHS[side].min, viewportWidth),
    Math.min(width, viewportWidth - OVERLAY_GAP),
  )
}

/**
 * 끄는 동안 이 칸이 가질 수 있는 가장 큰 너비.
 * 나란히 놓였으면 반대쪽 칸(otherWidth)과 가운데 최소 너비를 남긴다.
 */
export function dragMax(
  side: Side,
  viewportWidth: number,
  where: Placement,
  otherWidth: number | null,
): number {
  const { min, max } = PANEL_WIDTHS[side]
  const room =
    where === 'overlay'
      ? viewportWidth - OVERLAY_GAP
      : viewportWidth - (otherWidth ?? 0) - MAIN_MIN_WIDTH
  return Math.max(min, Math.min(max, room))
}

interface ShortcutKey {
  code: string
  metaKey: boolean
  ctrlKey: boolean
  shiftKey: boolean
  altKey: boolean
}

/** ⌘\ (Windows·Linux는 Ctrl+\)는 사이드바, Shift를 더하면 오른쪽 패널. 한글 자판의 ₩ 자리도 같은 키다 */
export function shortcutSide(e: ShortcutKey, mac: boolean): Side | null {
  const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey
  if (!mod || e.altKey || e.code !== 'Backslash') return null
  return e.shiftKey ? 'panel' : 'sidebar'
}

export function shortcutLabel(side: Side, mac: boolean): string {
  if (mac) return side === 'sidebar' ? '⌘\\' : '⌘⇧\\'
  return side === 'sidebar' ? 'Ctrl+\\' : 'Ctrl+Shift+\\'
}

export function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return false
  return /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
}
