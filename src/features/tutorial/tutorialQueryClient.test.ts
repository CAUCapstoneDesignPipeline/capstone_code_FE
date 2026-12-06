import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isApiError } from '../../api'
import { keys, type RecommendationDeck } from '../../data/queries'
import { createTutorialState, TUTORIAL_NOTE_IDS, TUTORIAL_START_NOTE_ID } from './tutorialData'
import { createTutorialQueryClient } from './tutorialQueryClient'

let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  fetchMock = vi.fn(() => Promise.reject(new Error('네트워크로 나가면 안 된다')))
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => vi.unstubAllGlobals())

describe('튜토리얼 QueryClient', () => {
  it('조회가 queryKey별 고정 데이터에서 네트워크 없이 풀린다 (원래 queryFn은 쓰지 않는다)', async () => {
    const qc = createTutorialQueryClient(createTutorialState())
    const original = vi.fn()
    const fetch = (queryKey: readonly unknown[]) =>
      qc.fetchQuery({ queryKey, queryFn: original, staleTime: 0 })
    expect(await fetch(keys.capabilities)).toMatchObject({ discoveriesEnabled: true })
    expect(await fetch(keys.features)).toMatchObject({ graphV2Enabled: false })
    expect(await fetch(keys.topics)).toMatchObject({ unassignedNoteCount: 0 })
    expect(await fetch(keys.note(TUTORIAL_START_NOTE_ID))).toMatchObject({ title: '버퍼 풀' })
    expect(await fetch(keys.search('행 우선'))).toHaveLength(1)
    expect(await fetch(keys.openRecommendations)).toMatchObject({
      recommendations: [
        { evidenceA: { noteTitle: '버퍼 풀' } },
        { evidenceA: { noteTitle: '2차원 배열' } },
      ],
    })
    expect(await fetch(keys.bridges)).toMatchObject({ bridges: [] })
    expect(await fetch(keys.recommendationJob(TUTORIAL_NOTE_IDS.array2d))).toBeNull()
    await expect(fetch(keys.galaxy)).rejects.toSatisfy((e) => isApiError(e, 'NOT_FOUND'))
    expect(original).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('첫 화면의 조회가 채워져 있고 다시 받지 않는다', () => {
    const qc = createTutorialQueryClient(createTutorialState())
    const capabilities = qc.getQueryCache().find({ queryKey: keys.capabilities })!
    expect(capabilities.state.data).toMatchObject({ analysisEnabled: false })
    const options = qc.defaultQueryOptions({ queryKey: keys.capabilities, staleTime: 30_000 })
    expect(options.staleTime).toBe(Infinity)
    expect(options.refetchOnWindowFocus).toBe(false)
    expect(options.refetchInterval).toBe(false)
    // 시작 노트의 카드 묶음은 패널이 합친 것과 같다: 첫 카드가 보인다
    const deck = qc.getQueryData<RecommendationDeck>(
      keys.recommendationDeck(TUTORIAL_START_NOTE_ID),
    )!
    expect(deck.cards.map((c) => c.evidenceB.noteTitle)).toEqual(['페이지 캐시'])
    expect(deck.mergedAt).toBe(qc.getQueryState(keys.openRecommendations)!.dataUpdatedAt)
  })

  it('훅을 거치는 쓰기는 서버로 보내지 않는다', async () => {
    const qc = createTutorialQueryClient(createTutorialState())
    const mutationFn = vi.fn()
    const onSuccess = vi.fn()
    const mutation = qc.getMutationCache().build(qc, { mutationFn, onSuccess })
    void mutation.execute({ name: '새 주제' })
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(mutationFn).not.toHaveBeenCalled()
    expect(onSuccess).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
