// "세 가지 답" 데모의 상태 (작업계획 3장). 앱의 실제 규칙을 따른다:
// 이해함은 버튼이 아니라 카드를 노트에 넣는 것이고, 알고 있던 내용은 카드를 넘기며, 이해가 안 됨은 같은 자리에서 챗봇을 연다.

export interface DemoState {
  /** 지금 보이는 카드 번호. 카드를 모두 확인했으면 null */
  card: number | null
  /** 노트에 넣은 카드 번호 (넣은 순서) */
  inserted: number[]
  /** 챗봇 말풍선이 열려 있는지 */
  chat: boolean
  /** 화면 읽기 프로그램에 알릴 문장 */
  announce: string
}

export type DemoAction =
  | { type: 'insert' }
  | { type: 'known' }
  | { type: 'confused' }
  | { type: 'closeChat' }
  | { type: 'reset' }

export function initialDemo(): DemoState {
  return { card: 0, inserted: [], chat: false, announce: '' }
}

function next(card: number, count: number): number | null {
  return card + 1 < count ? card + 1 : null
}

export function demoReducer(state: DemoState, action: DemoAction, count: number): DemoState {
  switch (action.type) {
    case 'insert':
      if (state.card === null) return state
      return {
        card: next(state.card, count),
        inserted: [...state.inserted, state.card],
        chat: false,
        announce: '이해함으로 남겼습니다. 결론이 노트에 들어갔습니다.',
      }
    case 'known':
      if (state.card === null) return state
      return {
        ...state,
        card: next(state.card, count),
        chat: false,
        announce: '알고 있던 내용으로 넘겼습니다.',
      }
    case 'confused':
      if (state.card === null) return state
      return { ...state, chat: true, announce: '챗봇을 열었습니다.' }
    case 'closeChat':
      return { ...state, chat: false, announce: '' }
    case 'reset':
      return { ...initialDemo(), announce: '처음 카드로 돌아갔습니다.' }
  }
}
