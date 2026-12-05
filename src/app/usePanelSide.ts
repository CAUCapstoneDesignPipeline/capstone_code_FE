import { useRef, useState, useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import {
  clampWidth,
  isNarrow,
  parseStoredWidth,
  PANEL_WIDTHS,
  placement,
  type Side,
} from './panelLayout'

const STORAGE_KEYS: Record<Side, { collapsed: string; width: string }> = {
  sidebar: { collapsed: 'capstone.sidebar.collapsed', width: 'capstone.sidebar.width' },
  panel: { collapsed: 'capstone.panel.collapsed', width: 'capstone.panel.width' },
}

/** 저장소를 쓸 수 없으면(사생활 보호 창 등) 저장하지 않은 것으로 본다 */
function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // 저장하지 못해도 이번 화면에서는 그대로 둔다
  }
}

function subscribeResize(onChange: () => void) {
  window.addEventListener('resize', onChange)
  return () => window.removeEventListener('resize', onChange)
}

/** 창 너비. 서버 렌더링(테스트)에서는 넓은 창으로 본다 */
export function useViewportWidth(): number {
  return useSyncExternalStore(
    subscribeResize,
    () => window.innerWidth,
    () => 1440,
  )
}

interface SetOpenOptions {
  /** 접기·펴기 버튼으로 바꿨을 때: 누른 버튼이 사라지므로 초점을 반대쪽 버튼으로 옮긴다 */
  moveFocus?: boolean
}

/**
 * 칸 하나의 접힘·너비 상태 (#116).
 * 접힘과 너비는 이 브라우저에 기억한다. 좁은 창에서 겹쳐 띄운 것은 기억하지 않는다.
 */
export function usePanelSide<T extends HTMLElement = HTMLElement>(
  side: Side,
  viewportWidth: number,
) {
  const narrow = isNarrow(side, viewportWidth)
  const keys = STORAGE_KEYS[side]
  const [collapsed, setCollapsed] = useState(() => read(keys.collapsed) === 'true')
  const [overlayOpen, setOverlayOpen] = useState(false)
  const [width, setWidthState] = useState(() => parseStoredWidth(side, read(keys.width)))
  /** 칸 전체 (접을 때 초점이 이 안에 있었는지 본다) */
  const containerRef = useRef<T>(null)
  const collapseRef = useRef<HTMLButtonElement>(null)
  const expandRef = useRef<HTMLButtonElement>(null)

  // 창 너비가 문턱을 넘나들면 겹쳐 띄운 칸은 닫는다. 넓어지면 저장한 상태로 돌아간다.
  const [prevNarrow, setPrevNarrow] = useState(narrow)
  if (prevNarrow !== narrow) {
    setPrevNarrow(narrow)
    setOverlayOpen(false)
  }

  const where = placement(collapsed, overlayOpen, narrow)

  function setOpen(open: boolean, { moveFocus = true }: SetOpenOptions = {}) {
    if (open === (where !== 'hidden')) return
    const focusInside = containerRef.current?.contains(document.activeElement) ?? false
    flushSync(() => {
      if (narrow) setOverlayOpen(open)
      else setCollapsed(!open)
    })
    // 접어서 초점이 사라질 자리에 있었으면 펴기 버튼으로 옮긴다 (단축키로 접어도 초점을 잃지 않게)
    if (moveFocus || (!open && focusInside)) (open ? collapseRef : expandRef).current?.focus()
    if (!narrow) write(keys.collapsed, String(!open))
  }

  function setWidth(next: number) {
    const value = clampWidth(side, next)
    setWidthState(value)
    write(keys.width, String(value))
  }

  return {
    placement: where,
    open: where !== 'hidden',
    setOpen,
    width,
    setWidth,
    resetWidth: () => setWidth(PANEL_WIDTHS[side].initial),
    containerRef,
    collapseRef,
    expandRef,
  }
}
