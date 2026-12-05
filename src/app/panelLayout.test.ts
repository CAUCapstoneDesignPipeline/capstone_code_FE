import { describe, expect, it } from 'vitest'
import {
  clampWidth,
  dragMax,
  fitWidths,
  MAIN_MIN_WIDTH,
  overlayWidth,
  parseStoredWidth,
  placement,
  shortcutSide,
} from './panelLayout'

const key = (
  code: string,
  mods: Partial<Record<'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey', boolean>> = {},
) => ({
  code,
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  ...mods,
})

describe('placement', () => {
  it('넓은 창에서는 저장한 접힘 상태를 따른다', () => {
    expect(placement(false, false, false)).toBe('docked')
    expect(placement(true, false, false)).toBe('hidden')
  })

  it('좁은 창에서는 저장한 상태와 상관없이 접어 두고, 펴면 겹쳐 띄운다', () => {
    expect(placement(false, false, true)).toBe('hidden')
    expect(placement(true, true, true)).toBe('overlay')
  })
})

describe('너비', () => {
  it('저장한 값이 없거나 이상하면 기본 너비, 범위를 넘으면 끝 값으로 맞춘다', () => {
    expect(parseStoredWidth('sidebar', null)).toBe(260)
    expect(parseStoredWidth('panel', 'abc')).toBe(300)
    expect(parseStoredWidth('sidebar', '999')).toBe(420)
    expect(clampWidth('panel', 100)).toBe(260)
  })

  it('가운데가 400보다 좁아지면 패널부터 최소 너비까지 줄이고, 그다음 사이드바를 줄인다', () => {
    expect(fitWidths(1600, 420, 480)).toEqual({ sidebar: 420, panel: 480 })
    expect(fitWidths(1200, 420, 480)).toEqual({ sidebar: 420, panel: 380 })
    expect(fitWidths(1000, 420, 480)).toEqual({ sidebar: 340, panel: 260 })
    const { sidebar, panel } = fitWidths(1000, 420, 480)
    expect(1000 - sidebar! - panel!).toBe(MAIN_MIN_WIDTH)
  })

  it('나란히 놓이지 않은 칸은 빼고 계산한다', () => {
    expect(fitWidths(900, 420, null)).toEqual({ sidebar: 420, panel: null })
  })

  it('끌 수 있는 너비는 반대쪽 칸과 가운데 400을 남긴다', () => {
    expect(dragMax('sidebar', 1600, 'docked', 300)).toBe(420)
    expect(dragMax('panel', 1100, 'docked', 260)).toBe(440)
    expect(dragMax('panel', 900, 'docked', 260)).toBe(260)
    expect(dragMax('sidebar', 600, 'overlay', null)).toBe(420)
  })

  it('겹쳐 띄운 칸은 옆에 누를 틈을 남긴다', () => {
    expect(overlayWidth('sidebar', 420, 400)).toBe(352)
    expect(overlayWidth('panel', 300, 1000)).toBe(300)
  })
})

describe('단축키', () => {
  it('Mac은 ⌘\\ 사이드바, ⌘⇧\\ 패널', () => {
    expect(shortcutSide(key('Backslash', { metaKey: true }), true)).toBe('sidebar')
    expect(shortcutSide(key('Backslash', { metaKey: true, shiftKey: true }), true)).toBe('panel')
    expect(shortcutSide(key('Backslash', { ctrlKey: true }), true)).toBeNull()
  })

  it('Windows·Linux는 Ctrl, 다른 키나 Alt를 더하면 무시한다', () => {
    expect(shortcutSide(key('Backslash', { ctrlKey: true }), false)).toBe('sidebar')
    expect(shortcutSide(key('Backslash', { ctrlKey: true, altKey: true }), false)).toBeNull()
    expect(shortcutSide(key('KeyB', { ctrlKey: true }), false)).toBeNull()
  })
})
