// 예시 작업 공간 안에서 단계마다 강조할 실제 요소를 찾는다.
// 실제 조각은 고치지 않으므로 역할·aria-label·화면 글자·구조로 찾는다. 화면에 없으면 null.
import { EXAMPLE, SECOND_EXAMPLE } from '../landing/content'
import { ANSWER_BUTTONS, DRAG_HINT } from '../../lib/recommendations'
import type { FindTutorialTarget } from './types'

const CONFUSED_LABEL = ANSWER_BUTTONS.find((b) => b.id === 'confused')!.label

/** 추천 패널 (RecommendPanel의 aside) */
function panelOf(root: HTMLElement): HTMLElement | null {
  return root.querySelector<HTMLElement>('aside[aria-labelledby="recommend-panel-title"]')
}

const text = (el: Element) => el.textContent ?? ''

/** 패널이 지금 보이는 카드의 결론에 이 문장이 있는지 */
function showsConclusion(panel: HTMLElement, conclusion: string): boolean {
  return [...panel.querySelectorAll('section[aria-labelledby="recommend-conclusion"] p')].some(
    (p) => text(p).includes(conclusion),
  )
}

export const findTutorialTarget: FindTutorialTarget = (root, target) => {
  if (target === 'graph') {
    // 사이드바의 "전체 그래프" (그래프 목록의 첫 항목)
    const buttons = root.querySelectorAll<HTMLElement>('ul[aria-label="그래프"] button')
    return [...buttons].find((b) => text(b).trim() === '전체 그래프') ?? null
  }
  const panel = panelOf(root)
  if (!panel) return null
  if (target === 'evidence') {
    // 첫 카드의 근거 중 운영체제 노트(「페이지 캐시」)의 문장
    const buttons = panel.querySelectorAll<HTMLElement>('section[aria-label="근거"] button')
    return [...buttons].find((b) => text(b).includes(EXAMPLE.b.quote)) ?? null
  }
  if (target === 'card') {
    // 카드 본문: 끌 손잡이(키보드 초점이 가는 곳)를 담은 끌 수 있는 상자
    const handle = [...panel.querySelectorAll<HTMLElement>('button')].find((b) =>
      text(b).includes(DRAG_HINT),
    )
    return handle?.parentElement ?? null
  }
  // confused: 둘째 카드가 보일 때 그 카드의 "이해가 안 됨"
  if (!showsConclusion(panel, SECOND_EXAMPLE.conclusion)) return null
  const answers = panel.querySelectorAll<HTMLElement>(
    '[role="group"][aria-label="이 추천에 대한 답"] button',
  )
  return [...answers].find((b) => text(b).trim() === CONFUSED_LABEL) ?? null
}

/**
 * 예시 작업 공간에서 누를 수 없게 하는 단추: 서버에 쓰는 동작을 여는 것들.
 * 계정 메뉴(탈퇴·로그아웃·내보내기·연결 관리·튜토리얼 다시 보기), 사이드바의 가져오기·폴더 연결·새 주제·새 노트,
 * 편집기의 노트 메뉴(삭제)와 주제 바꾸기, 팀 디버깅용 "분석 요청 (debug)" (배포 빌드에도 있다. 작업 공간 CSS가 숨긴다)
 */
/** 팀 디버깅용 단추 (AnalysisDebugButton의 title이 "디버그:"로 시작한다) */
function isDebugControl(button: Element): boolean {
  return (button.getAttribute('title') ?? '').startsWith('디버그:')
}

export function isTutorialBlockedControl(el: Element): boolean {
  const button = el.closest('button')
  if (!button) return false
  const label = button.getAttribute('aria-label') ?? ''
  const name = text(button).trim()
  return (
    label.startsWith('계정') ||
    label === '새 주제' ||
    label === '새 노트' ||
    label === '노트 메뉴' ||
    name === '가져오기' ||
    name === '폴더 연결' ||
    isDebugControl(button) ||
    button.closest('nav[aria-label="노트 위치"]') !== null
  )
}
