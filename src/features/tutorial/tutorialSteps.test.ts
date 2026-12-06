import { describe, expect, it } from 'vitest'
import {
  activeTarget,
  afterLine,
  currentInstruction,
  DONE_COPY,
  initialTutorialState,
  INTRO_COPY,
  placeCoach,
  placeCoachCorner,
  progressLabel,
  TUTORIAL_STEPS,
  tutorialReducer,
  type TutorialAction,
  type TutorialState,
} from './tutorialSteps'
import type { TutorialEvent } from './types'

const evidence: TutorialEvent = { kind: 'evidence-opened', card: 'buffer-cache', noteId: 'os' }
const inserted: TutorialEvent = { kind: 'card-inserted', card: 'buffer-cache' }
const confused: TutorialEvent = { kind: 'confused-chat-opened', card: 'row-major' }
const graph: TutorialEvent = { kind: 'graph-opened' }

const ev = (event: TutorialEvent): TutorialAction => ({ type: 'event', event })

function run(...actions: TutorialAction[]): TutorialState {
  return actions.reduce(tutorialReducer, initialTutorialState)
}

const started = (): TutorialState => run({ type: 'start' })

describe('단계 문구 (spec 1-c)', () => {
  it('네 단계의 안내 문구·강조·하고 난 뒤 한 줄이 spec 표와 같다', () => {
    expect(TUTORIAL_STEPS.map((s) => [s.instruction, s.target, s.after])).toEqual([
      [
        '추천 카드에서 운영체제 노트의 근거 문장을 눌러 보세요.',
        'evidence',
        '근거는 내 노트에 있는 문장 그대로입니다. 누르면 그 노트의 그 문장으로 갑니다.',
      ],
      [
        '이 카드를 노트 안으로 끌어다 놓으세요. 키보드로는 카드 손잡이에서 Enter를 누르고, 화살표로 자리를 고른 뒤 다시 Enter를 누릅니다.',
        'card',
        '결론이 노트에 들어갔습니다. 이렇게 넣으면 "이해함"으로 답한 것이 됩니다.',
      ],
      [
        '다음 카드에서 "이해가 안 됨"을 눌러 보세요.',
        'confused',
        '모르는 연결은 이 자리에서 챗봇에게 물어볼 수 있습니다.',
      ],
      [
        '왼쪽에서 전체 그래프를 열어 보세요.',
        'graph',
        '방금 답한 두 추천이 그래프에 남아 있습니다.',
      ],
    ])
  })

  it('단계마다 강조할 곳이 정해져 있고 서로 다르다', () => {
    const targets = TUTORIAL_STEPS.map((s) => s.target)
    for (const t of targets) expect(['evidence', 'card', 'confused', 'graph']).toContain(t)
    expect(new Set(targets).size).toBe(TUTORIAL_STEPS.length)
  })

  it('시작·마지막 화면 문구', () => {
    expect(INTRO_COPY.title).toBe('예시 노트로 먼저 해 보세요')
    expect(INTRO_COPY.body).toBe(
      '추천 카드로 하는 일 네 가지를 예시 노트에서 직접 해 봅니다. 3분이면 끝나고, 여기서 한 일은 저장되지 않습니다.',
    )
    expect(DONE_COPY).toEqual({
      title: '여기까지입니다',
      body: '근거 확인, 노트에 넣기, 챗봇에게 묻기, 그래프에서 다시 보기까지 해 봤습니다. 이제 내 노트에서 같은 일을 할 수 있습니다.',
      start: '내 노트로 시작하기',
    })
  })
})

describe('tutorialReducer: 차례대로', () => {
  it('시작 화면 → 1단계', () => {
    expect(initialTutorialState.phase).toBe('intro')
    const s = started()
    expect(s).toMatchObject({ phase: 'step', step: 0, lastDone: null })
    expect(activeTarget(s)).toBe('evidence')
  })

  it('각 단계의 동작으로 다음 단계로 가고, 방금 끝낸 단계의 한 줄을 남긴다', () => {
    let s = started()
    s = tutorialReducer(s, ev(evidence))
    expect(s).toMatchObject({ phase: 'step', step: 1, lastDone: 0 })
    expect(afterLine(s)).toBe(TUTORIAL_STEPS[0].after)
    expect(currentInstruction(s)).toBe(TUTORIAL_STEPS[1].instruction)
    s = tutorialReducer(s, ev(inserted))
    expect(s).toMatchObject({ phase: 'step', step: 2, lastDone: 1 })
    s = tutorialReducer(s, ev(confused))
    expect(s).toMatchObject({ phase: 'step', step: 3, lastDone: 2 })
    s = tutorialReducer(s, ev(graph))
    expect(s).toMatchObject({ phase: 'review', lastDone: 3 })
    expect(activeTarget(s)).toBeNull()
    expect(currentInstruction(s)).toBeNull()
    expect(afterLine(s)).toBe(TUTORIAL_STEPS[3].after)
  })

  it('4단계 뒤에는 "마치기"를 기다렸다가 마지막 화면, 그다음 finished로 닫힌다', () => {
    let s = run({ type: 'start' }, ev(evidence), ev(inserted), ev(confused), ev(graph))
    s = tutorialReducer(s, { type: 'finish' })
    expect(s.phase).toBe('done')
    expect(afterLine(s)).toBeNull()
    s = tutorialReducer(s, { type: 'close' })
    expect(s).toMatchObject({ phase: 'closed', closeReason: 'finished' })
  })

  it('넣기는 어느 카드든 인정한다 (둘째 카드를 넣으면 그 카드로 할 3단계도 지나간다)', () => {
    const s = run({ type: 'start' }, ev(evidence), ev({ kind: 'card-inserted', card: 'row-major' }))
    // 하고 난 뒤 한 줄은 실제로 한 2단계의 것이다
    expect(s).toMatchObject({ phase: 'step', step: 3, lastDone: 1 })
  })

  it('1단계는 buffer-cache 카드의 근거만 인정한다', () => {
    const s = run(
      { type: 'start' },
      ev({ kind: 'evidence-opened', card: 'row-major', noteId: 'x' }),
    )
    expect(s).toMatchObject({ phase: 'step', step: 0 })
  })
})

describe('tutorialReducer: 지금 단계와 무관한 동작', () => {
  it('시작 화면에서 일어난 동작은 무시한다', () => {
    const s = run(ev(evidence), ev(inserted))
    expect(s).toEqual(initialTutorialState)
    expect(tutorialReducer(s, { type: 'start' })).toMatchObject({ step: 0 })
  })

  it('이미 지난 단계의 동작은 상태를 바꾸지 않는다', () => {
    const s = run({ type: 'start' }, ev(evidence), ev(inserted))
    expect(tutorialReducer(s, ev(evidence))).toBe(s)
  })

  it('2단계 전에 둘째 카드를 넣었으면 2단계에 오자마자 지나간다', () => {
    let s = run({ type: 'start' }, ev({ kind: 'card-inserted', card: 'row-major' }))
    expect(s).toMatchObject({ phase: 'step', step: 0 })
    s = tutorialReducer(s, ev(evidence))
    // 둘째 카드가 빠져 3단계도 할 수 없다
    expect(s).toMatchObject({ phase: 'step', step: 3, lastDone: 1 })
  })

  it('3단계를 먼저 해 두면 2단계 뒤 바로 4단계', () => {
    const s = run({ type: 'start' }, ev(confused), ev(evidence), ev(inserted))
    expect(s).toMatchObject({ phase: 'step', step: 3, lastDone: 2 })
    expect(afterLine(s)).toBe(TUTORIAL_STEPS[2].after)
  })

  it('그래프는 미리 열어도 인정하지 않는다 (답한 카드가 들어간 뒤에 봐야 한다)', () => {
    let s = run({ type: 'start' }, ev(graph), ev(evidence), ev(inserted), ev(confused))
    expect(s).toMatchObject({ phase: 'step', step: 3 })
    s = tutorialReducer(s, ev(graph))
    expect(s.phase).toBe('review')
  })

  it('같은 동작을 두 번 기억해도 상태가 그대로다', () => {
    const s = run({ type: 'start' }, ev(confused))
    expect(tutorialReducer(s, ev(confused))).toBe(s)
  })

  it('review·마지막 화면에서는 동작을 무시한다', () => {
    const review = run({ type: 'start' }, ev(evidence), ev(inserted), ev(confused), ev(graph))
    expect(tutorialReducer(review, ev(graph))).toBe(review)
    const done = tutorialReducer(review, { type: 'finish' })
    expect(tutorialReducer(done, ev(inserted))).toBe(done)
  })

  it('자리에 맞지 않는 버튼 동작은 무시한다', () => {
    const s = started()
    expect(tutorialReducer(s, { type: 'start' })).toBe(s)
    expect(tutorialReducer(s, { type: 'finish' })).toBe(s)
    expect(tutorialReducer(s, { type: 'close' })).toBe(s)
    expect(tutorialReducer(s, { type: 'never' })).toBe(s)
    expect(tutorialReducer(initialTutorialState, { type: 'finish' })).toBe(initialTutorialState)
  })
})

describe('tutorialReducer: 답 버튼을 먼저 누름 (카드가 패널에서 빠짐)', () => {
  const answered = (card: 'buffer-cache' | 'row-major'): TutorialEvent => ({
    kind: 'card-answered',
    card,
  })

  it('1단계에서 첫 카드에 답하면 1단계를 한 것으로 치고 2단계(둘째 카드 넣기)로', () => {
    const s = run({ type: 'start' }, ev(answered('buffer-cache')))
    // 근거를 누르지 않았으므로 1단계의 한 줄은 보이지 않는다
    expect(s).toMatchObject({ phase: 'step', step: 1, lastDone: null })
    // 둘째 카드를 넣으면 3단계도 할 수 없어 4단계로
    const t = tutorialReducer(s, ev({ kind: 'card-inserted', card: 'row-major' }))
    expect(t).toMatchObject({ phase: 'step', step: 3, lastDone: 1 })
  })

  it('2단계에서 첫 카드에 답해도 둘째 카드가 남아 있으면 2단계에 머문다. 둘 다 빠지면 4단계로', () => {
    let s = run({ type: 'start' }, ev(evidence), ev(answered('buffer-cache')))
    expect(s).toMatchObject({ phase: 'step', step: 1 })
    s = tutorialReducer(s, ev(answered('row-major')))
    expect(s).toMatchObject({ phase: 'step', step: 3, lastDone: 0 })
  })

  it('3단계 전에 둘째 카드를 최종 답으로 닫으면 3단계에 오자마자 지나간다', () => {
    let s = run({ type: 'start' }, ev(answered('row-major')))
    expect(s).toMatchObject({ phase: 'step', step: 0 })
    s = tutorialReducer(s, ev(evidence))
    expect(s).toMatchObject({ phase: 'step', step: 1 })
    s = tutorialReducer(s, ev(inserted))
    expect(s).toMatchObject({ phase: 'step', step: 3, lastDone: 1 })
  })

  it('3단계에서 둘째 카드에 "이해함"을 누르면 4단계로', () => {
    const s = run({ type: 'start' }, ev(evidence), ev(inserted), ev(answered('row-major')))
    expect(s).toMatchObject({ phase: 'step', step: 3, lastDone: 1 })
  })

  it('"이해가 안 됨"은 카드가 남으므로 단계를 넘기지 않는다', () => {
    const s = run({ type: 'start' }, ev(confused))
    expect(s).toMatchObject({ phase: 'step', step: 0 })
  })
})

describe('tutorialReducer: 건너뛰기·다시 보지 않기', () => {
  const states: [string, TutorialState][] = [
    ['시작 화면', initialTutorialState],
    ['단계 중', run({ type: 'start' }, ev(evidence))],
    ['그래프 보는 중', run({ type: 'start' }, ev(evidence), ev(inserted), ev(confused), ev(graph))],
    [
      '마지막 화면',
      run({ type: 'start' }, ev(evidence), ev(inserted), ev(confused), ev(graph), {
        type: 'finish',
      }),
    ],
  ]

  it.each(states)('%s에서 건너뛰면 skipped로 닫힌다', (_, s) => {
    expect(tutorialReducer(s, { type: 'skip' })).toMatchObject({
      phase: 'closed',
      closeReason: 'skipped',
    })
  })

  it('다시 보지 않기는 시작 화면에서만 never로 닫힌다', () => {
    expect(tutorialReducer(initialTutorialState, { type: 'never' })).toMatchObject({
      phase: 'closed',
      closeReason: 'never',
    })
  })

  it('닫힌 뒤에는 무엇도 바꾸지 않는다', () => {
    const closed = tutorialReducer(started(), { type: 'skip' })
    for (const a of [
      { type: 'start' },
      ev(evidence),
      { type: 'close' },
      { type: 'never' },
    ] as const)
      expect(tutorialReducer(closed, a)).toBe(closed)
    expect(tutorialReducer(closed, { type: 'skip' })).toBe(closed)
  })
})

describe('progressLabel', () => {
  it('시작 전과 마지막 화면에는 없고, 단계 중에는 n / 4, 4단계를 마치고 그래프를 볼 때는 4 / 4', () => {
    expect(progressLabel(initialTutorialState)).toBeNull()
    expect(progressLabel(started())).toBe('1 / 4')
    expect(progressLabel(run({ type: 'start' }, ev(evidence)))).toBe('2 / 4')
    const review = run({ type: 'start' }, ev(evidence), ev(inserted), ev(confused), ev(graph))
    expect(progressLabel(review)).toBe('4 / 4')
    expect(progressLabel(tutorialReducer(review, { type: 'finish' }))).toBeNull()
  })
})

describe('placeCoach: 안내 상자는 강조한 곳을 가리지 않는다', () => {
  const area = { left: 0, top: 44, width: 1440, height: 856 }
  const size = { width: 420, height: 100 }
  const overlaps = (p: { left: number; top: number }, t: typeof area) =>
    p.left < t.left + t.width &&
    t.left < p.left + size.width &&
    p.top < t.top + t.height &&
    t.top < p.top + size.height

  it('강조가 없으면 아래 가운데', () => {
    expect(placeCoach(null, size, area)).toEqual({ left: 510, top: 784 })
  })

  it('오른쪽 패널의 카드를 강조하면 아래 가운데를 그대로 쓴다', () => {
    const card = { left: 1140, top: 200, width: 280, height: 300 }
    expect(placeCoach(card, size, area)).toEqual({ left: 510, top: 784 })
  })

  it('아래 가운데에 있는 대상이면 위 가운데로 옮긴다', () => {
    const target = { left: 600, top: 800, width: 200, height: 40 }
    const p = placeCoach(target, size, area)
    expect(p).toEqual({ left: 510, top: 60 })
    expect(overlaps(p, target)).toBe(false)
  })

  it('가운데 세로로 긴 대상이면 옆 자리를 고른다', () => {
    const target = { left: 500, top: 44, width: 440, height: 856 }
    const p = placeCoach(target, size, area)
    expect(overlaps(p, target)).toBe(false)
  })
})

describe('placeCoachCorner: 그래프를 보는 동안', () => {
  it('위쪽 띠 바로 아래 오른쪽 구석에 둔다', () => {
    const area = { left: 260, top: 44, width: 1180, height: 856 }
    expect(placeCoachCorner({ width: 320, height: 90 }, area)).toEqual({ left: 1104, top: 60 })
  })

  it('작업 공간보다 넓으면 왼쪽 끝을 넘지 않는다', () => {
    const area = { left: 0, top: 44, width: 300, height: 600 }
    expect(placeCoachCorner({ width: 320, height: 90 }, area).left).toBe(0)
  })
})
