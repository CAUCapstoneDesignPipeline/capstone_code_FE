// 랜딩 연출의 계산만 모아 둔다 (작업계획 5장 공통 기반). 화면·브라우저에 기대지 않는 순수 함수라 테스트로 확인한다.

export function clamp(value: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, value))
}

/** 전체 진행률 p(0~1) 가운데 [start, end] 구간을 0~1로 다시 편다. 구간 앞은 0, 뒤는 1 */
export function segment(p: number, start: number, end: number): number {
  if (end <= start) return p >= end ? 1 : 0
  return clamp((p - start) / (end - start))
}

/** 진행률을 장면 번호(0 … count-1)로. 끝(1)은 마지막 장면이다 */
export function sceneAt(progress: number, count: number): number {
  if (count <= 1) return 0
  return Math.min(count - 1, Math.floor(clamp(progress) * count))
}

/**
 * 고정 구간의 진행률. 구간 맨 위가 화면 맨 위에 닿으면 0, 구간 맨 아래가 화면 맨 아래에 닿으면 1.
 * top은 화면 기준 구간 위치(getBoundingClientRect().top), height는 구간 높이, viewport는 화면 높이.
 */
export function pinnedProgress(top: number, height: number, viewport: number): number {
  const travel = height - viewport
  if (travel <= 0) return top <= 0 ? 1 : 0
  return clamp(-top / travel)
}

export function easeOutCubic(t: number): number {
  const u = 1 - clamp(t)
  return 1 - u * u * u
}

/**
 * 숫자가 0에서 올라가는 동안의 글자. "89.4%", "67.3%", "9 / 14명"처럼 문구 안의 첫 숫자만 올리고 나머지는 그대로 둔다.
 * 소수 자릿수는 최종 값과 같게 유지해 글자 폭이 흔들리지 않게 한다. t는 0~1 (1이면 최종 문구 그대로).
 */
export function countUpText(final: string, t: number): string {
  const match = /\d+(?:\.\d+)?/.exec(final)
  if (!match) return final
  if (t >= 1) return final
  const digits = match[0].includes('.') ? match[0].split('.')[1].length : 0
  const target = Number(match[0])
  const value = (target * easeOutCubic(t)).toFixed(digits)
  return final.slice(0, match.index) + value + final.slice(match.index + match[0].length)
}

/**
 * 포인터 보간 한 걸음. 프레임 간격(dtMs)이 달라도 같은 빠르기로 따라간다.
 * rate는 1초에 남은 거리의 몇 분의 몇을 줄이는지 (클수록 빠름).
 */
export function lerpStep(current: number, target: number, rate: number, dtMs: number): number {
  const keep = Math.exp((-rate * dtMs) / 1000)
  return target + (current - target) * keep
}

/** 보간이 목표에 거의 닿았는지. 닿았으면 프레임 루프를 멈춘다 */
export function settled(current: number, target: number, epsilon = 0.001): boolean {
  return Math.abs(current - target) < epsilon
}

export interface Rect {
  left: number
  top: number
  right: number
  bottom: number
}

export function pointInRect(x: number, y: number, rect: Rect): boolean {
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom
}

/** 화면 위 포인터 좌표를 화면 가운데 기준 -1~1로 */
export function normalizedPointer(
  x: number,
  y: number,
  width: number,
  height: number,
): { x: number; y: number } {
  if (width <= 0 || height <= 0) return { x: 0, y: 0 }
  return { x: clamp((x / width) * 2 - 1, -1, 1), y: clamp((y / height) * 2 - 1, -1, 1) }
}
