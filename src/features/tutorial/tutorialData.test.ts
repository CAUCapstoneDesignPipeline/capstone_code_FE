import { describe, expect, it } from 'vitest'
import { EXAMPLE, SECOND_EXAMPLE } from '../landing/content'
import {
  bridgeGraph,
  createTutorialState,
  hasTutorialId,
  openRecommendations,
  TUTORIAL_CARDS,
  TUTORIAL_NOTE_IDS,
  TUTORIAL_RECOMMENDATION_IDS,
  TUTORIAL_START_NOTE_ID,
  tutorialNoteForTarget,
  tutorialViewForTarget,
} from './tutorialData'

describe('튜토리얼 고정 데이터', () => {
  it('근거 quote가 노트 본문의 그 오프셋에 그대로 있고 noteVersion이 노트 version과 같다', () => {
    const state = createTutorialState()
    for (const { recommendation: r } of TUTORIAL_CARDS) {
      for (const e of [r.evidenceA, r.evidenceB]) {
        const note = state.notes.get(e.noteId)!
        expect(note.body.slice(e.startOffset, e.endOffset)).toBe(e.quote)
        expect(e.noteVersion).toBe(note.version)
        expect(e.noteTitle).toBe(note.title)
      }
    }
  })

  it('랜딩에 공개된 문장만 쓴다', () => {
    const [first, second] = TUTORIAL_CARDS
    expect(first!.recommendation.conclusion).toBe(EXAMPLE.conclusion)
    expect(first!.recommendation.evidenceA.noteTitle).toBe('버퍼 풀')
    expect(first!.recommendation.evidenceB.noteTitle).toBe('페이지 캐시')
    expect(second!.recommendation.conclusion).toBe(SECOND_EXAMPLE.conclusion)
    const state = createTutorialState()
    expect(state.notes.get(TUTORIAL_NOTE_IDS.array2d)!.body).toBe(SECOND_EXAMPLE.a.quote)
    expect(state.notes.get(TUTORIAL_NOTE_IDS.locality)!.body).toBe(SECOND_EXAMPLE.b.quote)
    expect(state.topics.map((t) => t.name)).toEqual([
      '데이터베이스',
      '운영체제',
      '자료구조',
      '컴퓨터구조',
    ])
    // 색 칸이 채워져 있어 서버로 올려 보내지 않는다
    expect(state.topics.every((t) => t.colorSlot !== null)).toBe(true)
  })

  it('모든 id가 튜토리얼 id다', () => {
    const state = createTutorialState()
    const ids = [
      ...state.topics.map((t) => t.id),
      ...state.notes.keys(),
      ...Object.values(TUTORIAL_RECOMMENDATION_IDS),
    ]
    expect(ids.every((id) => hasTutorialId(`/x/${id}`))).toBe(true)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('그래프에는 답한 카드만 들어간다', () => {
    const state = createTutorialState()
    expect(bridgeGraph(state).bridges).toEqual([])
    expect(bridgeGraph(state).pending).toEqual([])
    state.answers.set(TUTORIAL_RECOMMENDATION_IDS['buffer-cache'], {
      action: 'understood',
      at: '2026-12-07T00:00:01Z',
    })
    state.answers.set(TUTORIAL_RECOMMENDATION_IDS['row-major'], {
      action: 'confused',
      at: '2026-12-07T00:00:02Z',
    })
    const graph = bridgeGraph(state)
    expect(graph.bridges.map((b) => b.status)).toEqual(['confused', 'understood'])
    expect(graph.summary).toMatchObject({ understood: 1, confused: 1, pending: 0 })
    expect(graph.topics).toHaveLength(4)
    // 이해가 안 됨만 남긴 카드는 답할 수 있는 목록에 남는다
    expect(openRecommendations(state).recommendations.map((r) => r.status)).toEqual(['confused'])
  })

  it('단계에 맞춰 열 노트', () => {
    const state = createTutorialState()
    expect(tutorialNoteForTarget(state, 'evidence')).toBeNull()
    expect(tutorialNoteForTarget(state, 'card')).toBe(TUTORIAL_START_NOTE_ID)
    expect(tutorialNoteForTarget(state, 'confused')).toBe(TUTORIAL_NOTE_IDS.array2d)
    // 근거를 눌러 연 「페이지 캐시」에서는 그 노트를 그대로 두고 패널만 그 노트를 본다
    expect(tutorialNoteForTarget(state, 'card', TUTORIAL_NOTE_IDS.pageCache)).toBe(
      TUTORIAL_NOTE_IDS.pageCache,
    )
    expect(tutorialNoteForTarget(state, 'confused', TUTORIAL_NOTE_IDS.locality)).toBe(
      TUTORIAL_NOTE_IDS.locality,
    )
    state.answers.set(TUTORIAL_RECOMMENDATION_IDS['buffer-cache'], { action: 'known', at: 'x' })
    expect(tutorialNoteForTarget(state, 'card')).toBe(TUTORIAL_NOTE_IDS.array2d)
  })

  it('3단계(이해가 안 됨)는 패널만 둘째 카드의 노트를 보고, 편집기는 결론을 넣은 노트에 그대로 둔다', () => {
    const state = createTutorialState()
    // 2단계: 「버퍼 풀」을 연 채 첫 카드를 넣었다
    expect(tutorialViewForTarget(state, 'card', TUTORIAL_START_NOTE_ID)).toEqual({
      panelNoteId: TUTORIAL_START_NOTE_ID,
      editorNoteId: null,
    })
    state.answers.set(TUTORIAL_RECOMMENDATION_IDS['buffer-cache'], {
      action: 'understood',
      at: 'x',
    })
    expect(tutorialViewForTarget(state, 'confused', TUTORIAL_START_NOTE_ID)).toEqual({
      panelNoteId: TUTORIAL_NOTE_IDS.array2d,
      editorNoteId: null,
    })
    // 넣기는 편집기의 노트에 넣으므로, 남은 카드가 다른 노트의 것이면 편집기도 옮긴다
    expect(tutorialViewForTarget(state, 'card', TUTORIAL_START_NOTE_ID)).toEqual({
      panelNoteId: TUTORIAL_NOTE_IDS.array2d,
      editorNoteId: TUTORIAL_NOTE_IDS.array2d,
    })
    expect(tutorialViewForTarget(state, 'evidence', TUTORIAL_START_NOTE_ID)).toBeNull()
  })
})
