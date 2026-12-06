// 로그인 튜토리얼의 예시 작업 공간과 단계 안내가 주고받는 것.
// 예시 작업 공간은 사용자가 한 동작을 TutorialEvent로 알리고,
// 단계 안내는 지금 강조할 곳을 TutorialTarget으로 묻는다.

export type TutorialCardId = 'buffer-cache' | 'row-major'

export type TutorialEvent =
  /** 카드의 근거 문장을 눌러 그 노트가 열렸다. */
  | { kind: 'evidence-opened'; card: TutorialCardId; noteId: string }
  /** 카드의 결론이 노트에 들어갔다(끌어다 놓기 또는 키보드). */
  | { kind: 'card-inserted'; card: TutorialCardId }
  /** 넣기가 아닌 최종 답("이해함"·"알고 있던 내용" 버튼)으로 카드가 패널에서 빠졌다. */
  | { kind: 'card-answered'; card: TutorialCardId }
  /** "이해가 안 됨"을 눌러 챗봇이 열렸다. */
  | { kind: 'confused-chat-opened'; card: TutorialCardId }
  /** 전체 그래프가 열렸다. */
  | { kind: 'graph-opened' }

export type TutorialTarget =
  /** 첫 카드에서 운영체제 노트 쪽 근거 문장 */
  | 'evidence'
  /** 첫 카드(끌 손잡이 포함) */
  | 'card'
  /** 둘째 카드의 "이해가 안 됨" 버튼 */
  | 'confused'
  /** 사이드바의 전체 그래프 버튼 */
  | 'graph'

export interface ExampleWorkspaceProps {
  onEvent: (event: TutorialEvent) => void
  /** 지금 단계에서 해야 할 동작. 다른 동작도 막지는 않는다. null이면 안내가 끝났다. */
  activeTarget: TutorialTarget | null
}

/** 예시 작업 공간 안에서 강조할 요소를 찾는다. 화면에 없으면 null. */
export type FindTutorialTarget = (root: HTMLElement, target: TutorialTarget) => HTMLElement | null

/** 튜토리얼이 닫힌 이유. never는 "다시 보지 않기". */
export type TutorialCloseReason = 'finished' | 'skipped' | 'never'

export interface LoginTutorialProps {
  /** 자동으로 열렸는지, 계정 메뉴의 다시 보기로 열렸는지. 다시 보기에서는 "다시 보지 않기"를 보이지 않는다. */
  opened: 'login' | 'replay'
  onClose: (reason: TutorialCloseReason) => void
}
