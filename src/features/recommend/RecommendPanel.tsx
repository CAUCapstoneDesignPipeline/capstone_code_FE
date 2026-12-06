import {
  useEffect,
  useId,
  useMemo,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type DragEvent,
  type KeyboardEvent,
  type Ref,
} from 'react'
import { flushSync } from 'react-dom'
import {
  isConnectionsHomeEnabled,
  isRecommendationAnswered,
  isRecommendationStale,
  type Recommendation,
  type RecommendationEvidence,
  type RecommendationKind,
} from '../../api'
import {
  byCheckRank,
  cardsForNote,
  panelCardLimit,
  receivedNoteCardLimit,
} from '../../lib/openRecommendations'
import { Banner } from '../../components/Banner'
import { Button, PanelToggleButton } from '../../components/Button'
import { EvidenceQuote } from '../../components/EvidenceQuote'
import { Icon } from '../../components/Icon'
import { useToast } from '../../components/toastContext'
import {
  useCapabilities,
  useFeatures,
  useNote,
  useOpenRecommendations,
  useRecommendationAnswers,
  useRecommendationDeck,
  useRecommendations,
} from '../../data/queries'
import {
  ALREADY_ANSWERED_TOAST,
  analogyOf,
  ANSWER_BUTTONS,
  ANSWER_FAILED_TOAST,
  ANSWER_TOAST,
  closeCard,
  conclusionsFirst,
  CONFUSED_FAILED_TOAST,
  focusCard,
  DRAG_HINT,
  DRAG_KEYBOARD_HELP,
  INSERT_ANSWER_RETRY_MS,
  INSERT_BLOCKED_TOAST,
  INSERT_SAVE_FAILED_TOAST,
  INSERTED_STALE_TOAST,
  INSERTED_TOAST,
  insertOnlyIntoMessage,
  INITIAL_ANALOGY_WAIT,
  isAnalogyPending,
  READ_ONLY_INSERT_MESSAGE,
  insertPlaceMessage,
  OPEN_INSERTED_NOTE_TOAST,
  UNRECORDED_NOTICE,
  UNSAVED_NOTICE,
  mergeRecommendations,
  mergeToast,
  nextAnalogyWait,
  STALE_ANSWER_TOAST,
  groupByNotePair,
  recommendationKind,
  splitRecommendations,
  viewAfterAnswer,
  viewingIndex,
  type RecommendationAnswer,
} from '../../lib/recommendations'
import { insertedKnowledgeMarkdown } from '../../lib/insertedKnowledge'
import { RECOMMENDATION_DRAG_TYPE } from '../editor/recommendDrop'
import { StatusPill } from '../editor/StatusPill'
import { COPY_CONCLUSION_TEXT, useCopyConclusion } from '../connections/copyConclusion'
import { AnalogyCard, ANALOGY_KIND_LABEL } from './AnalogyCard'
import { ChatView } from './ChatView'
import styles from './RecommendPanel.module.css'
import { useInsertBridge, useInsertTarget } from './insertBridge'
import {
  canInsertInto,
  InsertFlow,
  type AnswerResult,
  type InsertResult,
  type PendingInsert,
} from './insertFlow'
import { livePicking, type Picking } from './keyboardPick'
import { useNoteTopicName } from './noteTopic'
import { useChatSession } from './useChatSession'

interface Props {
  /** 열린 노트. 그 노트의 가장 최근 추천 작업을 보인다. 없으면 null */
  noteId: string | null
  /** 패널이 접혔거나 숨었는지. 숨은 동안 새 추천은 알림 대신 펴기 버튼의 배지(W3-14b)로 알린다 */
  hidden: boolean
  /** 근거 A·B를 누르면 그 노트를 열고 문장을 강조한다 (W3-12) */
  onOpenEvidence: (evidence: RecommendationEvidence) => void
  /** 패널을 접는다 */
  onCollapse: () => void
  /** 접기 버튼. 패널을 다시 펼치면 여기로 초점을 돌려준다. */
  collapseRef?: Ref<HTMLButtonElement>
  /** "발견"에서 고른 추천. 그 노트의 패널이면 이 카드를 맨 앞에 두고 보인다. seq는 같은 추천을 다시 골랐을 때 구분한다 */
  focus?: PanelFocus | null
}

export interface PanelFocus {
  noteId: string
  card: Recommendation
  seq: number
}

/**
 * 3단 레이아웃의 오른쪽 칸. 열린 노트가 근거인 답할 수 있는 추천(사용자가 모르는 지식)을 보인다.
 * 카드의 출처는 노트의 최신 작업이 아니라 답할 수 있는 추천 목록이다 (docs api/rules.md "추천 노출과 답", #106).
 * 재분석에서 다시 나오지 않아도 근거 문장이 본문에 있으면 남고, 근거 노트 두 쪽 어디를 열어도 보인다.
 * 분석 중(W3-07) · 없음(W3-08) · 여러 개면 한 장씩 넘김(W3-09). 근거를 누르면 그 노트를 열고 문장을 강조한다(W3-12).
 * 카드는 노트별로 쌓인다 (11/04 회의). 다시 분석하는 동안에도 쌓인 카드를 그대로 두고 헤더 아래에 "분석 중"을 띄우며(W3-16),
 * 끝나면 새 추천을 합친다. 순서는 기본은 BE 순서, 단 지금 보고 있는 카드와 그 앞은 고정, 최대 5장 (mergeRecommendations).
 * '이해함'·'알고 있던 내용'으로 답하면 카드를 빼고 다음 카드로, 마지막이면 "추천을 모두 확인했습니다"(W3-10·11).
 * '이해함'은 카드를 노트의 블록 사이에 놓아 남긴다(W3-22): 넣고 저장(PUT) → 성공하면 feedback(understood).
 * "이해가 안 됨"을 고르면 같은 패널에서 챗봇이 쉽게 풀어 준다(W3-03).
 */
export function RecommendPanel({
  noteId,
  hidden,
  onOpenEvidence,
  onCollapse,
  collapseRef,
  focus = null,
}: Props) {
  const capabilities = useCapabilities()
  const off = capabilities?.discoveriesEnabled === false
  const job = useRecommendations(off ? null : noteId)
  const open = useOpenRecommendations(!off && noteId !== null)
  const noteTitle = useNote(noteId ?? '', noteId !== null).data?.title ?? ''
  const { answers, sending, answer, readAnswers } = useRecommendationAnswers()
  const toast = useToast()
  const { deck, update, read } = useRecommendationDeck(off ? null : noteId)
  // 찾은 연결이 켜진 계정만 카드에 "결론 복사"가 있다 (꺼지면 카드는 지금과 같다)
  const copyEnabled = isConnectionsHomeEnabled(useFeatures().data)
  const copyConclusion = useCopyConclusion()
  // 노트별 카드 장수 (docs #63): 서버가 noteCardLimit을 주면 그 값, 없으면 5.
  // 준 계정은 넘는 묶음을 "더 보기"에 두고, 누르면 모두 보인다
  const limited = receivedNoteCardLimit(open.data) !== null
  const cardLimit = panelCardLimit(open.data, deck.moreShown === true)
  // 이 노트가 근거인 카드 (근거 A가 이 노트가 되게 돌려 둔다).
  // checkRank가 오면(찾은 연결이 켜진 계정) 그 순서로 놓고 묶는다. 오지 않으면 받은 목록 순서 그대로다.
  // 비슷한 개념 카드는 새 결론 추천 뒤에 둔다. 처음 보는 카드가 새 결론 추천이라 처음 열리는 구역이 지금과 같다
  const incoming = useMemo(
    () =>
      noteId !== null && open.data
        ? conclusionsFirst(cardsForNote(byCheckRank(open.data.recommendations), noteId))
        : null,
    [open.data, noteId],
  )
  const loadedAt = open.dataUpdatedAt
  // 분석 중이거나, 받은 목록을 아직 합치지 않았으면 분석 중으로 본다 (빈 화면이 잠깐 보이지 않게)
  const pending =
    job.data?.status === 'pending' ||
    (noteId !== null && !off && open.isPending) ||
    (incoming !== null && loadedAt !== deck.mergedAt)

  // 일반 결과는 게시됐고 비슷한 개념 추천은 아직 도는 중 (docs #69). 그 구역에만 대기 표시를 두고, 없다고 확정하는 화면은 보이지 않는다
  // 대기가 끝난 직후에도 새 카드를 담은 목록을 다 받을 때까지 대기 표시를 이어 간다 ("추천 없음"이 잠깐 보이지 않게).
  // 대기한 적 없는 노트는 목록을 다시 받아도(60초 주기) 화면이 그대로다
  const [wait, setWait] = useState(INITIAL_ANALOGY_WAIT)
  const nextWait = nextAnalogyWait(wait, noteId, isAnalogyPending(job.data), open.isFetching)
  if (
    nextWait.noteId !== wait.noteId ||
    nextWait.pending !== wait.pending ||
    nextWait.holding !== wait.holding
  )
    setWait(nextWait)
  const analogyPending = nextWait.pending || nextWait.holding

  // 답한 카드는 빼고(W3-10·11) 앞 5장만 보인다. 나머지는 대기하다 카드가 빠지면 끝에 붙는다.
  const { visible: list, waiting } = splitRecommendations(deck.cards, answers, cardLimit)
  // 한도 밖에서 기다리는 새 결론 추천 묶음 ("더 보기"). noteCardLimit을 받지 않은 계정은 늘 비어 지금과 같다
  const moreGroups = limited
    ? groupByNotePair(waiting.filter((r) => recommendationKind(r) === 'conclusion'))
    : []
  // 들어온 카드가 있었는데 남은 카드가 없으면 모두 답한 것이다 (W3-11)
  const allAnswered = list.length === 0 && deck.offered > 0
  // 마지막 작업이 분석 실패로 끝났다. 남은 카드가 없으면 "추천 없음"과 다른 실패 화면을 보인다 (11/04 회의)
  const failed =
    list.length === 0 &&
    job.data?.status === 'completed' &&
    job.data.outcome === 'RECOMMENDATION_FAILED'

  // 여러 개면 한 장씩 (W3-09). 기본은 BE 순서, 단 지금 보고 있는 카드와 그 앞은 고정, 최대 5장.
  // 보고 있는 카드는 노트별로 id로 기억한다. 앞의 카드가 빠지거나(답함) 원래 자리로 돌아와도(전송 실패),
  // 새 추천이 합쳐져도 같은 카드를 보인다. 보던 카드가 대기로 밀리면 제자리로 돌아온 카드를 본다.
  // 같은 두 노트의 카드는 한 묶음이다 (#110). 넘기기는 묶음 단위이고, 묶음 안의 다른 카드는 "비슷한 연결"로 펼쳐 본다
  // 구역 (docs api/rules.md "카드 상한과 기존 필드"): 비슷한 개념 카드가 있으면 새 결론 추천과 구역을 나눈다.
  // 구역은 보고 있는 카드의 종류다. 넘기기와 "비슷한 연결"은 그 구역 안에서만 한다. 비슷한 개념 카드가 없으면 구역이 하나라 지금과 같다
  const current = list[viewingIndex(list, waiting, deck.currentId)] ?? null
  const section: RecommendationKind = current ? recommendationKind(current) : 'conclusion'
  const sectionList = list.filter((r) => recommendationKind(r) === section)
  const groups = groupByNotePair(sectionList)
  const sections = list.some((r) => recommendationKind(r) === 'analogy')
    ? SECTIONS.map((s) => ({
        ...s,
        groups: groupByNotePair(list.filter((r) => recommendationKind(r) === s.kind)),
      }))
    : null
  const found = current === null ? -1 : groups.findIndex((g) => g.some((r) => r.id === current.id))
  const index = found < 0 ? 0 : found
  const siblings = current ? (groups[index] ?? []).filter((r) => r.id !== current.id) : []
  // 같은 두 노트에서 이미 최종 답을 받은 추천 수 (BE answeredSameNotes)
  const answeredSameNotes = useMemo(
    () => new Map(open.data?.recommendations.map((r) => [r.id, r.answeredSameNotes]) ?? []),
    [open.data],
  )
  const show = (currentId: string | null) => update((d) => ({ ...d, currentId }))
  const goTo = (i: number) => show(groups[i]?.[0]?.id ?? null)

  // 목록이 새로 오면(분석이 끝났거나, 다른 화면에서 답했거나, 다시 받을 때) 쌓인 카드와 합친다.
  // 처음 받으면 목록 순서대로 앞 5장을 보이고 첫 카드를 본다. 근거를 잃은 카드는 목록에서 빠지므로 뒤쪽에서 조용히 빠진다.
  useEffect(() => {
    if (incoming === null) return
    const before = read()
    if (before.mergedAt === loadedAt) return
    const merged = mergeRecommendations(
      before.cards,
      before.currentId,
      incoming,
      answers,
      sending,
      cardLimit,
    )
    update(() => ({
      cards: merged.cards,
      currentId: merged.currentId,
      mergedAt: loadedAt,
      offered: before.offered + merged.added,
    }))
    // 처음 받을 때(합친 적이 없을 때)는 카드가 곧 보이므로 알리지 않는다.
    // 패널이 숨어 있으면 펴기 버튼의 배지(W3-14b)가 알린다.
    // 새 revision으로 내용이 바뀐 카드가 있으면, 보고 있는 카드가 아니어도 "내용이 갱신되었습니다"를 함께 알린다.
    const message = mergeToast(merged.added, merged.refreshed)
    if (before.mergedAt !== 0 && message && !hidden) toast('info', message)
  }, [incoming, loadedAt, answers, sending, hidden, read, update, toast, cardLimit])

  const [view, setView] = useState<'recommend' | 'chat'>('recommend')

  // "발견"에서 고른 카드를 맨 앞에 두고 본다 (같은 고르기는 한 번만)
  const [focusedSeq, setFocusedSeq] = useState(0)
  if (focus && focus.noteId === noteId && focus.seq !== focusedSeq) {
    setFocusedSeq(focus.seq)
    setView('recommend')
  }
  const appliedFocus = useRef(0)
  useEffect(() => {
    if (!focus || focus.noteId !== noteId || appliedFocus.current === focus.seq) return
    appliedFocus.current = focus.seq
    update((d) => focusCard(d, focus.card))
  }, [focus, noteId, update])
  // 카드별 챗봇 대화. 추천으로 돌아갔다 와도 같은 카드면 대화를 이어 간다. 다른 카드로 열면 새 대화다.
  // BE가 대화를 저장하지 않아 새로 고치면 사라진다 (docs PR #22).
  const chat = useChatSession()
  // 누른 근거만 표시한다 (W3-12)
  const [shownEvidence, setShownEvidence] = useState<string | null>(null)

  const titleRef = useRef<HTMLHeadingElement>(null)

  /** 화면을 바꾼다. 누른 버튼이 사라지므로 초점을 새 화면의 제목에 두어 처음부터 읽게 한다. */
  function switchView(next: 'recommend' | 'chat') {
    flushSync(() => setView(next))
    titleRef.current?.focus()
  }

  /** 답하면 이 카드는 빠지고 같은 자리에 다음 카드가 온다. '이해가 안 됨'은 카드를 남기고 챗봇으로 */
  function respond(id: RecommendationAnswer) {
    // 노트에 넣는 중인 카드에는 답하지 않는다 (버튼도 막혀 있다)
    if (!current || flow.isWorking(current.id)) return
    const message = ANSWER_TOAST[id]
    const answeredId = current.id
    // 카드가 빠지면 같은 자리에 오는 다음 카드를 본다 (W3-10)
    // 보이는 카드의 마지막이었으면 그 자리에 붙는 대기 카드를 본다
    if (id !== 'confused') {
      update((d) => ({ ...d, currentId: viewAfterAnswer(d, answeredId, readAnswers()) }))
    }
    answer(answeredId, id).then(
      () => {
        // 확정된 답의 카드는 쌓인 카드에서 뺀다. 전송 중에는 남겨 두어(화면에선 숨김) 실패하면 제자리로 돌아온다
        if (id !== 'confused') update((d) => closeCard(d, answeredId, readAnswers()))
        if (message) toast('info', message)
      },
      (e: unknown) => {
        // 409 RECOMMENDATION_STALE: 그 사이 근거 문장이 본문에서 사라졌다. 답은 기록되지 않았고 이미 되돌려졌다.
        // 답할 수 없는 카드는 두지 않으므로 거두고 이유를 알린다. 챗봇으로 넘어갔으면 추천으로 돌아온다.
        if (isRecommendationStale(e)) {
          update((d) => closeCard(d, answeredId, readAnswers()))
          if (id === 'confused') setView('recommend')
          toast('info', STALE_ANSWER_TOAST)
          return
        }
        // 409 REVIEW_CONFLICT: 다른 창 등에서 이미 최종 답을 남긴 추천이다. 답한 카드로 보고 뺀다.
        // '이해가 안 됨'으로 챗봇에 넘어갔으면 추천으로 돌아와 다음 카드를 본다.
        if (isRecommendationAnswered(e)) {
          update((d) => closeCard(d, answeredId, readAnswers()))
          if (id === 'confused') setView('recommend')
          toast('info', ALREADY_ANSWERED_TOAST)
          return
        }
        // 그 밖의 실패: 카드는 원래 자리로 돌아오고(보던 카드는 그대로, 개수만 는다), '이해가 안 됨'은 챗봇을 그대로 둔다
        toast('error', id === 'confused' ? CONFUSED_FAILED_TOAST : ANSWER_FAILED_TOAST)
      },
    )
    if (id !== 'confused') return
    chat.open(answeredId)
    switchView('chat')
  }

  // --- 노트에 끌어다 놓기 (Issue #43) ---
  const bridge = useInsertBridge()
  const insertTarget = useInsertTarget(bridge)
  /** 마우스로 끌고 있는 카드 (W3-22b: 패널의 카드를 흐리게) */
  const [draggingId, setDraggingId] = useState<string | null>(null)
  /** 키보드로 넣을 자리를 고르는 중. 보이는 카드나 열린 노트가 바뀌면 취소된 것으로 본다 (livePicking) */
  const [pickingState, setPicking] = useState<Picking | null>(null)
  const [announcement, setAnnouncement] = useState('')

  /**
   * 노트에 넣은 카드를 '이해함'으로 남긴다. 같은 요청을 몇 번 다시 보내고(INSERT_ANSWER_RETRY_MS),
   * 그래도 못 보내면 카드를 되돌린다(failed). 409는 알리고 카드를 닫는다(closed).
   */
  function recordUnderstood(id: string): Promise<AnswerResult> {
    // 카드가 빠지면 같은 자리에 오는 다음 카드를 본다 (11/04: 응답 후 다음 카드로).
    // 저장을 기다리는 사이 다른 카드로 넘겼을 수 있으므로 지금(저장이 끝난 시점)의 덱으로 정한다
    update((d) => ({ ...d, currentId: viewAfterAnswer(d, id, readAnswers()) }))
    return answer(id, 'understood', { retryDelaysMs: INSERT_ANSWER_RETRY_MS }).then(
      () => {
        update((d) => closeCard(d, id, readAnswers()))
        toast('info', INSERTED_TOAST)
        return 'answered' as const
      },
      (e: unknown) => {
        // 근거가 바뀐 추천(RECOMMENDATION_STALE)·이미 답한 추천(REVIEW_CONFLICT): 알리고 카드를 닫는다
        if (isRecommendationStale(e) || isRecommendationAnswered(e)) {
          update((d) => closeCard(d, id, readAnswers()))
          toast('info', isRecommendationStale(e) ? INSERTED_STALE_TOAST : ALREADY_ANSWERED_TOAST)
          return 'closed' as const
        }
        // 그 밖의 실패: 카드는 제자리로 돌아온다. 노트에는 들어갔으므로 다시 넣지 않고 답만 다시 보내게 한다
        show(id)
        toast('error', UNRECORDED_NOTICE.title)
        return 'failed' as const
      },
    )
  }
  /** 넣기 → 저장 → '이해함' 순서와, 카드마다 어디서 멈췄는지 (insertFlow.ts) */
  const [flow] = useState(() => new InsertFlow())
  useLayoutEffect(() => {
    flow.connect({ getTarget: () => bridge?.getTarget() ?? null, answer: recordUnderstood })
  })
  const pendingInserts = useSyncExternalStore(flow.subscribe, flow.getPending)

  /** 넣기·다시 시도의 결과를 알린다 ('이해함'의 결과는 recordUnderstood가 알린다) */
  function notify(result: InsertResult) {
    if (result === 'blocked') toast('error', INSERT_BLOCKED_TOAST)
    // 충돌이면 편집기가 기존 충돌 안내도 띄운다
    else if (result === 'conflict') toast('error', INSERT_SAVE_FAILED_TOAST)
    else if (result === 'unsaved') toast('error', UNSAVED_NOTICE.title)
    else if (result === 'other-note') toast('error', OPEN_INSERTED_NOTE_TOAST)
  }

  /** 카드를 노트의 자리 pos에 넣고 저장한 뒤, 성공하면 '이해함'으로 남긴다. 이 패널의 노트에만 넣는다 */
  async function insertCard(id: string, pos: number) {
    const card = list.find((r) => r.id === id)
    if (!card) return
    notify(await flow.insert(id, insertedKnowledgeMarkdown(card), pos, noteId))
  }
  /** 열린 노트가 이 패널의 노트인지 (카드는 그 노트에만 넣는다) */
  const insertable = canInsertInto(insertTarget, noteId)

  // 편집기에 카드를 놓으면 부른다. 최신 목록으로 처리하도록 렌더마다 바꿔 둔다
  const insertCardRef = useRef(insertCard)
  useLayoutEffect(() => {
    insertCardRef.current = insertCard
  })
  useEffect(() => {
    if (!bridge) return
    bridge.setDropHandler((id, pos) => void insertCardRef.current(id, pos))
    return () => bridge.setDropHandler(null)
  }, [bridge])

  const picking = livePicking(pickingState, current?.id ?? null, insertTarget, noteId)
  // 보이는 카드나 열린 노트가 바뀌어 고르기가 취소되면: 고르기를 지우고(렌더 중 조정), 고르던 편집기의 표시선을 지운다
  const [cancelledPicking, setCancelledPicking] = useState<Picking | null>(null)
  if (pickingState !== null && picking === null) {
    setPicking(null)
    setCancelledPicking(pickingState)
  }
  useEffect(() => {
    cancelledPicking?.target.showIndicator(null)
  }, [cancelledPicking])

  /** 키보드로 고르던 자리를 지운다 */
  function stopPicking() {
    if (!picking) return
    setPicking(null)
    picking.target.showIndicator(null)
  }

  /** 키보드로 넣을 자리를 i번째로 옮겨 보이고 알린다 */
  function pickAt(id: string, i: number) {
    if (!insertTarget || !insertable) return
    const boundaries = insertTarget.boundaries()
    if (boundaries.length === 0) return
    const index = Math.max(0, Math.min(boundaries.length - 1, i))
    const pos = boundaries[index]
    setPicking({ id, index, target: insertTarget })
    insertTarget.showIndicator(pos, true)
    setAnnouncement(insertPlaceMessage(index, boundaries.length, insertTarget.describe(pos)))
  }

  /** W3-22 끌기 손잡이의 키보드: Space·Enter로 집고 ↑↓로 자리를 고른 뒤 Enter로 넣는다. Esc로 취소 */
  function onHandleKeyDown(e: KeyboardEvent<HTMLButtonElement>, id: string) {
    if (!insertTarget || !insertable) return
    const boundaries = insertTarget.boundaries()
    if (!picking || picking.id !== id) {
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault()
        // 처음에는 노트 끝에 둔다
        pickAt(id, boundaries.length - 1)
      }
      return
    }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault()
      pickAt(id, picking.index + (e.key === 'ArrowUp' ? -1 : 1))
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      const pos = boundaries[picking.index]
      stopPicking()
      if (pos !== undefined) void insertCard(id, pos)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      stopPicking()
      setAnnouncement('취소했습니다.')
    }
  }

  // 챗봇은 보고 있는 카드의 대화가 있을 때만 보인다
  const chatConversation =
    current !== null && chat.conversation?.recommendationId === current.id
      ? chat.conversation
      : null
  const chatting = view === 'chat' && chatConversation !== null

  return (
    <aside className={styles.panel} aria-labelledby="recommend-panel-title">
      <header className={styles.header}>
        <h2 ref={titleRef} id="recommend-panel-title" className={styles.title} tabIndex={-1}>
          {chatting ? '챗봇 · 쉽게 풀어보기' : '새로운 지식 추천'}
        </h2>
        {chatting && (
          <Button variant="text-link" onClick={() => switchView('recommend')}>
            추천으로
          </Button>
        )}
        {!chatting && pending && list.length === 0 && (
          <span className={styles.status} role="status">
            <Icon name="loader" className={styles.spin} />
            분석 중
          </span>
        )}
        {!chatting && groups.length > 1 && (
          <nav className={styles.pager} aria-label="추천 넘기기">
            <button
              type="button"
              className={styles.pagerButton}
              disabled={index <= 0}
              onClick={() => goTo(index - 1)}
            >
              이전
            </button>
            <span className={styles.pagerCount}>
              {/* 바뀐 쪽 숫자만 다시 그려 조용히 바뀐다 (transitions.dev number subtle change) */}
              <span key={index} className={styles.pagerNumber}>
                {index + 1}
              </span>
              {' / '}
              <span key={`total-${groups.length}`} className={styles.pagerNumber}>
                {groups.length}
              </span>
            </span>
            <button
              type="button"
              className={styles.pagerButton}
              disabled={index >= groups.length - 1}
              onClick={() => goTo(index + 1)}
            >
              다음
            </button>
          </nav>
        )}
        <PanelToggleButton
          ref={collapseRef}
          icon="panel-right-close"
          label="패널 접기"
          onClick={onCollapse}
        />
      </header>
      {/* 헤더 아래 줄들. 한 자리에 묶어 두어 비슷한 개념 카드가 없을 때 패널이 지금과 같다 (뒤 요소의 자리도 그대로) */}
      {!chatting && (
        <>
          {/* 구역 고르기: 비슷한 개념 카드가 있을 때만. 고르면 그 구역의 첫 카드를 본다 */}
          {sections && (
            <div className={styles.sections} role="group" aria-label="추천 종류">
              {sections.map((s) => (
                <button
                  key={s.kind}
                  type="button"
                  className={styles.sectionButton}
                  aria-pressed={s.kind === section}
                  disabled={s.groups.length === 0}
                  onClick={() => {
                    if (s.kind !== section) show(s.groups[0]?.[0]?.id ?? null)
                  }}
                >
                  {s.label}
                  <span className={styles.sectionCount}>{s.groups.length}</span>
                </button>
              ))}
            </div>
          )}
          {/* 한도 밖의 새 결론 추천 묶음을 펼친다. 펼치면 처음 올라온 묶음을 본다 */}
          {section === 'conclusion' && moreGroups.length > 0 && (
            <div className={styles.moreRow}>
              <Button
                variant="ghost"
                icon="chevron-down"
                onClick={() =>
                  update((d) => ({
                    ...d,
                    moreShown: true,
                    currentId: moreGroups[0]?.[0]?.id ?? d.currentId,
                  }))
                }
              >
                {moreGroups.length}개 더 보기
              </Button>
            </div>
          )}
          {/* W3-16: 쌓인 카드가 있으면 그대로 두고 헤더 아래 줄에 분석 중을 띄운다. 넘기기는 헤더에 그대로 */}
          {pending && list.length > 0 && (
            <div className={styles.statusRow}>
              <StatusPill label="분석 중" icon="loader" stuck={false} spinning status="running" />
            </div>
          )}
          {/* 비슷한 개념 구역의 대기 표시. 카드가 없으면 아래 본문이 같은 표시를 크게 보인다 */}
          {analogyPending && list.length > 0 && <AnalogyWaiting compact />}
        </>
      )}

      {chatting && current ? (
        <ChatView
          key={current.id}
          recommendation={current}
          session={chat}
          conversation={chatConversation}
        />
      ) : current ? (
        <RecommendView
          recommendation={current}
          onRespond={respond}
          insert={{
            available: insertable && !pendingInserts.has(current.id),
            // 다른 노트가 열려 있으면 그 노트에는 넣을 수 없다. 카드에 이유를 툴팁으로 보인다
            // 읽기 전용 노트(폴더에서 읽어 온 노트)에는 넣지 않고 버튼으로만 답한다
            unavailableReason:
              insertTarget && !insertable
                ? insertTarget.readOnly && insertTarget.noteId === noteId
                  ? READ_ONLY_INSERT_MESSAGE
                  : insertOnlyIntoMessage(noteTitle)
                : null,
            dragging: draggingId === current.id || picking?.id === current.id,
            picking: picking?.id === current.id,
            pending: pendingInserts.get(current.id)?.kind ?? null,
            onDragStart: (e) => {
              e.dataTransfer.setData(RECOMMENDATION_DRAG_TYPE, current.id)
              e.dataTransfer.effectAllowed = 'copy'
              setDragImage(e)
              setDraggingId(current.id)
              bridge?.setDragSource(noteId)
            },
            onDragEnd: () => {
              setDraggingId(null)
              bridge?.setDragSource(null)
            },
            onHandleKeyDown: (e) => onHandleKeyDown(e, current.id),
            onHandleBlur: stopPicking,
            onRetry: () => void flow.retry(current.id).then(notify),
          }}
          shownEvidence={shownEvidence}
          onOpenEvidence={(key, evidence) => {
            setShownEvidence(`${current.id}:${key}`)
            onOpenEvidence(evidence)
          }}
          similar={{
            siblings,
            answered: answeredSameNotes.get(current.id) ?? 0,
            onShow: (id) => show(id),
          }}
          onCopy={copyEnabled ? () => copyConclusion(current) : undefined}
        />
      ) : pending ? (
        <Analyzing noteTitle={noteTitle} />
      ) : analogyPending ? (
        <AnalogyWaiting />
      ) : failed ? (
        <Failed />
      ) : allAnswered ? (
        <AllAnswered />
      ) : (
        <Empty off={off} />
      )}
      {/* 키보드로 넣을 자리를 고를 때 화면 읽기 프로그램에 알린다 */}
      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>
    </aside>
  )
}

/** 패널의 구역. 처음 열리는 구역은 새 결론 추천이다 (제안서 5.7) */
const SECTIONS: readonly { kind: RecommendationKind; label: string }[] = [
  { kind: 'conclusion', label: '새 결론' },
  { kind: 'analogy', label: ANALOGY_KIND_LABEL },
]

/** W3-07 추천 · 분석 중: 자리 표시만, 버튼 없음 */
function Analyzing({ noteTitle }: { noteTitle: string }) {
  return (
    <div className={styles.body} aria-busy>
      {[0, 1, 2].map((i) => (
        <div key={i} className={styles.section}>
          <span className={`${styles.skeleton} ${styles.skeletonLabel}`} />
          <span className={`${styles.skeleton} ${styles.skeletonBlock}`} />
        </div>
      ))}
      <span className={`${styles.skeleton} ${styles.skeletonConclusion}`} />
      <p className={styles.hint}>
        {noteTitle ? `'${noteTitle}'을 분석하고 있습니다. ` : '분석하고 있습니다. '}
        끝나면 새로운 지식을 여기에 보여 드립니다.
      </p>
    </div>
  )
}

const ANALOGY_WAITING_TEXT = '비슷한 개념을 찾는 중'

/**
 * 비슷한 개념 추천을 기다리는 표시 (docs #69). 분석 중(Analyzing)과 같은 회색 막대와 안내 글 모양이다.
 * 카드가 있으면 compact로 줄 하나만, 없으면 "추천 없음" 대신 자리 표시를 보인다
 */
function AnalogyWaiting({ compact = false }: { compact?: boolean }) {
  if (compact) {
    return (
      <div className={styles.analogyWaiting}>
        <span className={`${styles.skeleton} ${styles.skeletonLabel}`} aria-hidden />
        <p className={styles.hint} role="status">
          {ANALOGY_WAITING_TEXT}
        </p>
      </div>
    )
  }
  return (
    <div className={styles.body} aria-busy>
      <div className={styles.section}>
        <span className={`${styles.skeleton} ${styles.skeletonLabel}`} aria-hidden />
        <span className={`${styles.skeleton} ${styles.skeletonBlock}`} aria-hidden />
      </div>
      <p className={styles.hint} role="status">
        {ANALOGY_WAITING_TEXT}
      </p>
    </div>
  )
}

/** W3-08 추천 · 없음. 분석 결과가 없거나 보류·탈락뿐이거나, 아직 요청하지 않았을 때 */
function Empty({ off }: { off: boolean }) {
  return (
    <div className={styles.empty}>
      <Icon name="compass" />
      <p className={styles.emptyTitle}>
        {off ? '새로운 지식 추천은 아직 사용할 수 없습니다' : '아직 추천할 새로운 지식이 없습니다'}
      </p>
      {!off && (
        <p className={styles.emptyText}>
          노트를 더 쓰거나 가져오면
          <br />
          노트 사이의 연결을 찾아 추천합니다.
        </p>
      )}
    </div>
  )
}

/**
 * 추천 · 분석 실패 (11/04 회의): 마지막 작업이 RECOMMENDATION_FAILED로 끝났고 남은 카드가 없을 때.
 * "추천 없음"(W3-08)과 다르게 보인다. Figma에 화면이 없어 문구는 기존 말투("…하지 못했습니다")를 따랐다.
 */
function Failed() {
  return (
    <div className={styles.empty}>
      <Icon name="alert" />
      <p className={styles.emptyTitle}>분석하지 못했습니다</p>
      <p className={styles.emptyText}>
        노트를 저장하거나 가져오면
        <br />
        다시 분석합니다.
      </p>
    </div>
  )
}

/** W3-11 추천 · 모두 확인함: 남은 카드가 없을 때 */
function AllAnswered() {
  return (
    <div className={styles.empty}>
      <Icon name="check" />
      <p className={styles.emptyTitle}>추천을 모두 확인했습니다</p>
      <p className={styles.emptyText}>
        노트를 저장하거나 가져오면
        <br />
        새로운 연결을 다시 찾습니다.
      </p>
    </div>
  )
}

/** 카드를 노트에 넣기 (W3-22). 끌기와 키보드 */
interface InsertControls {
  /** 이 패널의 노트가 열려 있고, 넣는 중이거나 이미 넣은 카드가 아니다 */
  available: boolean
  /** 넣을 수 없는 이유 (다른 노트가 열려 있음). 카드에 툴팁으로 보인다 */
  unavailableReason: string | null
  /** 끌거나 키보드로 집고 있다 (W3-22b: 패널의 카드를 흐리게) */
  dragging: boolean
  /** 키보드로 자리를 고르는 중 */
  picking: boolean
  /**
   * 넣기가 끝나지 않았다: 진행 중(working, 답 버튼도 막는다), 저장이 안 됨(unsaved), '이해함'을 보내지 못함(unanswered)
   */
  pending: PendingInsert['kind'] | null
  onDragStart: (e: DragEvent<HTMLDivElement>) => void
  onDragEnd: () => void
  onHandleKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => void
  onHandleBlur: () => void
  onRetry: () => void
}

/** 끌 때 보이는 카드 (W3-22b DragGhost): 카드를 복제해 테두리·그림자를 입힌다 */
function setDragImage(e: DragEvent<HTMLDivElement>) {
  const ghost = e.currentTarget.cloneNode(true) as HTMLElement
  ghost.classList.add(styles.dragGhost)
  ghost.style.width = `${e.currentTarget.offsetWidth}px`
  document.body.append(ghost)
  e.dataTransfer.setDragImage(ghost, 16, 16)
  // 끌기 그림을 만든 뒤에는 필요 없다
  setTimeout(() => ghost.remove(), 0)
}

/** 같은 두 노트의 다른 카드와 이미 답한 수 (#110) */
interface SimilarLinks {
  /** 같은 묶음의 다른 답 대기 카드 (보고 있는 카드 제외) */
  siblings: readonly Recommendation[]
  /** 같은 두 노트에서 이미 최종 답을 받은 추천 수 */
  answered: number
  /** 그 카드를 본다 */
  onShow: (id: string) => void
}

/**
 * "비슷한 연결 n": 같은 두 노트에서 나온 다른 결론을 펼쳐 하나씩 고른다. 자동으로 합치지 않고 접어만 둔다.
 * 같은 두 노트에서 이미 답한 추천이 있으면 한 줄로 알린다
 */
function SimilarLinksView({ siblings, answered, onShow }: SimilarLinks) {
  const [open, setOpen] = useState(false)
  const listId = useId()
  if (siblings.length === 0 && answered === 0) return null
  return (
    <section className={styles.similar} aria-label="같은 두 노트의 다른 연결">
      {answered > 0 && (
        <p className={styles.similarNote}>이 두 노트에서 이미 답한 연결 {answered}개</p>
      )}
      {siblings.length > 0 && (
        <>
          <button
            type="button"
            className={styles.similarToggle}
            aria-expanded={open}
            aria-controls={listId}
            onClick={() => setOpen((v) => !v)}
          >
            <Icon name={open ? 'chevron-down' : 'chevron-right'} />
            비슷한 연결 {siblings.length}
          </button>
          {open && (
            <ul id={listId} className={styles.similarList}>
              {siblings.map((r) => (
                <li key={r.id}>
                  <button type="button" className={styles.similarItem} onClick={() => onShow(r.id)}>
                    {r.conclusion}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  )
}

/** Figma W3-02 Recommend/Body + Actions: 근거 A·B와 외부 지식을 이어 결론을 보이고 답을 받는다 */
function RecommendView({
  recommendation,
  onRespond,
  insert,
  shownEvidence,
  onOpenEvidence,
  similar,
  onCopy,
}: {
  recommendation: Recommendation
  onRespond: (id: RecommendationAnswer) => void
  insert: InsertControls
  shownEvidence: string | null
  /** key는 근거 A·B면 'a'·'b', 비슷한 개념 카드의 대응 표 칸이면 mappingEvidenceKey */
  onOpenEvidence: (key: string, evidence: RecommendationEvidence) => void
  similar: SimilarLinks
  /** 결론을 Markdown으로 복사한다 (찾은 연결이 켜진 계정만). 없으면 버튼을 그리지 않는다 */
  onCopy?: () => void
}) {
  const { evidenceA, evidenceB, externalKnowledge } = recommendation
  // 비슷한 개념 카드는 근거 A·B와 결론 자리에 대응 표를 그린다. 손잡이·답 버튼·넣기 상태는 같다
  const analogy = analogyOf(recommendation)
  const draggable = insert.available
  const helpId = useId()
  // 노트에 넣었지만 끝나지 않은 카드: 카드 위에 알리고 "다시 시도"만 할 수 있다
  const stuck = insert.pending === 'unsaved' || insert.pending === 'unanswered'
  // 넣기·저장·'이해함'이 진행 중이면 다른 답 버튼도 막는다 (known이 먼저 기록되지 않게)
  const working = insert.pending === 'working'
  const bodyClass = [styles.body, !stuck ? styles.card : '', insert.dragging ? styles.dragging : '']
    .filter(Boolean)
    .join(' ')
  return (
    <>
      <div
        className={bodyClass}
        title={insert.unavailableReason ?? undefined}
        draggable={draggable}
        onDragStart={draggable ? insert.onDragStart : undefined}
        onDragEnd={insert.onDragEnd}
      >
        {stuck && (
          <Banner
            kind="alert"
            title={(insert.pending === 'unsaved' ? UNSAVED_NOTICE : UNRECORDED_NOTICE).title}
            description={
              (insert.pending === 'unsaved' ? UNSAVED_NOTICE : UNRECORDED_NOTICE).description
            }
            action={
              <Button variant="secondary" onClick={insert.onRetry}>
                다시 시도
              </Button>
            }
          />
        )}
        {!stuck && (
          <>
            {/* W3-22a Recommend/DragHint. 키보드로는 여기서 집어 넣는다 */}
            <button
              type="button"
              className={styles.dragHint}
              disabled={!insert.available}
              aria-pressed={insert.picking}
              aria-describedby={helpId}
              onKeyDown={insert.onHandleKeyDown}
              onBlur={insert.onHandleBlur}
            >
              <Icon name="drag" className={styles.dragIcon} />
              {DRAG_HINT}
            </button>
            <span id={helpId} className="sr-only">
              {insert.unavailableReason ?? DRAG_KEYBOARD_HELP}
            </span>
          </>
        )}
        {/* 비슷한 개념 카드는 근거 A·B 자리에 대응 표를, 화살표·결론 자리에는 아무것도 그리지 않는다 (뒤 요소의 자리는 그대로) */}
        {analogy ? (
          <AnalogyCard
            recommendation={recommendation}
            analogy={analogy}
            shownEvidence={shownEvidence}
            onOpenEvidence={onOpenEvidence}
          />
        ) : (
          <section className={styles.evidenceList} aria-label="근거">
            <NoteEvidence
              label="A"
              evidence={evidenceA}
              selected={shownEvidence === `${recommendation.id}:a`}
              onOpen={() => onOpenEvidence('a', evidenceA)}
            />
            <NoteEvidence
              label="B"
              evidence={evidenceB}
              selected={shownEvidence === `${recommendation.id}:b`}
              onOpen={() => onOpenEvidence('b', evidenceB)}
            />
            {/* 외부 지식을 쓰지 않은 추천은 null이다. 지금 AI는 만들지 않아 항상 숨는다 (AI #19) */}
            {externalKnowledge && (
              <EvidenceQuote
                kind="external"
                label="↗"
                quote={externalKnowledge.summary}
                url={externalKnowledge.sourceUrl}
              />
            )}
          </section>
        )}
        {!analogy && (
          <span className={styles.arrow} aria-hidden>
            ↓
          </span>
        )}
        {!analogy && (
          <section className={styles.conclusion} aria-labelledby="recommend-conclusion">
            <h3 id="recommend-conclusion" className={styles.label}>
              결론
            </h3>
            <p className={styles.conclusionText}>{recommendation.conclusion}</p>
            {onCopy && (
              <Button variant="ghost" className={styles.copyConclusion} onClick={onCopy}>
                {COPY_CONCLUSION_TEXT}
              </Button>
            )}
          </section>
        )}
        <SimilarLinksView key={recommendation.id} {...similar} />
      </div>

      <div className={styles.footer}>
        <div className={styles.actions} role="group" aria-label="이 추천에 대한 답">
          {ANSWER_BUTTONS.map((r) => (
            <Button
              key={r.id}
              variant={r.variant}
              className={styles.action}
              disabled={working}
              onClick={() => onRespond(r.id)}
            >
              {r.label}
            </Button>
          ))}
        </div>
      </div>
    </>
  )
}

/**
 * Figma EvidenceQuote (W3-02) + 근거로 이동 (W3-12): 저장된 원문 문장 그대로 + 노트 제목 · 주제.
 * 누르면 그 노트를 열고 문장을 강조한다.
 */
function NoteEvidence({
  label,
  evidence,
  selected,
  onOpen,
}: {
  label: string
  evidence: RecommendationEvidence
  selected: boolean
  onOpen: () => void
}) {
  const topicName = useNoteTopicName(evidence.noteId)
  return (
    <EvidenceQuote
      kind="evidence"
      label={label}
      quote={evidence.quote}
      noteTitle={evidence.noteTitle}
      topic={topicName}
      selected={selected}
      onOpen={onOpen}
    />
  )
}
