// 로그인 튜토리얼(FE #168)의 예시 작업 공간이 쓰는 고정 id.
// 실제 화면의 조각(주제 색 기억 등)이 예시 데이터를 실제 사용자 값과 가를 때 쓴다

/** 튜토리얼 고정 id의 앞부분. 실제 계정의 id(서버가 만든 UUID)와 겹치지 않는다 */
export const TUTORIAL_ID_PREFIX = 'b0a4d000-7e57-4c0d-8e00-'

/** 경로나 id에 튜토리얼 id가 들어 있는지 */
export function hasTutorialId(text: string): boolean {
  return text.includes(TUTORIAL_ID_PREFIX)
}
