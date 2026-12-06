import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { LoginTutorial } from './LoginTutorial'
import { TutorialCoach, TutorialProgress } from './TutorialCoach'
import {
  initialTutorialState,
  TUTORIAL_STEPS,
  tutorialReducer,
  type TutorialAction,
  type TutorialState,
} from './tutorialSteps'

// 예시 작업 공간은 따로 시험한다. 여기서는 단계 안내만 본다
vi.mock('./ExampleWorkspace', () => ({
  ExampleWorkspace: ({ activeTarget }: { activeTarget: string | null }) => (
    <div data-example-workspace={activeTarget ?? 'none'} />
  ),
}))
vi.mock('./findTarget', () => ({ findTutorialTarget: () => null }))

const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, '')
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&')

function run(...actions: TutorialAction[]): TutorialState {
  return actions.reduce(tutorialReducer, initialTutorialState)
}

describe('LoginTutorial 시작 화면', () => {
  const login = renderToStaticMarkup(<LoginTutorial opened="login" onClose={() => {}} />)
  const replay = renderToStaticMarkup(<LoginTutorial opened="replay" onClose={() => {}} />)

  it('화면 전체를 덮는 대화 상자다', () => {
    expect(login).toContain('<dialog')
    expect(login).toContain('aria-labelledby="login-tutorial-label"')
  })

  it('위쪽 띠에 "예시 작업 공간"과 건너뛰기가 있다', () => {
    expect(text(login)).toMatch(/^예시 작업 공간건너뛰기/)
  })

  it('제목·본문과 시작하기·건너뛰기가 있다', () => {
    const t = text(login)
    expect(t).toContain('예시 노트로 먼저 해 보세요')
    expect(t).toContain(
      '추천 카드로 하는 일 네 가지를 예시 노트에서 직접 해 봅니다. 3분이면 끝나고, 여기서 한 일은 저장되지 않습니다.',
    )
    expect(t).toContain('시작하기')
  })

  it('자동으로 열렸을 때만 "다시 보지 않기"가 보인다', () => {
    expect(text(login)).toContain('다시 보지 않기')
    expect(text(replay)).not.toContain('다시 보지 않기')
    expect(text(replay)).toContain('시작하기')
  })

  it('시작 전에는 작업 공간을 막고(inert) 강조할 곳이 없다', () => {
    expect(login).toContain('inert=""')
    expect(login).toContain('data-example-workspace="none"')
  })
})

describe('TutorialCoach', () => {
  const render = (state: TutorialState) =>
    renderToStaticMarkup(<TutorialCoach state={state} root={null} onFinish={() => {}} />)

  it('시작 전에는 비어 있는 aria-live만 둔다', () => {
    const html = render(initialTutorialState)
    expect(html).toContain('aria-live="polite"')
    expect(text(html)).toBe('')
  })

  it('단계마다 지금 할 일 한 문장을 보이고 읽어 준다', () => {
    let s = run({ type: 'start' })
    const events = [
      { kind: 'evidence-opened', card: 'buffer-cache', noteId: 'os' },
      { kind: 'card-inserted', card: 'buffer-cache' },
      { kind: 'confused-chat-opened', card: 'row-major' },
    ] as const
    for (let i = 0; i < TUTORIAL_STEPS.length; i++) {
      const html = render(s)
      // 숨김 낭독 글자 + 보이는 안내 상자, 두 번
      expect(text(html).split(TUTORIAL_STEPS[i].instruction)).toHaveLength(3)
      expect(text(html)).toContain(`${i + 1} / 4`)
      if (i < events.length) s = tutorialReducer(s, { type: 'event', event: events[i] })
    }
  })

  it('방금 한 일의 한 줄이 다음 안내 위에 함께 보인다', () => {
    const s = run(
      { type: 'start' },
      {
        type: 'event',
        event: { kind: 'evidence-opened', card: 'buffer-cache', noteId: 'os' },
      },
    )
    const t = text(render(s))
    const after = t.lastIndexOf(TUTORIAL_STEPS[0].after)
    expect(after).toBeGreaterThan(-1)
    expect(after).toBeLessThan(t.lastIndexOf(TUTORIAL_STEPS[1].instruction))
  })

  it('4단계를 마치면 "마치기"로 마지막 화면에 간다', () => {
    const s = run(
      { type: 'start' },
      { type: 'event', event: { kind: 'evidence-opened', card: 'buffer-cache', noteId: 'os' } },
      { type: 'event', event: { kind: 'card-inserted', card: 'buffer-cache' } },
      { type: 'event', event: { kind: 'confused-chat-opened', card: 'row-major' } },
      { type: 'event', event: { kind: 'graph-opened' } },
    )
    const t = text(render(s))
    expect(t).toContain(TUTORIAL_STEPS[3].after)
    expect(t).toContain('마치기')
  })

  it('진행 표시는 시작 전에는 그리지 않는다', () => {
    expect(renderToStaticMarkup(<TutorialProgress state={initialTutorialState} />)).toBe('')
    expect(text(renderToStaticMarkup(<TutorialProgress state={run({ type: 'start' })} />))).toBe(
      '1 / 4',
    )
  })
})
