import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import {
  finishNoteLinkSync,
  isApiError,
  sendNoteLinkSyncFiles,
  startNoteLinkSync,
  type NoteLink,
} from '../../api'
import { Banner } from '../../components/Banner'
import { Button } from '../../components/Button'
import { Icon } from '../../components/Icon'
import {
  afterNoteLinkSyncFinished,
  keys,
  useCreateNoteLink,
  useNoteLinks,
  useRequestAnalysisBatch,
} from '../../data/queries'
import { DisconnectLinkDialog } from '../account/DisconnectLinkDialog'
import importStyles from '../import/ImportDialog.module.css'
import styles from './FolderLinkDialog.module.css'
import {
  FOLDER_LINK_NOTICE,
  LINK_NAME_MAX,
  linkMeta,
  NOTE_LINK_LIMIT,
  retriedAnalysis,
  syncErrorMessage,
  type AnalysisOutcome,
} from './folderLinkText'
import {
  ANALYSIS_BATCH_MAX,
  canPickFolder,
  chunk,
  collectFolder,
  pickFolder,
  runFolderSync,
  SKIP_REASON_LABEL,
  type CollectedFolder,
  type FolderHandle,
  type FolderSyncApi,
  type SyncProgress,
  type SyncSummary,
} from './folderSync'

const syncApi: FolderSyncApi = {
  start: (linkId) => startNoteLinkSync(linkId),
  send: (linkId, syncId, files) => sendNoteLinkSyncFiles(linkId, syncId, files),
  finish: (linkId, syncId) => finishNoteLinkSync(linkId, syncId),
}

type Step =
  | { kind: 'home'; error: string | null }
  /** 다시 연결할 때 고른 폴더 이름이 연결 이름과 다르다 */
  | { kind: 'confirmName'; link: NoteLink; folder: FolderHandle }
  | { kind: 'running'; name: string; progress: SyncProgress | { phase: 'reading'; done: number } }
  | { kind: 'done'; name: string; summary: SyncSummary; analysis: AnalysisOutcome }

interface Props {
  onClose: () => void
  /** 폴더를 읽을 수 없는 브라우저에서 여러 파일 가져오기를 연다 */
  onOpenImport: () => void
}

/**
 * 폴더 연결 (docs #63, folder_link가 켜진 계정에만 입구가 있다). 폴더를 통째로 골라 노트로 읽어 오고,
 * 연결한 폴더를 다시 골라 바뀐 것만 반영한다. 끝나면 새로 들어오거나 바뀐 노트를 한꺼번에 분석에 맡긴다.
 * 렌더링되면 열리고 부모가 빼면 닫힌다. 진행 중에는 닫지 않는다
 */
export function FolderLinkDialog({ onClose, onOpenImport }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const [step, setStep] = useState<Step>({ kind: 'home', error: null })
  const running = step.kind === 'running'

  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
    return () => dialog?.close()
  }, [])

  return (
    <dialog
      ref={ref}
      className={`${importStyles.dialog} keep-all`}
      aria-labelledby="folder-link-title"
      onCancel={(e) => {
        e.preventDefault()
        if (!running) onClose()
      }}
    >
      <FolderLinkSteps
        step={step}
        setStep={setStep}
        onClose={onClose}
        onOpenImport={onOpenImport}
      />
    </dialog>
  )
}

function FolderLinkSteps({
  step,
  setStep,
  onClose,
  onOpenImport,
}: {
  step: Step
  setStep: (step: Step) => void
} & Props) {
  const qc = useQueryClient()
  const supported = canPickFolder()
  const links = useNoteLinks(supported)
  const createLink = useCreateNoteLink()
  const analysisBatch = useRequestAnalysisBatch()
  /** 연결 끊기 확인을 열어 둔 연결 */
  const [leaving, setLeaving] = useState<NoteLink | null>(null)

  async function requestAnalysis(noteIds: string[]): Promise<AnalysisOutcome> {
    if (noteIds.length === 0) return { kind: 'none' }
    let count = 0
    try {
      for (const ids of chunk(noteIds, ANALYSIS_BATCH_MAX)) {
        count += (await analysisBatch.mutateAsync(ids)).accepted
      }
      return { kind: 'accepted', count, requested: noteIds.length }
    } catch (e) {
      if (isApiError(e, 'AI_UNAVAILABLE')) return { kind: 'unavailable' }
      return { kind: 'failed', message: e instanceof Error ? e.message : '' }
    }
  }

  /** 고른 폴더를 읽고 연결(없으면 만들고)한 뒤 끝까지 동기화한다 */
  async function sync(folder: FolderHandle, existing: NoteLink | null) {
    const name = existing?.name ?? (folder.name.trim().slice(0, LINK_NAME_MAX) || '폴더')
    setStep({ kind: 'running', name, progress: { phase: 'reading', done: 0 } })
    let collected: CollectedFolder
    try {
      collected = await collectFolder(folder, {
        onFile: (done) => setStep({ kind: 'running', name, progress: { phase: 'reading', done } }),
      })
    } catch {
      setStep({ kind: 'home', error: '폴더를 읽지 못했습니다. 다시 골라 주세요.' })
      return
    }
    if (collected.files.length === 0) {
      setStep({
        kind: 'home',
        error: '이 폴더에서 .md·.markdown·.txt 파일을 찾지 못해 연결하지 않았습니다.',
      })
      return
    }
    // 중간에 멈췄거나 끝내지 않았어도 그때까지 반영한 노트는 남는다. 목록을 다시 받는다
    const refetch = () => {
      void qc.invalidateQueries({ queryKey: keys.noteLinks })
      void qc.invalidateQueries({ queryKey: keys.noteLists })
      void qc.invalidateQueries({ queryKey: keys.topics })
    }
    let linkId = existing?.id
    try {
      if (!linkId) linkId = (await createLink.mutateAsync({ kind: 'folder', name })).id
      const summary = await runFolderSync(syncApi, linkId, collected, (progress) =>
        setStep({ kind: 'running', name, progress }),
      )
      if (summary.link) afterNoteLinkSyncFinished(qc, summary.link)
      else refetch()
      const analysis = await requestAnalysis(summary.analyzeNoteIds)
      setStep({ kind: 'done', name, summary, analysis })
    } catch (e) {
      refetch()
      setStep({ kind: 'home', error: syncErrorMessage(e) })
    }
  }

  async function choose(existing: NoteLink | null) {
    let folder: FolderHandle | null
    try {
      folder = await pickFolder()
    } catch {
      setStep({ kind: 'home', error: '폴더를 열지 못했습니다. 다시 골라 주세요.' })
      return
    }
    if (!folder) return
    if (existing && folder.name.normalize('NFC') !== existing.name.normalize('NFC')) {
      setStep({ kind: 'confirmName', link: existing, folder })
      return
    }
    await sync(folder, existing)
  }

  if (step.kind === 'running') return <RunningStep name={step.name} progress={step.progress} />
  if (step.kind === 'done')
    return (
      <ResultStep
        name={step.name}
        summary={step.summary}
        analysis={step.analysis}
        onDone={onClose}
        retrying={analysisBatch.isPending}
        onRetryAnalysis={() =>
          void requestAnalysis(step.summary.analyzeNoteIds).then((again) =>
            setStep({ ...step, analysis: retriedAnalysis(step.analysis, again) }),
          )
        }
      />
    )
  if (step.kind === 'confirmName') {
    return (
      <>
        <h2 id="folder-link-title" className={importStyles.title}>
          다른 폴더를 고른 것 같습니다
        </h2>
        <p className={importStyles.description}>
          고른 폴더 &apos;{step.folder.name}&apos;의 이름이 연결 &apos;{step.link.name}&apos;과
          다릅니다. 다른 폴더라면 지금 연결의 노트는 모두 바깥에서 사라진 것으로 표시됩니다.
        </p>
        <div className={importStyles.actions}>
          <Button variant="ghost" onClick={() => setStep({ kind: 'home', error: null })}>
            취소
          </Button>
          <Button onClick={() => void sync(step.folder, step.link)}>이 폴더로 다시 연결</Button>
        </div>
      </>
    )
  }

  const list = links.data ?? []
  const full = list.length >= NOTE_LINK_LIMIT
  return (
    <>
      <h2 id="folder-link-title" className={importStyles.title}>
        폴더 연결
      </h2>
      <p className={importStyles.description}>
        노트를 쓰던 폴더를 통째로 골라 노트로 읽어 옵니다. 하위 폴더는 주제가 됩니다.
      </p>

      <section className={styles.notice} aria-label="연결하기 전에">
        <ul className={styles.noticeList}>
          {FOLDER_LINK_NOTICE.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </section>

      {step.error && <Banner kind="alert" title="연결하지 못했습니다" description={step.error} />}

      {!supported ? (
        <Banner
          kind="info"
          title="이 브라우저는 폴더를 읽을 수 없습니다"
          description="Chrome이나 Edge에서 열면 폴더를 연결할 수 있습니다. 지금은 여러 파일 가져오기로 노트를 넣을 수 있습니다."
          action={
            <Button variant="secondary" onClick={onOpenImport}>
              파일 가져오기
            </Button>
          }
        />
      ) : (
        list.length > 0 && (
          <section className={importStyles.section}>
            <h3 className={importStyles.sectionLabel}>연결한 폴더 {list.length}개</h3>
            <ul className={importStyles.fileList}>
              {list.map((link) => (
                <li key={link.id} className={importStyles.fileRow}>
                  <Icon name="topic" />
                  <div className={importStyles.fileText}>
                    <span className={importStyles.fileName}>{link.name}</span>
                    <span className={importStyles.fileMeta}>{linkMeta(link)}</span>
                  </div>
                  <Button variant="ghost" onClick={() => setLeaving(link)}>
                    연결 끊기
                  </Button>
                  <Button variant="secondary" onClick={() => void choose(link)}>
                    다시 연결
                  </Button>
                </li>
              ))}
            </ul>
            <p className={importStyles.caption}>
              다시 연결할 때 같은 폴더를 고르면 바뀐 파일만 반영합니다.
            </p>
          </section>
        )
      )}

      <div className={importStyles.actions}>
        <Button variant="ghost" onClick={onClose}>
          닫기
        </Button>
        {supported && (
          <Button
            disabled={full || links.isPending}
            title={full ? `폴더는 ${NOTE_LINK_LIMIT}개까지 연결할 수 있습니다.` : undefined}
            onClick={() => void choose(null)}
          >
            폴더 고르기
          </Button>
        )}
      </div>
      {leaving && <DisconnectLinkDialog link={leaving} onClose={() => setLeaving(null)} />}
    </>
  )
}

const PHASE_LABEL: Record<SyncProgress['phase'] | 'reading', string> = {
  reading: '폴더를 읽는 중',
  listing: '파일 목록을 보내는 중',
  sending: '바뀐 노트를 보내는 중',
  finishing: '마무리하는 중',
}

function RunningStep({
  name,
  progress,
}: {
  name: string
  progress: Extract<Step, { kind: 'running' }>['progress']
}) {
  const total = 'total' in progress ? progress.total : 0
  const counted =
    total > 0
      ? ` (${progress.done}/${total})`
      : progress.phase === 'reading'
        ? ` (${progress.done}개)`
        : ''
  return (
    <>
      <h2 id="folder-link-title" className={importStyles.title}>
        &apos;{name}&apos; 연결 중…
      </h2>
      <p className={importStyles.description} role="status">
        {PHASE_LABEL[progress.phase]}
        {counted}
      </p>
      {total > 0 && (
        <div
          className={importStyles.progress}
          role="progressbar"
          aria-label="폴더 연결 진행"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={progress.done}
        >
          <div
            className={importStyles.progressFill}
            style={{ transform: `scaleX(${progress.done / total})` }}
          />
        </div>
      )}
      <p className={importStyles.caption}>끝날 때까지 창을 열어 두세요.</p>
    </>
  )
}

function analysisLine(analysis: AnalysisOutcome): string | null {
  switch (analysis.kind) {
    case 'none':
      return null
    case 'accepted':
      if (analysis.count < analysis.requested)
        return `노트 ${analysis.requested}개 가운데 ${analysis.count}개만 분석에 맡겼습니다. 기다리는 분석이 많아 나머지는 맡기지 못했습니다. 앞의 분석이 끝난 뒤 다시 맡겨 주세요.`
      return analysis.count > 0
        ? `노트 ${analysis.count}개를 분석에 맡겼습니다. 끝나면 찾은 연결이 추천으로 옵니다.`
        : '분석할 새 노트가 없습니다.'
    case 'unavailable':
      return '지금은 분석을 쓸 수 없어 맡기지 못했습니다. 노트는 들어왔습니다.'
    case 'failed':
      return `분석을 맡기지 못했습니다. ${analysis.message}`.trim()
  }
}

/** 결과 요약: 새로 들어온 것, 바뀐 것, 넘긴 것과 이유, 사라진 것 */
export function ResultStep({
  name,
  summary,
  analysis,
  onDone,
  retrying = false,
  onRetryAnalysis,
}: {
  name: string
  summary: SyncSummary
  analysis: AnalysisOutcome
  onDone: () => void
  /** 나머지를 다시 맡기는 중 */
  retrying?: boolean
  /** 대기 상한 때문에 일부만 맡겼을 때 같은 노트를 다시 보낸다 (이미 기다리는 노트는 서버가 넘긴다) */
  onRetryAnalysis?: () => void
}) {
  const counts: [string, number][] = [
    ['새로 들어온 노트', summary.created.length],
    ['바뀐 노트', summary.updated.length],
    ['그대로인 노트', summary.unchangedCount],
    ['넘긴 파일', summary.skipped.length],
  ]
  if (summary.missingCount !== null) counts.push(['바깥에서 사라진 노트', summary.missingCount])
  const line = analysisLine(analysis)
  const partial = analysis.kind === 'accepted' && analysis.count < analysis.requested
  const tooDeep = summary.skipped.filter((s) => s.reason === 'too_deep').length
  const unstorable = summary.skipped.filter((s) => s.reason === 'unsupported_type').length
  return (
    <>
      <h2 id="folder-link-title" className={importStyles.title}>
        {summary.link
          ? `'${summary.link.name}' 연결을 마쳤습니다`
          : `'${name}'의 노트를 반영했습니다`}
      </h2>
      <dl className={styles.counts}>
        {counts.map(([label, n]) => (
          <div key={label} className={styles.count}>
            <dt>{label}</dt>
            <dd>{n}개</dd>
          </div>
        ))}
      </dl>
      {line && <p className={importStyles.description}>{line}</p>}
      {summary.tooLongToAnalyze.length > 0 && (
        <p className={importStyles.caption}>
          {summary.tooLongToAnalyze.length}개는 너무 길어 노트로만 들어오고 분석하지 않습니다.
        </p>
      )}
      {summary.unreadCount > 0 && (
        <p className={importStyles.description}>
          읽지 못한 파일 {summary.unreadCount}개가 있어 동기화를 끝내지 않았습니다. 바깥에서 사라진
          노트는 이번에 확인하지 않았습니다. 파일을 닫거나 권한을 확인한 뒤 다시 연결해 주세요.
        </p>
      )}
      {summary.missingCount !== null && summary.missingCount > 0 && (
        <p className={importStyles.caption}>
          사라진 노트는 지우지 않고 표시만 해 둡니다. 노트와 분석 결과는 그대로입니다.
        </p>
      )}
      {tooDeep > 0 && (
        <p className={importStyles.caption}>
          폴더가 너무 깊은 파일 {tooDeep}개는 받지 않았습니다. 그 파일이 든 하위 폴더를 따로
          연결하면 들어옵니다.
        </p>
      )}
      {unstorable > 0 && (
        <p className={importStyles.caption}>
          본문에 저장할 수 없는 글자가 있는 파일 {unstorable}개는 넘겼습니다. UTF-8로 다시 저장한 뒤
          다시 연결하면 들어옵니다.
        </p>
      )}
      {summary.ignoredCount > 0 && (
        <p className={importStyles.caption}>
          형식이 맞지 않는 파일 {summary.ignoredCount}개는 읽지 않았습니다.
        </p>
      )}
      {summary.skipped.length > 0 && (
        <section className={importStyles.section}>
          <h3 className={importStyles.sectionLabel}>넘긴 파일</h3>
          <ul className={importStyles.fileList}>
            {summary.skipped.map((s) => (
              <li key={s.path} className={importStyles.fileRow} data-tone="excluded">
                <Icon name="alert" />
                <div className={importStyles.fileText}>
                  <span className={importStyles.fileName}>{s.path}</span>
                  <span className={importStyles.fileMeta}>{SKIP_REASON_LABEL[s.reason]}</span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className={importStyles.actions}>
        {partial && onRetryAnalysis && (
          <Button variant="secondary" disabled={retrying} onClick={onRetryAnalysis}>
            나머지 다시 맡기기
          </Button>
        )}
        <Button onClick={onDone} autoFocus>
          확인
        </Button>
      </div>
    </>
  )
}
