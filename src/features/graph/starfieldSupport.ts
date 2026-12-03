// 별 무리를 쓸 수 있는지 (3D 별 무리 적용계획 4.5). three.js를 불러오기 전에 BridgeCanvas가 읽으므로 가볍게 둔다.

let broken = false

/** WebGL2가 있고, 이 탭에서 별 무리가 아직 실패하지 않았는지 */
export function starfieldSupported(): boolean {
  return !broken && typeof window !== 'undefined' && 'WebGL2RenderingContext' in window
}

/** WebGL을 만들지 못했거나 컨텍스트를 잃었거나 너무 느렸다. 이 탭에서는 다시 시도하지 않는다 */
export function markStarfieldBroken() {
  broken = true
}

/** 처음 성능 등급. 좁은 화면과 터치 화면은 낮은 등급으로 시작한다 */
export function initialStarTier(): 'high' | 'low' {
  if (typeof window === 'undefined') return 'high'
  const coarse =
    typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches
  return coarse || window.innerWidth < 720 ? 'low' : 'high'
}

/** 마우스처럼 화면을 가리키는 포인터가 있는지. 있으면 먼 별이 포인터 쪽으로 약하게 끌린다 */
export function pointerGravityAvailable(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(hover: hover) and (pointer: fine)').matches
}
