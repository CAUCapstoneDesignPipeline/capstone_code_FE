import { describe, expect, it } from 'vitest'
import {
  COLLAPSE_ZOOM,
  EXPAND_ZOOM,
  isTap,
  nextExpansion,
  zoomArmAfterCollapse,
  zoomGestureEnd,
  type Expansion,
} from './bridgeExpansion'

const all = () => true
const of = (entries: [string, 'click' | 'zoom'][]): Expansion => new Map(entries)

describe('nextExpansion', () => {
  it('빈 곳 누르기(clear)는 눌러서 펼친 주제와 확대로 펼친 주제를 모두 접는다', () => {
    const next = nextExpansion(
      of([
        ['a', 'click'],
        ['b', 'zoom'],
      ]),
      { type: 'clear' },
      all,
    )
    expect([...next]).toEqual([])
  })

  it('펼친 것이 없으면 clear는 같은 상태를 돌려준다 (다시 그리지 않는다)', () => {
    const prev = of([])
    expect(nextExpansion(prev, { type: 'clear' }, all)).toBe(prev)
  })

  it('주제를 다시 누르면 그 주제만 접고 나머지는 둔다', () => {
    const next = nextExpansion(
      of([
        ['a', 'click'],
        ['b', 'click'],
      ]),
      { type: 'toggle', id: 'a' },
      all,
    )
    expect([...next.keys()]).toEqual(['b'])
  })

  it('펼칠 수 없는 주제(이어진 노트 없음)는 누르거나 선으로 펼치지 않는다', () => {
    const prev = of([])
    const lonely = (id: string) => id !== 'z'
    expect(nextExpansion(prev, { type: 'toggle', id: 'z' }, lonely)).toBe(prev)
    expect([...nextExpansion(prev, { type: 'expand', ids: ['a', 'z'] }, lonely).keys()]).toEqual([
      'a',
    ])
  })

  it('확대로 펼친 주제는 하나뿐이고, 축소로 접어도 눌러서 펼친 주제는 남는다', () => {
    const opened = nextExpansion(of([['a', 'click']]), { type: 'zoom', open: 'b' }, all)
    const moved = nextExpansion(opened, { type: 'zoom', open: 'c' }, all)
    expect([...moved]).toEqual([
      ['a', 'click'],
      ['c', 'zoom'],
    ])
    expect([...nextExpansion(moved, { type: 'zoom', open: null }, all)]).toEqual([['a', 'click']])
  })
})

describe('isTap (누르기와 끌기)', () => {
  it('마우스는 4px, 손가락은 8px까지 누르기다. 그보다 움직이면 끌기라 접지 않는다', () => {
    expect(isTap(3, 2, false)).toBe(true)
    expect(isTap(5, 0, false)).toBe(false)
    expect(isTap(5, 5, true)).toBe(true)
    expect(isTap(9, 0, true)).toBe(false)
  })
})

describe('zoomGestureEnd (확대로 펼치기)', () => {
  const high = EXPAND_ZOOM + 0.4

  it('문턱 위에서 확대·이동이 끝나면 펼친다', () => {
    expect(zoomGestureEnd(true, high, true)).toEqual({ armed: true, action: 'open' })
  })

  it('보기가 바뀌지 않은 끝(그냥 누르기)은 아무것도 하지 않는다', () => {
    expect(zoomGestureEnd(true, high, false)).toEqual({ armed: true, action: null })
  })

  it('확대한 채로 빈 곳을 눌러 접으면, 화면을 옮겨도 다시 펼치지 않는다', () => {
    const armed = zoomArmAfterCollapse(high)
    expect(armed).toBe(false)
    expect(zoomGestureEnd(armed, high, true)).toEqual({ armed: false, action: null })
    expect(zoomGestureEnd(armed, high + 1, true)).toEqual({ armed: false, action: null })
  })

  it('접은 뒤 문턱 아래로 축소했다가 다시 확대하면 펼친다', () => {
    let armed = zoomArmAfterCollapse(high)
    const down = zoomGestureEnd(armed, EXPAND_ZOOM - 0.1, true)
    armed = down.armed
    expect(down.action).toBeNull()
    expect(zoomGestureEnd(armed, high, true)).toEqual({ armed: true, action: 'open' })
  })

  it('접는 문턱 아래로 축소하면 확대로 펼친 주제를 접고 다시 켠다', () => {
    expect(zoomGestureEnd(false, COLLAPSE_ZOOM - 0.1, true)).toEqual({
      armed: true,
      action: 'close',
    })
  })

  it('문턱 아래에서 접었으면 확대로 펼치기는 켜진 채다', () => {
    expect(zoomArmAfterCollapse(1)).toBe(true)
  })
})
