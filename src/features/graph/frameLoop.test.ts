import { describe, expect, it } from 'vitest'
import { FrameLoop } from './frameLoop'

/** 손으로 넘기는 requestAnimationFrame */
function fakeFrames() {
  let next = 1
  const queue = new Map<number, FrameRequestCallback>()
  return {
    raf: (callback: FrameRequestCallback) => {
      queue.set(next, callback)
      return next++
    },
    cancel: (id: number) => queue.delete(id),
    get pending() {
      return queue.size
    },
    /** 지금 걸린 콜백을 모두 한 번씩 부른다 (화면 한 번 갱신) */
    flush(now: number) {
      const due = [...queue.values()]
      queue.clear()
      for (const callback of due) callback(now)
    },
  }
}

describe('FrameLoop', () => {
  it('여러 번 요청해도 프레임은 하나만 걸린다', () => {
    const frames = fakeFrames()
    const loop = new FrameLoop(() => {}, frames.raf, frames.cancel)
    loop.request()
    loop.request()
    expect(frames.pending).toBe(1)
    expect(loop.pending).toBe(true)
  })

  it('프레임 안에서 다시 깨우고 끝에서 또 걸어도 루프가 늘지 않는다', () => {
    const frames = fakeFrames()
    let runs = 0
    const loop = new FrameLoop(
      () => {
        runs += 1
        loop.request() // 보기 이동 → zoom 이벤트 → wake
        loop.request() // 프레임 끝에서 다음 프레임
      },
      frames.raf,
      frames.cancel,
    )
    loop.request()
    for (let i = 0; i < 20; i++) frames.flush(i * 16)
    expect(runs).toBe(20)
    expect(frames.pending).toBe(1)
  })

  it('cancel하면 걸린 프레임을 지우고 다시 걸 수 있다', () => {
    const frames = fakeFrames()
    let runs = 0
    const loop = new FrameLoop(() => (runs += 1), frames.raf, frames.cancel)
    loop.request()
    loop.cancel()
    expect(frames.pending).toBe(0)
    expect(loop.pending).toBe(false)
    loop.request()
    frames.flush(0)
    expect(runs).toBe(1)
  })
})
