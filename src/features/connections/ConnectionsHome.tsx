import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { OpenRecommendation } from '../../api'
import { CandidateCountBadge } from '../../components/Badge'
import { Button } from '../../components/Button'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Icon } from '../../components/Icon'
import { useToast } from '../../components/toastContext'
import {
  keys,
  useAllNotes,
  useAnalysisProgress,
  useCapabilities,
  useDeleteExampleNotes,
  useFeatures,
  useInstallExampleNotes,
  useOpenRecommendations,
  useRecommendationAnswers,
  useRequestAnalysisBatch,
} from '../../data/queries'
import {
  ANALYZE_REST_TEXT,
  analysisBatchErrorText,
  analysisBatchLeftText,
  analysisProgressText,
  analyzableRest,
  CONNECTIONS_EMPTY_HINT,
  CONNECTIONS_EMPTY_TEXT,
  CONNECTIONS_TITLE,
  DELETE_EXAMPLES_CONFIRM,
  DELETE_EXAMPLES_TEXT,
  EXAMPLES_DELETED_TOAST,
  EXAMPLES_NONE_TOAST,
  hasExampleNotes,
  isAnalysisBusy,
  NO_NOTES_HINT,
  NO_NOTES_TEXT,
  TRY_EXAMPLES_TEXT,
} from '../../lib/connectionsHome'
import { josaWa } from '../../lib/korean'
import { asFreshGroups, discoverFreshNote, splitBySeen } from '../../lib/discoverySeen'
import {
  connectionGroups,
  groupTintTopics,
  waitingRecommendations,
} from '../../lib/openRecommendations'
import { recommendationKind } from '../../lib/recommendations'
import { useAuth } from '../auth/authContext'
import { CompactToggle, TopicGroupSections, TopicGroupView } from '../discover/TopicGroup'
import { useTopicGroupColors, useTopicGroupFold } from '../discover/topicGroupFold'
import { useDiscoverySeen } from '../discover/useDiscoverySeen'
import { COPY_CONCLUSION_TEXT, useCopyConclusion } from './copyConclusion'
import styles from './ConnectionsHome.module.css'

/**
 * "찾은 연결" (design.md 찾은 연결, docs #63 제안): connections_home이 켜진 계정의 첫 화면.
 * 위에 분석 현황 한 줄을 두고, 답 대기 추천을 "발견"처럼 주제 쌍으로 묶어 보인다(FE #179). 과목을 넘는 연결이 위,
 * 과목 안의 연결이 아래이고, 묶음은 가장 새 연결이 든 묶음부터, 묶음 안은 최근 순이다. 접고 편 상태는 "발견"과 따로 기억한다.
 * 항목을 누르면 근거 A 노트를 열어 문장을 강조하고 오른쪽 패널에 그 카드를 띄운다(카드의 근거 B를 누르면 B 노트로 간다).
 * 노트가 하나도 없으면 예시 노트로 체험하기를, 예시 노트가 있으면 한 번에 지우기를 보인다.
 */
export function ConnectionsHome({
  onOpen,
}: {
  onOpen: (recommendation: OpenRecommendation) => void
}) {
  const { user } = useAuth()
  const features = useFeatures().data
  const capabilities = useCapabilities()
  const discoveriesOff = capabilities?.discoveriesEnabled === false
  const analysisOff = capabilities?.analysisEnabled === false
  const open = useOpenRecommendations(!discoveriesOff)
  const { answers } = useRecommendationAnswers()
  const waiting = useMemo(
    () => (open.data ? waitingRecommendations(open.data.recommendations, answers) : undefined),
    [open.data, answers],
  )
  // 지난번에 본 뒤 새로 생긴 연결은 맨 위 "새로 찾음"에 따로 묶는다 ("발견"과 같은 기준, Figma 35 시안 NA-03)
  const seenAt = useDiscoverySeen(user.id, waiting)
  const { fresh, groups } = useMemo(() => {
    const split = splitBySeen(waiting ?? [], seenAt)
    return {
      fresh: asFreshGroups(connectionGroups(split.fresh, answers)),
      groups: connectionGroups(split.rest, answers),
    }
  }, [waiting, seenAt, answers])
  const groupIds = useMemo(
    () => (open.data ? [...fresh, ...groups].map((g) => g.id) : undefined),
    [open.data, fresh, groups],
  )
  const tints = useMemo(
    () => new Map([...groupTintTopics(fresh), ...groupTintTopics(groups)]),
    [fresh, groups],
  )
  const freshTotal = fresh.reduce((n, g) => n + g.items.length, 0)
  const total = groups.reduce((n, g) => n + g.items.length, freshTotal)
  const fold = useTopicGroupFold(user.id, 'connections', groupIds)
  const colors = useTopicGroupColors()
  const progress = useAnalysisProgress(features).data
  const notes = useAllNotes(true)
  const noNotes = notes.data !== undefined && notes.data.length === 0
  const examples = hasExampleNotes(notes.data)
  const toast = useToast()
  const install = useInstallExampleNotes()
  const batch = useRequestAnalysisBatch()
  const deleteExamples = useDeleteExampleNotes()
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const copy = useCopyConclusion()

  // 분석이 하나씩 끝날 때마다 찾은 연결을 다시 받는다 (그때까지 찾은 연결을 같은 화면에 보인다)
  const qc = useQueryClient()
  const analyzed = progress?.analyzedCount
  const lastAnalyzed = useRef(analyzed)
  useEffect(() => {
    const before = lastAnalyzed.current
    lastAnalyzed.current = analyzed
    if (analyzed !== undefined && before !== undefined && analyzed > before)
      void qc.invalidateQueries({ queryKey: keys.openRecommendations })
  }, [analyzed, qc])

  function analyze() {
    batch.mutate(undefined, {
      onSuccess: (res) => {
        // 계정의 대기 상한에 닿으면 일부만 받는다. 받은 노트는 대기·진행으로 세므로 남은 수가 그대로 남는다
        const left = analysisBatchLeftText(res)
        if (left) toast('info', left)
      },
      onError: (e) => toast('error', analysisBatchErrorText(e)),
    })
  }

  async function tryExamples() {
    try {
      const installed = await install.mutateAsync()
      // 묶음의 노트가 모두 이미 있는 제목과 겹치면 하나도 넣지 못하고 200, noteCount 0이다
      if (installed.noteCount === 0) {
        toast('info', EXAMPLES_NONE_TOAST)
        return
      }
    } catch (e) {
      toast('error', `예시 노트를 넣지 못했습니다. ${(e as Error).message}`)
      return
    }
    // 넣기는 분석 작업을 만들지 않는다. 분석이 꺼진 서버면 넣기만 한다
    if (!analysisOff) analyze()
  }

  const progressText = progress ? analysisProgressText(progress) : null
  const busy = progress ? isAnalysisBusy(progress) : false
  const rest = progress ? analyzableRest(progress) : 0

  return (
    <div className={styles.view}>
      <header className={styles.topBar}>
        <h1 className={styles.title}>{CONNECTIONS_TITLE}</h1>
        {total > 0 && <CandidateCountBadge count={total} />}
        {freshTotal > 0 && !noNotes && (
          <span className={styles.freshNote}>{discoverFreshNote(freshTotal)}</span>
        )}
        {total > 0 && !noNotes && (
          <CompactToggle compact={fold.compact} onToggle={fold.toggleCompact} />
        )}
      </header>
      <div className={styles.body}>
        {(progressText || examples) && (
          <div className={styles.status}>
            {progressText && (
              <p className={styles.progress} role="status">
                {busy ? `${progressText} · 분석 중` : progressText}
              </p>
            )}
            <div className={styles.statusActions}>
              {!busy && rest > 0 && !analysisOff && (
                <Button variant="ghost" disabled={batch.isPending} onClick={analyze}>
                  {ANALYZE_REST_TEXT}
                </Button>
              )}
              {examples && (
                <Button
                  variant="ghost"
                  disabled={deleteExamples.isPending}
                  onClick={() => setConfirmingDelete(true)}
                >
                  {DELETE_EXAMPLES_TEXT}
                </Button>
              )}
            </div>
          </div>
        )}
        {noNotes ? (
          <div className={styles.message}>
            <Icon name="note" />
            <p className={styles.emptyTitle}>{NO_NOTES_TEXT}</p>
            <p className={styles.hint}>{NO_NOTES_HINT}</p>
            <Button disabled={install.isPending} onClick={() => void tryExamples()}>
              {TRY_EXAMPLES_TEXT}
            </Button>
          </div>
        ) : open.isPending && !discoveriesOff ? (
          <p className={styles.hint} role="status">
            불러오는 중…
          </p>
        ) : open.isError ? (
          <div className={styles.message} role="alert">
            <p className={styles.hint}>찾은 연결을 불러오지 못했습니다.</p>
            <Button variant="secondary" onClick={() => void open.refetch()}>
              다시 시도
            </Button>
          </div>
        ) : total === 0 ? (
          <div className={styles.message}>
            <Icon name="compass" />
            <p className={styles.emptyTitle}>{CONNECTIONS_EMPTY_TEXT}</p>
            <p className={styles.hint}>{CONNECTIONS_EMPTY_HINT}</p>
          </div>
        ) : (
          <TopicGroupSections
            groups={groups}
            fresh={fresh}
            idPrefix="connections"
            renderGroup={(g) => (
              <TopicGroupView
                key={g.id}
                group={g}
                colors={colors}
                tintTopicId={tints.get(g.id)}
                open={fold.isOpen(g.id)}
                onToggle={() => fold.toggle(g.id)}
                entries={g.items}
                entryKey={(r) => r.id}
                renderEntry={(r) => (
                  <ConnectionItem recommendation={r} onOpen={onOpen} onCopy={copy} />
                )}
              />
            )}
          />
        )}
      </div>
      {confirmingDelete && (
        <ConfirmDialog
          title={DELETE_EXAMPLES_TEXT}
          description={DELETE_EXAMPLES_CONFIRM}
          confirmLabel="지우기"
          pending={deleteExamples.isPending}
          onCancel={() => setConfirmingDelete(false)}
          onConfirm={() =>
            deleteExamples.mutate(undefined, {
              onSuccess: () => {
                setConfirmingDelete(false)
                toast('info', EXAMPLES_DELETED_TOAST)
              },
              onError: (e) => {
                setConfirmingDelete(false)
                toast('error', `예시 노트를 지우지 못했습니다. ${e.message}`)
              },
            })
          }
        />
      )}
    </div>
  )
}

/**
 * 묶음 아래의 항목 하나: 결론 두 줄까지와 두 노트 제목, 오른쪽에 "결론 복사"(새 결론 추천만).
 * 올리면 줄에 옅은 음영과 "결론 복사"가 보인다(마우스가 없는 기기와 키보드 초점에서는 늘 보인다)
 */
function ConnectionItem({
  recommendation: r,
  onOpen,
  onCopy,
}: {
  recommendation: OpenRecommendation
  onOpen: (recommendation: OpenRecommendation) => void
  onCopy: (recommendation: OpenRecommendation) => void
}) {
  const conclusionId = useId()
  return (
    <li className={styles.row}>
      <button type="button" className={styles.item} onClick={() => onOpen(r)}>
        <span className={styles.itemBody}>
          <span id={conclusionId} className={styles.conclusion}>
            {r.conclusion}
          </span>
          <span className={styles.notes}>
            <span className={styles.note}>
              <Icon name="note" className={styles.smallIcon} />
              <span className={styles.noteTitle}>{r.evidenceA.noteTitle}</span>
            </span>
            <Icon name="arrow-both" className={styles.smallIcon} />
            <span className="sr-only">{josaWa(r.evidenceA.noteTitle)} </span>
            <span className={styles.note}>
              <Icon name="note" className={styles.smallIcon} />
              <span className={styles.noteTitle}>{r.evidenceB.noteTitle}</span>
            </span>
          </span>
        </span>
      </button>
      {recommendationKind(r) === 'conclusion' && (
        <Button
          variant="ghost"
          className={styles.copy}
          aria-describedby={conclusionId}
          onClick={() => onCopy(r)}
        >
          {COPY_CONCLUSION_TEXT}
        </Button>
      )}
    </li>
  )
}
