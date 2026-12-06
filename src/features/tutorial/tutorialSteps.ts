// 로그인 튜토리얼의 네 단계와 진행 상태. 화면 없이 문구·순서·넘어가는 조건만 둔다.
import type { TutorialCardId, TutorialCloseReason, TutorialEvent, TutorialTarget } from './types'

export interface TutorialStep {
  /** 지금 할 일 한 문장 */
  instruction: string
  /** 강조할 곳 */
  target: TutorialTarget
  /** 이 동작이 일어나면 단계가 끝난다 */
  completes: (event: TutorialEvent) => boolean
  /** 하고 난 뒤 다음 안내 위에 함께 보이는 한 줄 */
  after: string
  /**
   * 단계에 오기 전에 한 동작도 인정하는가. 그래프는 앞 단계에서 답한 카드가 들어간 뒤에 봐야 하므로 인정하지 않는다
   */
  acceptsEarly: boolean
  /**
   * 이 카드들이 최종 답(넣기·"이해함"·"알고 있던 내용")으로 패널에서 빠져 이 단계를 할 수 없다. 그러면 한 것으로 치고 넘어간다
   */
  blockedBy: (answered: readonly TutorialCardId[]) => boolean
}

export const TUTORIAL_STEPS: readonly TutorialStep[] = [
  {
    instruction: '추천 카드에서 운영체제 노트의 근거 문장을 눌러 보세요.',
    target: 'evidence',
    completes: (e) => e.kind === 'evidence-opened' && e.card === 'buffer-cache',
    after: '근거는 내 노트에 있는 문장 그대로입니다. 누르면 그 노트의 그 문장으로 갑니다.',
    acceptsEarly: true,
    blockedBy: (answered) => answered.includes('buffer-cache'),
  },
  {
    instruction:
      '이 카드를 노트 안으로 끌어다 놓으세요. 키보드로는 카드 손잡이에서 Enter를 누르고, 화살표로 자리를 고른 뒤 다시 Enter를 누릅니다.',
    target: 'card',
    completes: (e) => e.kind === 'card-inserted',
    after: '결론이 노트에 들어갔습니다. 이렇게 넣으면 "이해함"으로 답한 것이 됩니다.',
    acceptsEarly: true,
    // 어느 카드든 넣으면 되므로 두 카드가 모두 빠졌을 때만
    blockedBy: (answered) => answered.includes('buffer-cache') && answered.includes('row-major'),
  },
  {
    instruction: '다음 카드에서 "이해가 안 됨"을 눌러 보세요.',
    target: 'confused',
    completes: (e) => e.kind === 'confused-chat-opened',
    after: '모르는 연결은 이 자리에서 챗봇에게 물어볼 수 있습니다.',
    acceptsEarly: true,
    blockedBy: (answered) => answered.includes('row-major'),
  },
  {
    instruction: '왼쪽에서 전체 그래프를 열어 보세요.',
    target: 'graph',
    completes: (e) => e.kind === 'graph-opened',
    after: '방금 답한 두 추천이 그래프에 남아 있습니다.',
    acceptsEarly: false,
    blockedBy: () => false,
  },
]

export const TUTORIAL_STEP_COUNT = TUTORIAL_STEPS.length

export const INTRO_COPY = {
  title: '예시 노트로 먼저 해 보세요',
  body: '추천 카드로 하는 일 네 가지를 예시 노트에서 직접 해 봅니다. 3분이면 끝나고, 여기서 한 일은 저장되지 않습니다.',
  start: '시작하기',
  skip: '건너뛰기',
  never: '다시 보지 않기',
} as const

export const DONE_COPY = {
  title: '여기까지입니다',
  body: '근거 확인, 노트에 넣기, 챗봇에게 묻기, 그래프에서 다시 보기까지 해 봤습니다. 이제 내 노트에서 같은 일을 할 수 있습니다.',
  start: '내 노트로 시작하기',
} as const

export const BAND_COPY = { label: '예시 작업 공간', skip: '건너뛰기' } as const

/** 4단계를 마친 뒤 그래프를 보다가 마지막 화면으로 가는 버튼 */
export const FINISH_LABEL = '마치기'

/**
 * intro: 시작 화면 · step: 1~4단계 진행 중 · review: 4단계를 마치고 그래프를 보는 중("마치기" 대기)
 * · done: 마지막 화면 · closed: 닫힘(reason)
 */
export type TutorialPhase = 'intro' | 'step' | 'review' | 'done' | 'closed'

export interface TutorialState {
  phase: TutorialPhase
  /** 지금 단계(0부터). phase가 step일 때만 뜻이 있다 */
  step: number
  /** 단계에 오기 전에 이미 한 동작 (단계 번호별) */
  doneEarly: readonly boolean[]
  /** 방금 끝낸 단계. 그 단계의 "하고 난 뒤 한 줄"을 보인다 */
  lastDone: number | null
  /** 최종 답으로 패널에서 빠진 카드 */
  answered: readonly TutorialCardId[]
  closeReason: TutorialCloseReason | null
}

export type TutorialAction =
  | { type: 'start' }
  | { type: 'event'; event: TutorialEvent }
  /** review에서 "마치기" */
  | { type: 'finish' }
  /** 마지막 화면의 "내 노트로 시작하기" */
  | { type: 'close' }
  /** 어느 화면에서든 건너뛰기 */
  | { type: 'skip' }
  /** 시작 화면의 "다시 보지 않기" */
  | { type: 'never' }

export const initialTutorialState: TutorialState = {
  phase: 'intro',
  step: 0,
  doneEarly: TUTORIAL_STEPS.map(() => false),
  lastDone: null,
  answered: [],
  closeReason: null,
}

const doneBefore = (state: TutorialState, i: number) =>
  state.doneEarly[i] && TUTORIAL_STEPS[i].acceptsEarly

/**
 * step부터 시작해 이미 해 두었거나 할 수 없는(필요한 카드가 답으로 빠진) 단계는 바로 지나간다. 모두 지나가면 review.
 * "하고 난 뒤 한 줄"은 실제로 한 단계의 것만 남긴다
 */
function arrive(state: TutorialState, step: number, lastDone: number | null): TutorialState {
  let i = step
  let last = lastDone
  while (
    i < TUTORIAL_STEP_COUNT &&
    (doneBefore(state, i) || TUTORIAL_STEPS[i].blockedBy(state.answered))
  ) {
    if (doneBefore(state, i)) last = i
    i += 1
  }
  if (i >= TUTORIAL_STEP_COUNT) return { ...state, phase: 'review', step: i - 1, lastDone: last }
  return { ...state, phase: 'step', step: i, lastDone: last }
}

/** 최종 답으로 빠진 카드를 적는다 (넣기도 '이해함'이다) */
function noteAnswered(state: TutorialState, event: TutorialEvent): TutorialState {
  if (event.kind !== 'card-inserted' && event.kind !== 'card-answered') return state
  if (state.answered.includes(event.card)) return state
  return { ...state, answered: [...state.answered, event.card] }
}

/** 지금 단계의 동작이 아니면 뒤 단계의 동작인지 기억해 둔다 */
function rememberEarly(state: TutorialState, event: TutorialEvent): TutorialState {
  const later = TUTORIAL_STEPS.findIndex(
    (s, i) => i > state.step && s.acceptsEarly && s.completes(event),
  )
  if (later < 0 || state.doneEarly[later]) return state
  return { ...state, doneEarly: state.doneEarly.map((d, i) => d || i === later) }
}

function onEvent(prev: TutorialState, event: TutorialEvent): TutorialState {
  if (prev.phase !== 'step') return prev
  const answered = noteAnswered(prev, event)
  if (TUTORIAL_STEPS[answered.step].completes(event))
    return arrive(answered, answered.step + 1, answered.step)
  const state = rememberEarly(answered, event)
  // 이 단계에 필요한 카드가 답으로 빠졌다: 한 것으로 치고 넘어간다 (1단계에서 첫 카드를 넣었으면 2단계도 한 것이다)
  if (TUTORIAL_STEPS[state.step].blockedBy(state.answered))
    return arrive(state, state.step + 1, state.lastDone)
  return state
}

export function tutorialReducer(state: TutorialState, action: TutorialAction): TutorialState {
  if (state.phase === 'closed') return state
  switch (action.type) {
    case 'start':
      return state.phase === 'intro' ? arrive(state, 0, null) : state
    case 'event':
      return onEvent(state, action.event)
    case 'finish':
      return state.phase === 'review' ? { ...state, phase: 'done' } : state
    case 'close':
      return state.phase === 'done' ? { ...state, phase: 'closed', closeReason: 'finished' } : state
    case 'skip':
      return { ...state, phase: 'closed', closeReason: 'skipped' }
    case 'never':
      return state.phase === 'intro' ? { ...state, phase: 'closed', closeReason: 'never' } : state
  }
}

/** 지금 강조할 곳. 단계 진행 중이 아니면 null */
export function activeTarget(state: TutorialState): TutorialTarget | null {
  return state.phase === 'step' ? TUTORIAL_STEPS[state.step].target : null
}

/** 지금 할 일 한 문장. 단계 진행 중이 아니면 null */
export function currentInstruction(state: TutorialState): string | null {
  return state.phase === 'step' ? TUTORIAL_STEPS[state.step].instruction : null
}

/** 방금 한 일의 한 줄 (단계 진행 중이거나 그래프를 보는 중에만) */
export function afterLine(state: TutorialState): string | null {
  if (state.phase !== 'step' && state.phase !== 'review') return null
  return state.lastDone === null ? null : TUTORIAL_STEPS[state.lastDone].after
}

/** 화면 위 사각형 (getBoundingClientRect와 같은 기준) */
export interface Box {
  left: number
  top: number
  width: number
  height: number
}

function overlap(a: Box, b: Box): number {
  const w = Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left)
  const h = Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top)
  return w > 0 && h > 0 ? w * h : 0
}

/**
 * 안내 상자의 자리. area(예시 작업 공간) 안에서 아래 가운데를 먼저 보고,
 * 강조한 곳(target, 둘레 여유 포함)과 겹치면 위 가운데, 아래·위의 왼쪽·오른쪽 순서로 겹치지 않는 자리를 고른다.
 * 모두 겹치면 가장 덜 겹치는 자리.
 */
export function placeCoach(
  target: Box | null,
  size: { width: number; height: number },
  area: Box,
  margin = 16,
): { left: number; top: number } {
  const left = {
    start: area.left + margin,
    center: area.left + (area.width - size.width) / 2,
    end: area.left + area.width - size.width - margin,
  }
  const top = { start: area.top + margin, end: area.top + area.height - size.height - margin }
  const candidates = [
    { left: left.center, top: top.end },
    { left: left.center, top: top.start },
    { left: left.start, top: top.end },
    { left: left.end, top: top.end },
    { left: left.start, top: top.start },
    { left: left.end, top: top.start },
  ].map((p) => ({ left: Math.max(area.left, p.left), top: Math.max(area.top, p.top) }))
  if (target === null) return candidates[0]
  const keepOut = {
    left: target.left - margin,
    top: target.top - margin,
    width: target.width + margin * 2,
    height: target.height + margin * 2,
  }
  let best = candidates[0]
  let bestOverlap = Infinity
  for (const p of candidates) {
    const o = overlap({ ...p, ...size }, keepOut)
    if (o === 0) return p
    if (o < bestOverlap) {
      best = p
      bestOverlap = o
    }
  }
  return best
}

/**
 * 그래프를 보는 동안(review)의 안내 상자 자리: area(그래프가 그려지는 곳)의 오른쪽 위 구석.
 * 그래프는 노드·연결을 가운데에 모으고, 도구 막대는 왼쪽 위, 확대 막대는 왼쪽 아래, 범례는 오른쪽 아래에 둔다
 */
export function placeCoachCorner(
  size: { width: number; height: number },
  area: Box,
  margin = 16,
): { left: number; top: number } {
  return {
    left: Math.max(area.left, area.left + area.width - size.width - margin),
    top: area.top + margin,
  }
}

/** 진행 표시 "2 / 4". 시작 화면(아직 시작 전)과 마지막 화면(다 끝남)에서는 null */
export function progressLabel(state: TutorialState): string | null {
  if (state.phase === 'intro' || state.phase === 'done' || state.phase === 'closed') return null
  const n = state.phase === 'step' ? state.step + 1 : TUTORIAL_STEP_COUNT
  return `${n} / ${TUTORIAL_STEP_COUNT}`
}
