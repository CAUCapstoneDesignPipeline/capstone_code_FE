/** 전체 그래프 v2의 배율 범위 (50%~400%) */
export const ZOOM_MIN = 0.5
export const ZOOM_MAX = 4
/** 확대·축소 단추 한 번의 배율 */
export const ZOOM_STEP = 1.25

/**
 * 슬라이더 값은 배율의 log2 × 100이다 (50% → -100, 100% → 0, 400% → 200).
 * 같은 거리를 끌면 같은 비율로 확대·축소되고 100%가 1/3 지점에 온다
 */
export const SLIDER_MIN = Math.round(Math.log2(ZOOM_MIN) * 100)
export const SLIDER_MAX = Math.round(Math.log2(ZOOM_MAX) * 100)
/** 방향키 한 번 (약 7%) */
export const SLIDER_KEY_STEP = 10
/** Page Up·Down 한 번 (단추 한 번과 같은 25%) */
export const SLIDER_PAGE_STEP = Math.round(Math.log2(ZOOM_STEP) * 100)

export function clampScale(k: number): number {
  return Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, k))
}

export function scaleToSlider(k: number): number {
  return Math.round(Math.log2(clampScale(k)) * 100)
}

export function sliderToScale(value: number): number {
  return clampScale(2 ** (value / 100))
}

export function scalePercent(k: number): number {
  return Math.round(k * 100)
}

/** 눌린 키로 슬라이더 값을 얼마나 옮기는지. 슬라이더가 스스로 처리할 키(Home·End 등)는 null */
export function sliderKeyStep(key: string): number | null {
  switch (key) {
    case 'ArrowRight':
    case 'ArrowUp':
      return SLIDER_KEY_STEP
    case 'ArrowLeft':
    case 'ArrowDown':
      return -SLIDER_KEY_STEP
    case 'PageUp':
      return SLIDER_PAGE_STEP
    case 'PageDown':
      return -SLIDER_PAGE_STEP
    default:
      return null
  }
}

/**
 * 캔버스의 지금 배율. 캔버스는 확대·이동마다(초당 60번까지) 알리므로,
 * 화면 전체를 다시 그리지 않도록 확대 막대만 useSyncExternalStore로 구독한다
 */
export interface ScaleStore {
  get: () => number
  set: (k: number) => void
  subscribe: (listener: () => void) => () => void
}

export function createScaleStore(initial = 1): ScaleStore {
  let value = initial
  const listeners = new Set<() => void>()
  return {
    get: () => value,
    set: (k) => {
      if (k === value) return
      value = k
      for (const listener of listeners) listener()
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
