import { describe, expect, it } from 'vitest'
import { demoReducer, initialDemo, type DemoAction, type DemoState } from './demoState'

const run = (actions: DemoAction[], count = 2): DemoState =>
  actions.reduce((s, a) => demoReducer(s, a, count), initialDemo())

describe('demoReducer', () => {
  it('카드를 넣으면 노트에 들어가고 다음 카드로 넘어간다', () => {
    const s = run([{ type: 'insert' }])
    expect(s.inserted).toEqual([0])
    expect(s.card).toBe(1)
    expect(s.announce).toContain('이해함')
  })

  it('알고 있던 내용은 넣지 않고 넘긴다', () => {
    const s = run([{ type: 'known' }])
    expect(s.inserted).toEqual([])
    expect(s.card).toBe(1)
  })

  it('마지막 카드까지 답하면 카드가 없다', () => {
    const s = run([{ type: 'known' }, { type: 'insert' }])
    expect(s.card).toBeNull()
    expect(s.inserted).toEqual([1])
    expect(demoReducer(s, { type: 'insert' }, 2)).toBe(s)
  })

  it('이해가 안 됨은 카드를 그대로 두고 챗봇을 연다', () => {
    const s = run([{ type: 'confused' }])
    expect(s.chat).toBe(true)
    expect(s.card).toBe(0)
    expect(run([{ type: 'confused' }, { type: 'closeChat' }]).chat).toBe(false)
  })

  it('챗봇을 연 뒤에도 카드를 넣으면 말풍선이 닫힌다', () => {
    const s = run([{ type: 'confused' }, { type: 'insert' }])
    expect(s.chat).toBe(false)
    expect(s.inserted).toEqual([0])
  })

  it('다시 해 보기는 처음으로 돌린다', () => {
    const s = run([{ type: 'insert' }, { type: 'insert' }, { type: 'reset' }])
    expect(s.card).toBe(0)
    expect(s.inserted).toEqual([])
  })
})
