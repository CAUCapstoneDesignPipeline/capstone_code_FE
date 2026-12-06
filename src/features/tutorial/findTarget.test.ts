import { describe, expect, it } from 'vitest'
import { SECOND_EXAMPLE } from '../landing/content'
import { ANSWER_BUTTONS, DRAG_HINT } from '../../lib/recommendations'
import { TUTORIAL_STEPS } from './tutorialSteps'
import { TUTORIAL_CARDS } from './tutorialData'

// findTutorialTarget은 실제 조각을 고치지 않고 aria 속성과 화면 글자로 요소를 찾는다.
// 서버 렌더링으로는 DOM을 조회할 수 없고 추천 패널은 구독이 있어 그릴 수 없어서,
// 찾는 문구가 findTarget.ts와 그 조각의 소스에 같은 글자로 있는지 대조한다. 한쪽이 바뀌면 여기서 실패한다.
const fs = (
  globalThis as unknown as {
    process: {
      getBuiltinModule: (id: 'node:fs') => { readFileSync: (p: URL, e: 'utf8') => string }
    }
  }
).process.getBuiltinModule('node:fs')
const read = (path: string) => fs.readFileSync(new URL(path, import.meta.url), 'utf8')

const finder = read('./findTarget.ts')
const panel = read('../recommend/RecommendPanel.tsx')
const sidebar = read('../sidebar/Sidebar.tsx')

/** 찾는 쪽 조건 하나와 그것을 그리는 소스 */
const SELECTORS: { name: string; finderHas: string; rendered: string; source: string }[] = [
  {
    name: '추천 패널',
    finderHas: 'aside[aria-labelledby="recommend-panel-title"]',
    rendered: 'aria-labelledby="recommend-panel-title"',
    source: panel,
  },
  {
    name: '패널 제목 id',
    finderHas: 'recommend-panel-title',
    rendered: 'id="recommend-panel-title"',
    source: panel,
  },
  {
    name: '카드 결론 구역',
    finderHas: 'section[aria-labelledby="recommend-conclusion"] p',
    rendered: 'aria-labelledby="recommend-conclusion"',
    source: panel,
  },
  {
    name: '결론 제목 id',
    finderHas: 'recommend-conclusion',
    rendered: 'id="recommend-conclusion"',
    source: panel,
  },
  {
    name: '근거 구역',
    finderHas: 'section[aria-label="근거"] button',
    rendered: '<section className={styles.evidenceList} aria-label="근거">',
    source: panel,
  },
  {
    name: '답 버튼 묶음',
    finderHas: '[role="group"][aria-label="이 추천에 대한 답"] button',
    rendered: 'role="group" aria-label="이 추천에 대한 답"',
    source: panel,
  },
  {
    name: '사이드바 그래프 목록',
    finderHas: 'ul[aria-label="그래프"] button',
    rendered: '<ul className={styles.list} aria-label="그래프">',
    source: sidebar,
  },
  {
    name: '사이드바 전체 그래프 글자',
    finderHas: "=== '전체 그래프'",
    rendered: '<span className={styles.label}>전체 그래프</span>',
    source: sidebar,
  },
]

describe('튜토리얼 강조 대상이 실제 조각에 있다', () => {
  it.each(SELECTORS)('$name: 찾는 문구와 그리는 문구가 같다', (s) => {
    expect(finder).toContain(s.finderHas)
    expect(s.source).toContain(s.rendered)
  })

  it('끌 손잡이는 패널이 그리는 DRAG_HINT 글자로 찾고, 패널이 그 상수를 그대로 그린다', () => {
    expect(finder).toContain('DRAG_HINT')
    expect(panel).toMatch(/\{DRAG_HINT\}/)
    expect(DRAG_HINT.length).toBeGreaterThan(0)
  })

  it('"이해가 안 됨" 버튼은 답 버튼 정의의 글자로 찾고, 패널이 그 정의로 버튼을 그린다', () => {
    expect(finder).toContain("ANSWER_BUTTONS.find((b) => b.id === 'confused')")
    expect(panel).toContain('ANSWER_BUTTONS')
  })
})

describe('단계 안내 문구가 화면의 글자와 같다', () => {
  const confusedLabel = ANSWER_BUTTONS.find((b) => b.id === 'confused')!.label
  const step = (target: string) => TUTORIAL_STEPS.find((s) => s.target === target)!

  it('3단계 안내가 따옴표로 부르는 버튼 이름이 실제 버튼 글자다', () => {
    expect(step('confused').instruction).toContain(`"${confusedLabel}"`)
  })

  it('4단계가 부르는 "전체 그래프"가 사이드바 항목의 글자다', () => {
    expect(step('graph').instruction).toContain('전체 그래프')
    expect(sidebar).toContain('<span className={styles.label}>전체 그래프</span>')
  })

  it('1단계의 "운영체제 노트"가 첫 카드 둘째 근거의 노트다', () => {
    const first = TUTORIAL_CARDS.find((c) => c.card === 'buffer-cache')!.recommendation
    expect(step('evidence').instruction).toContain('운영체제 노트')
    expect(first.evidenceB.noteTitle).toBe('페이지 캐시')
  })

  it('3단계 대상은 둘째 카드다: 결론 문장이 SECOND_EXAMPLE이다', () => {
    const second = TUTORIAL_CARDS.find((c) => c.card === 'row-major')!.recommendation
    expect(second.conclusion).toBe(SECOND_EXAMPLE.conclusion)
  })
})
