/**
 * requestAnimationFrame을 한 번에 하나만 걸어 두는 프레임 루프.
 * 프레임을 그리는 도중에 다시 요청해도(보기를 옮기면 d3-zoom 이벤트가 돌아와 다시 깨우는 경우) 다음 프레임은 하나만 걸린다
 */
export class FrameLoop {
  private id = 0
  private readonly run: (now: number) => void
  private readonly raf: (callback: FrameRequestCallback) => number
  private readonly cancelRaf: (id: number) => void

  constructor(
    run: (now: number) => void,
    raf: (callback: FrameRequestCallback) => number = (callback) => requestAnimationFrame(callback),
    cancelRaf: (id: number) => void = (id) => cancelAnimationFrame(id),
  ) {
    this.run = run
    this.raf = raf
    this.cancelRaf = cancelRaf
  }

  /** 다음 프레임이 걸려 있는지 */
  get pending(): boolean {
    return this.id !== 0
  }

  /** 다음 프레임을 건다. 이미 걸려 있으면 그대로 둔다 */
  request() {
    if (this.id === 0) this.id = this.raf(this.tick)
  }

  cancel() {
    if (this.id !== 0) this.cancelRaf(this.id)
    this.id = 0
  }

  private readonly tick = (now: number) => {
    this.id = 0
    this.run(now)
  }
}
