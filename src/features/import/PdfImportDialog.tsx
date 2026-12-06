import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, type DragEvent, type Ref } from 'react'
import {
  cancelConversion,
  deleteSourceFile,
  isApiError,
  isConvertHandwritingEnabled,
  type ConversionPage,
  type ConversionProgress,
  type ConversionResult,
} from '../../api'
import { Banner } from '../../components/Banner'
import { Button, IconButton } from '../../components/Button'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { FieldError } from '../../components/FieldError'
import { Icon, type IconName } from '../../components/Icon'
import { TopicSelect } from '../../components/TopicSelect'
import {
  keys,
  useConfirmConversion,
  useConversion,
  useConversionResult,
  useConversionUsage,
  useFeatures,
  useFetchTitlesIn,
  useRecommendTrigger,
  useSourceFile,
  useStartConversionFromFile,
  useTopics,
} from '../../data/queries'
import { topicPathName } from '../../lib/topicTree'
import { formatSize } from './markdownImport'
import styles from './ImportDialog.module.css'
import pdfStyles from './PdfImportDialog.module.css'
import {
  checkPdfNoteInput,
  closeConfirmation,
  confirmOutcomeUnknown,
  countUnknownMarks,
  createNoteFromConversion,
  groupPages,
  groupUnknownRegions,
  handwritingExhausted,
  handwritingOffer,
  isPdfSource,
  isSideBySideReview,
  HANDWRITING_REVIEW_LINE,
  HANDWRITING_REVIEW_TITLE,
  nextUnknownMark,
  pagerKeyTarget,
  pagerLabel,
  sourcePageCount,
  sourcePageUrl,
  SOURCE_UNAVAILABLE_LINE,
  stepPage,
  UNKNOWN_MARK,
  unknownRegionsLabel,
  pdfViewerMode,
  type PdfViewerMode,
  type UnknownRegionGroup,
  isHandwritingGone,
  pageLimitHit,
  pageLimitSummary,
  pageResetLine,
  pageProblemNotice,
  pageRange,
  pageRunLabel,
  pageSummary,
  pdfConfirmError,
  pdfFileProblem,
  pdfPhase,
  pdfProgressLine,
  pdfTitle,
  pdfUnsupportedLine,
  pdfUploadErrorMessage,
  remainingPagesLine,
  retryPdfCheck,
  PDF_ACCEPT,
  PDF_LIMIT_LINE,
  PDF_SEND_NOTICE,
  PDF_TEXT_MAX,
  textLength,
  type ConfirmSent,
  type HandwritingOffer,
  type PageLimitHit,
  type PdfDone,
  type PdfFailure,
  type PdfPhase,
} from './pdfImport'

interface Props {
  /** 노트를 넣을 주제 기본값 (지금 열린 노트의 주제). null이면 미분류 */
  defaultTopicId: string | null
  onClose: () => void
  /** 만든 노트를 연다 */
  onOpenNote: (noteId: string) => void
}

interface Picked {
  file: File
  /** 올릴 수 없는 이유. 없으면 올릴 수 있다 */
  problem: string | null
  /** 여러 개를 골라 첫 파일만 남겼다 */
  trimmed: boolean
}

/**
 * PDF 가져오기 (docs #63, Features.conversionEnabled가 켜진 서버에서만 입구가 있다).
 * PDF 고르기 → 원본 올리기 → 변환 진행 → 뽑은 글 확인(쪽 상태, 고치기) → 노트 만들기.
 * 렌더링되면 열리고 부모가 빼면 닫힌다. 올리는 중과 노트를 만드는 중에는 닫지 않고, 확정하지 않고 닫으면 변환을 멈추고 올린 원본을 지운다
 */
export function PdfImportDialog({ defaultTopicId, onClose, onOpenNote }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const qc = useQueryClient()
  const start = useStartConversionFromFile()
  const [picked, setPicked] = useState<Picked | null>(null)
  const [uploadError, setUploadError] = useState<string | null>(null)
  // 필기 여부 (필기 변환이 켜진 계정에서만 묻는다). 처음 답은 "없음"
  const features = useFeatures()
  const usage = useConversionUsage()
  const offer = handwritingOffer(isConvertHandwritingEnabled(features.data), usage.data)
  const [handwrittenAnswer, setHandwrittenAnswer] = useState(false)
  /** 쪽 수 한도로 거절당한 파일: 올리기 전에 알려 준다 (한도가 다시 채워지거나 답·파일을 바꾸면 사라진다) */
  const [limitHit, setLimitHit] = useState<PageLimitHit | null>(null)
  const handwritten = offer !== null && handwrittenAnswer
  const [conversionId, setConversionId] = useState<string | null>(null)
  const [fileId, setFileId] = useState<string | null>(null)
  const [done, setDone] = useState<PdfDone | null>(null)
  /** 노트를 만드는 요청이 가는 중 */
  const [confirming, setConfirming] = useState(false)
  /** 노트가 이미 만들어졌을 수 있다(확정이 충돌로 거절되었다). 원본을 지우지 않는다 */
  const [maybeCreated, setMaybeCreated] = useState(false)
  const job = useConversion(conversionId)
  const result = useConversionResult(conversionId, job.data)
  const phase = pdfPhase({
    uploading: start.isPending,
    uploadError,
    handwritingOffered: offer !== null,
    conversionId,
    job: { data: job.data, error: job.error, failures: job.failureCount },
    result: { data: result.data, error: result.error },
    done,
  })

  /** 필기 변환 작업이 도는 중이거나 확인 단계면 닫기 전에 한 번 묻는다 (글자 층 작업은 묻지 않는다) */
  const handwrittenJob =
    conversionId !== null && (job.data ? job.data.handwritten === true : handwritten)
  const closeAsk = closeConfirmation(phase.kind, handwrittenJob)
  const [asking, setAskingState] = useState(false)
  /** 확인 창을 띄울 때마다 올린다 (브라우저가 닫아 버린 확인 창도 새로 열린다) */
  const [askKey, setAskKey] = useState(0)
  /** 같은 키 입력 안에서 확인 창이 열려 있었는지·방금 닫혔는지 (다시 렌더하기 전에 읽는다) */
  const askingNow = useRef(false)
  /** 확인 창을 방금(같은 키 입력 안에서) 거뒀다. 다음 작업에서 풀린다 */
  const justDismissed = useRef(false)
  /** 마지막 Esc가 무엇을 했는지 (브라우저가 그 Esc로 창을 닫아 버렸을 때 이어서 처리한다) */
  const lastEscape = useRef<{ asked: boolean; at: number } | null>(null)
  function setAsking(value: boolean) {
    if (!value && askingNow.current) {
      justDismissed.current = true
      setTimeout(() => (justDismissed.current = false))
    }
    askingNow.current = value
    setAskingState(value)
  }

  /**
   * 가져오기 창의 Esc. 확인 창이 떠 있으면(Chrome은 확인 창과 이 창을 한 묶음으로 보고 둘 다에 cancel을 보낸다. 확인 창이 먼저 받는다)
   * 그 Esc는 확인을 거두려던 것이다. 아니면 닫기 절차를 밟는다(필기 작업이면 확인을 띄운다)
   */
  function onEscape(now: number) {
    // 단계가 바뀌어 확인 창이 사라졌으면(closeAsk가 없다) 떠 있지 않은 것으로 본다
    if ((askingNow.current && closeAsk) || justDismissed.current) {
      setAsking(false)
      lastEscape.current = { asked: false, at: now }
      return
    }
    close()
    lastEscape.current = { asked: askingNow.current, at: now }
  }

  /**
   * Chrome은 사용자 활성화 없이 Esc가 거듭되면 cancel을 막아도 모달을 닫는다(close 이벤트는 늦게 올 수 있다).
   * 사용자가 닫기로 한 것이 아니므로 창을 다시 열고, 그 Esc가 띄운 확인 창은 맨 위로 다시 올린다.
   * cancel 없이 닫혔으면 Esc 한 번으로 보고 같은 절차를 밟는다
   */
  function onForcedClose(now: number) {
    const dialog = ref.current
    if (leaving.current || !dialog || dialog.open) return
    dialog.showModal()
    const escape = lastEscape.current
    lastEscape.current = null
    if (escape && now - escape.at < 1500) {
      if (escape.asked) setAskKey((k) => k + 1)
      return
    }
    if (askingNow.current && closeAsk) setAsking(false)
    else close()
  }
  /** 부모가 창을 빼는 중이다 (그때의 close 이벤트는 사용자가 닫은 것이 아니다) */
  const leaving = useRef(false)

  useEffect(() => {
    const dialog = ref.current
    leaving.current = false
    if (dialog && !dialog.open) dialog.showModal()
    return () => {
      leaving.current = true
      dialog?.close()
    }
  }, [])

  /** 확정하지 않은 변환을 멈추고 올린 원본을 지운다 (실패해도 알리지 않는다. 서버가 7일 뒤 정리한다) */
  function release() {
    if (done || !fileId || maybeCreated) return
    const running = job.data?.status === 'queued' || job.data?.status === 'running'
    const stop = running && conversionId ? cancelConversion(conversionId) : Promise.resolve()
    void stop
      .catch(() => {})
      .then(() => {
        // 멈춘 작업이 잡아 둔 쪽 수가 돌아온다: 취소가 끝난 뒤 남은 쪽 수를 다시 받는다
        if (running && handwrittenJob) void qc.invalidateQueries({ queryKey: keys.conversionUsage })
        return deleteSourceFile(fileId).catch(() => {})
      })
  }

  function close(confirmed = false) {
    if (start.isPending || confirming) return
    if (closeAsk && !confirmed) {
      setAskKey((k) => k + 1)
      setAsking(true)
      return
    }
    setAsking(false)
    release()
    onClose()
  }

  function restart() {
    release()
    start.reset()
    setPicked(null)
    setUploadError(null)
    setConversionId(null)
    setFileId(null)
    setMaybeCreated(false)
    setHandwrittenAnswer(false)
    setLimitHit(null)
  }

  function pick(list: FileList | File[]) {
    const [file] = list
    if (!file) return
    setPicked({ file, problem: pdfFileProblem(file), trimmed: list.length > 1 })
    setUploadError(null)
    setLimitHit(null)
  }

  function begin() {
    if (!picked || picked.problem || start.isPending || handwritingExhausted(offer, handwritten))
      return
    setUploadError(null)
    setLimitHit(null)
    start.mutate(
      {
        file: picked.file,
        filename: picked.file.name,
        idempotencyKey: crypto.randomUUID(),
        // true일 때만 보낸다 (없음이면 필드를 넣지 않는다)
        ...(handwritten && { handwritten: true }),
      },
      {
        onSuccess: ({ receipt, job: started }) => {
          qc.setQueryData(keys.conversion(started.id), started)
          setFileId(receipt.fileId)
          setConversionId(started.id)
        },
        onError: (e) => {
          const hit = handwritten ? pageLimitHit(e) : null
          if (hit) {
            setLimitHit(hit)
            return
          }
          setUploadError(pdfUploadErrorMessage(e, handwritten))
          // 필기 변환이 그 사이 꺼졌다: 질문을 거두도록 플래그를 다시 받는다
          if (handwritten && isHandwritingGone(e))
            void qc.invalidateQueries({ queryKey: keys.features })
        },
      },
    )
  }

  return (
    <>
      <dialog
        ref={ref}
        className={isSideBySideReview(phase) ? `${styles.dialog} ${pdfStyles.wide}` : styles.dialog}
        aria-labelledby="pdf-import-title"
        onCancel={(e) => {
          e.preventDefault()
          onEscape(e.timeStamp)
        }}
        onClose={(e) => onForcedClose(e.timeStamp)}
      >
        <PdfImportView
          phase={phase}
          picked={picked}
          fileName={picked?.file.name ?? ''}
          conversionId={conversionId}
          fileId={fileId}
          defaultTopicId={defaultTopicId}
          handwriting={
            offer && {
              offer,
              handwritten,
              onChange: (value) => {
                setHandwrittenAnswer(value)
                setLimitHit(null)
                setUploadError(null)
              },
              limit: limitHit,
            }
          }
          onPick={pick}
          onClearPick={() => {
            setPicked(null)
            setUploadError(null)
            setLimitHit(null)
          }}
          onBegin={begin}
          onClose={() => close()}
          onRestart={restart}
          onRetryStatus={() => retryPdfCheck({ job, result })}
          onCreated={setDone}
          onConfirmingChange={setConfirming}
          onMaybeCreated={() => setMaybeCreated(true)}
          onOpenNote={(noteId) => {
            onOpenNote(noteId)
            onClose()
          }}
        />
      </dialog>
      {/* React 트리에서 가져오기 창 밖에 둔다: 확인 창의 Esc가 가져오기 창의 onCancel로 번지지 않게 */}
      {asking && closeAsk && (
        <ConfirmDialog
          key={askKey}
          title={closeAsk.title}
          description={closeAsk.description}
          confirmLabel={closeAsk.confirmLabel}
          cancelLabel={closeAsk.cancelLabel}
          onCancel={() => setAsking(false)}
          onConfirm={() => close(true)}
        />
      )}
    </>
  )
}

/** 필기 여부 질문 (고르기 단계). 없으면(필기 변환이 꺼진 계정 등) 질문과 안내가 나오지 않는다 */
export interface HandwritingAsk {
  offer: HandwritingOffer
  /** 지금 답: true면 "있음" */
  handwritten: boolean
  onChange: (handwritten: boolean) => void
  /** 쪽 수 한도로 거절당한 파일이 있다 */
  limit: PageLimitHit | null
}

interface ViewProps {
  phase: PdfPhase
  picked: Picked | null
  fileName: string
  conversionId: string | null
  /** 올린 원본 파일의 id (확인 단계가 원본 쪽을 받을 때 쓴다). 올리기 전에는 null */
  fileId?: string | null
  defaultTopicId: string | null
  handwriting?: HandwritingAsk | null
  onPick: (files: FileList | File[]) => void
  onClearPick: () => void
  onBegin: () => void
  onClose: () => void
  onRestart: () => void
  onRetryStatus: () => void
  onCreated: (done: PdfDone) => void
  /** 노트를 만드는 요청이 가는 중인지 (가는 동안 창을 닫지 않는다) */
  onConfirmingChange: (confirming: boolean) => void
  /** 노트가 이미 만들어졌을 수 있다는 것을 알린다 */
  onMaybeCreated: () => void
  onOpenNote: (noteId: string) => void
}

/** 단계마다의 화면. 상태를 갖지 않는다 */
export function PdfImportView(props: ViewProps) {
  const { phase } = props
  switch (phase.kind) {
    case 'pick':
      return <PickStep {...props} error={phase.error} />
    case 'uploading':
      return <WorkingStep stage="uploading" onClose={props.onClose} />
    case 'converting':
      return <WorkingStep stage={phase.status} progress={phase.progress} onClose={props.onClose} />
    case 'loadingResult':
      return <WorkingStep stage="result" onClose={props.onClose} />
    case 'failed':
      return (
        <FailedStep failure={phase.failure} onClose={props.onClose} onRestart={props.onRestart} />
      )
    case 'pollError':
      return (
        <ErrorStep
          message={phase.message}
          onClose={props.onClose}
          onRestart={props.onRestart}
          onRetry={props.conversionId ? props.onRetryStatus : undefined}
        />
      )
    case 'review':
      return (
        <ReviewStep
          result={phase.result}
          conversionId={props.conversionId ?? phase.result.conversionId}
          fileId={props.fileId ?? null}
          handwritten={phase.handwritten === true}
          fileName={props.fileName}
          defaultTopicId={props.defaultTopicId}
          onClose={props.onClose}
          onCreated={props.onCreated}
          onConfirmingChange={props.onConfirmingChange}
          onMaybeCreated={props.onMaybeCreated}
        />
      )
    case 'done':
      return <DoneStep done={phase} onClose={props.onClose} onOpenNote={props.onOpenNote} />
  }
}

/** PDF 고르기 */
export function PickStep({
  picked,
  error,
  handwriting,
  onPick,
  onClearPick,
  onBegin,
  onClose,
}: Pick<ViewProps, 'picked' | 'handwriting' | 'onPick' | 'onClearPick' | 'onBegin' | 'onClose'> & {
  error: string | null
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)

  function onDrop(e: DragEvent) {
    e.preventDefault()
    setDragging(false)
    onPick(e.dataTransfer.files)
  }

  const content = (
    <>
      <p className={styles.description}>
        글자가 들어 있는 PDF에서 쪽마다 글을 뽑아 노트로 만듭니다. 슬라이드나 교재에 알맞습니다.
      </p>

      <input
        ref={inputRef}
        type="file"
        accept={PDF_ACCEPT}
        hidden
        onChange={(e) => {
          if (e.target.files) onPick(e.target.files)
          e.target.value = ''
        }}
      />
      <div
        className={styles.dropZone}
        data-dragging={dragging || undefined}
        onDragOver={(e) => {
          e.preventDefault()
          setDragging(true)
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false)
        }}
        onDrop={onDrop}
      >
        <Icon name="import" />
        <span>PDF를 여기에 끌어 놓거나</span>
        <Button variant="secondary" onClick={() => inputRef.current?.click()}>
          PDF 선택
        </Button>
        <span className={styles.caption}>{PDF_LIMIT_LINE}</span>
      </div>
      <p className={styles.caption}>{pdfUnsupportedLine(!!handwriting)}</p>

      {picked && (
        <ul className={handwriting ? `${styles.fileList} ${pdfStyles.keepSize}` : styles.fileList}>
          <li className={styles.fileRow} data-tone={picked.problem ? 'excluded' : undefined}>
            <Icon name={picked.problem ? 'alert' : 'note'} />
            <div className={styles.fileText}>
              <span className={styles.fileName}>{picked.file.name}</span>
              <span className={styles.fileMeta}>
                {picked.problem ?? formatSize(picked.file.size)}
              </span>
            </div>
            <IconButton icon="close" label={`${picked.file.name} 빼기`} onClick={onClearPick} />
          </li>
        </ul>
      )}
      {picked?.trimmed && (
        <p className={styles.caption}>한 번에 하나만 올릴 수 있어 첫 파일만 골랐습니다.</p>
      )}
      {handwriting && <HandwritingQuestion {...handwriting} />}
      {error && <Banner kind="alert" title="올리지 못했습니다" description={error} />}
      <p className={styles.caption}>{PDF_SEND_NOTICE}</p>
    </>
  )

  return (
    <>
      <h2 id="pdf-import-title" className={styles.title}>
        PDF에서 노트 만들기
      </h2>
      {/* 필기 질문과 안내가 붙으면 창 높이를 넘을 수 있다: 이 영역만 스크롤하고 버튼 줄은 늘 보인다 */}
      {handwriting ? <div className={pdfStyles.body}>{content}</div> : content}

      <div className={styles.actions}>
        <Button variant="ghost" onClick={onClose}>
          취소
        </Button>
        <Button
          disabled={
            !picked ||
            picked.problem !== null ||
            (!!handwriting && handwritingExhausted(handwriting.offer, handwriting.handwritten))
          }
          onClick={onBegin}
        >
          글 뽑기
        </Button>
      </div>
    </>
  )
}

const HANDWRITING_CHOICES = [
  {
    value: false,
    label: '없음',
    detail: '글자 층에서 글을 뽑고 밖으로 전송하지 않습니다.',
  },
  { value: true, label: '있음', detail: '모든 쪽을 이미지로 읽어 옮깁니다.' },
] as const

/**
 * "손으로 쓴 내용이 있나요?" (docs #73). 처음 답은 "없음"이다. "있음"이면 파일을 올리기 전에 쪽 이미지가 외부 회사로 전송된다는 것과
 * 이번 달 남은 쪽 수(한도가 있을 때)를 보인다
 */
function HandwritingQuestion({ offer, handwritten, onChange, limit }: HandwritingAsk) {
  const remaining = remainingPagesLine(offer)
  const radios = useRef<(HTMLButtonElement | null)[]>([])
  return (
    // 이름은 라디오 묶음에만 붙인다 (상자와 묶음이 같은 이름을 두 번 읽히지 않게)
    <section className={`${styles.section} ${pdfStyles.ask}`}>
      <h3 id="pdf-handwriting-label" className={pdfStyles.question}>
        손으로 쓴 내용이 있나요?
      </h3>
      <ul
        role="radiogroup"
        aria-labelledby="pdf-handwriting-label"
        className={pdfStyles.choices}
        // 라디오 묶음의 키보드: 고른 답만 탭 순서에 있고 화살표로 다른 답을 고른다
        onKeyDown={(e) => {
          if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
          e.preventDefault()
          const next = HANDWRITING_CHOICES.findIndex((c) => c.value !== handwritten)
          onChange(HANDWRITING_CHOICES[next].value)
          radios.current[next]?.focus()
        }}
      >
        {HANDWRITING_CHOICES.map((choice, i) => (
          <li key={choice.label} role="none">
            <button
              ref={(el) => {
                radios.current[i] = el
              }}
              type="button"
              role="radio"
              aria-checked={handwritten === choice.value}
              tabIndex={handwritten === choice.value ? 0 : -1}
              className={pdfStyles.choice}
              onClick={() => onChange(choice.value)}
            >
              {handwritten === choice.value ? (
                <Icon name="check" />
              ) : (
                <span aria-hidden className={pdfStyles.choiceEmpty} />
              )}
              <span className={pdfStyles.choiceText}>
                {choice.label}
                <span className={pdfStyles.choiceDetail}>{choice.detail}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {handwritten && (
        <>
          <Banner
            kind="info"
            title="쪽 이미지가 외부 회사로 전송됩니다"
            description={`전송받는 회사는 ${offer.provider}입니다. 올린 원본은 서버에 보관되고, 노트를 만들지 않고 닫으면 지워집니다.`}
          />
          {limit ? (
            <Banner
              kind="alert"
              title={pageLimitSummary(limit)}
              description={pageResetLine(limit) ?? '다음 달에 다시 시도해 주세요.'}
            />
          ) : (
            remaining && <p className={styles.caption}>{remaining}</p>
          )}
        </>
      )}
    </section>
  )
}

type Stage = 'uploading' | 'queued' | 'running' | 'result'

const STAGE_TITLE: Record<Stage, string> = {
  uploading: '원본을 올리는 중…',
  queued: '변환을 기다리는 중…',
  running: '글을 뽑는 중…',
  result: '뽑은 글을 불러오는 중…',
}

/** 올리기와 글 뽑기의 진행. 두 줄에 완료·진행 중·대기를 아이콘과 글자로 보인다 */
export function WorkingStep({
  stage,
  progress,
  onClose,
}: {
  stage: Stage
  /** 필기 변환 작업의 쪽 단위 진행. 글자 층 작업에는 없다 */
  progress?: ConversionProgress
  onClose: () => void
}) {
  const progressLine = stage === 'running' ? pdfProgressLine(progress) : null
  const rows: { label: string; icon: IconName; meta: string; spin?: boolean; pending?: boolean }[] =
    [
      stage === 'uploading'
        ? { label: '원본 올리기', icon: 'loader', meta: '올리는 중', spin: true }
        : { label: '원본 올리기', icon: 'check', meta: '완료' },
      stage === 'uploading'
        ? { label: '글 뽑기', icon: 'clock', meta: '대기', pending: true }
        : stage === 'queued'
          ? { label: '글 뽑기', icon: 'clock', meta: '순서를 기다리는 중', pending: true }
          : stage === 'running'
            ? { label: '글 뽑기', icon: 'loader', meta: progressLine ?? '뽑는 중', spin: true }
            : { label: '글 뽑기', icon: 'check', meta: '완료' },
    ]
  return (
    <>
      <h2 id="pdf-import-title" className={styles.title}>
        {STAGE_TITLE[stage]}
      </h2>
      {progressLine && progress && (
        <div
          className={styles.progress}
          role="progressbar"
          aria-label="필기 변환 진행"
          aria-valuemin={0}
          aria-valuemax={progress.totalPages}
          aria-valuenow={Math.min(progress.finishedPages, progress.totalPages)}
        >
          <div
            className={styles.progressFill}
            style={{
              transform: `scaleX(${Math.min(progress.finishedPages, progress.totalPages) / progress.totalPages})`,
            }}
          />
        </div>
      )}
      <ul className={styles.fileList} role="status" aria-label="PDF 가져오기 진행">
        {rows.map((r) => (
          <li
            key={r.label}
            className={styles.fileRow}
            data-tone={r.pending ? 'pending' : undefined}
          >
            <Icon name={r.icon} className={r.spin ? styles.spin : undefined} />
            <div className={styles.fileText}>
              <span className={styles.fileName}>{r.label}</span>
              <span className={styles.fileMeta}>{r.meta}</span>
            </div>
          </li>
        ))}
      </ul>
      <p className={styles.caption}>창을 닫으면 변환을 멈추고 올린 파일을 지웁니다.</p>
      <div className={styles.actions}>
        <Button variant="ghost" onClick={onClose} disabled={stage === 'uploading'}>
          취소
        </Button>
      </div>
    </>
  )
}

/** 변환이 실패하거나 취소되었다 */
export function FailedStep({
  failure,
  onClose,
  onRestart,
}: {
  failure: PdfFailure
  onClose: () => void
  onRestart: () => void
}) {
  return (
    <>
      <h2 id="pdf-import-title" className={styles.title}>
        PDF에서 글을 뽑지 못했습니다
      </h2>
      <Banner kind="alert" title={failure.title} description={failure.description} />
      <div className={styles.actions}>
        <Button variant="ghost" onClick={onClose}>
          닫기
        </Button>
        <Button onClick={onRestart}>다른 파일 고르기</Button>
      </div>
    </>
  )
}

/** 상태나 결과를 받지 못했다 */
export function ErrorStep({
  message,
  onClose,
  onRestart,
  onRetry,
}: {
  message: string
  onClose: () => void
  onRestart: () => void
  onRetry?: () => void
}) {
  return (
    <>
      <h2 id="pdf-import-title" className={styles.title}>
        변환 결과를 확인하지 못했습니다
      </h2>
      <Banner kind="alert" title="확인하지 못했습니다" description={message} />
      <div className={styles.actions}>
        <Button variant="ghost" onClick={onClose}>
          닫기
        </Button>
        {onRetry && (
          <Button variant="secondary" onClick={onRetry}>
            다시 확인
          </Button>
        )}
        <Button onClick={onRestart}>다른 파일 고르기</Button>
      </div>
    </>
  )
}

/** 쪽 상태: 같은 상태가 이어지는 쪽을 한 줄로 묶어 어느 쪽부터 글이 없거나 넘쳤는지 보인다 */
export function PageRuns({
  result,
  handwritten = false,
}: {
  result: Pick<ConversionResult, 'pages'>
  /** 필기 변환 작업이다: 쪽 설명과 안내를 모델이 옮긴 쪽에 맞춰 적는다 */
  handwritten?: boolean
}) {
  const notice = pageProblemNotice(result.pages, handwritten)
  return (
    <section className={styles.section} aria-label="쪽별 변환 결과">
      <h3 className={styles.sectionLabel}>{pageSummary(result.pages)}</h3>
      <ul className={pdfStyles.pageRuns}>
        {groupPages(result.pages).map((run) => (
          <li key={run.from} className={pdfStyles.pageRun}>
            <Icon name={run.status === 'converted' ? 'check' : 'alert'} />
            <span className={pdfStyles.pageRange}>{pageRange(run)}</span>
            <span className={styles.fileMeta}>{pageRunLabel(run, handwritten)}</span>
          </li>
        ))}
      </ul>
      {notice && <p className={styles.caption}>{notice}</p>}
    </section>
  )
}

/**
 * 뽑은 글 확인: 쪽 상태, 고칠 수 있는 글, 제목과 주제. 만들기를 눌러야 노트가 생긴다.
 * 필기 변환 작업이면(docs #73, 제안서 5.5 "확인") 모델이 옮긴 글이라는 안내, 읽지 못한 곳 목록, 원본 쪽과 초안을 나란히 더 보인다.
 * 글자 층 작업의 화면은 그대로다
 */
export function ReviewStep({
  result,
  conversionId,
  fileId = null,
  handwritten = false,
  fileName,
  defaultTopicId,
  onClose,
  onCreated,
  onConfirmingChange,
  onMaybeCreated,
  pdfViewer = pdfViewerMode(globalThis.navigator),
}: {
  result: ConversionResult
  conversionId: string
  /** 이 브라우저가 원본 PDF를 보이는 방식. 기본은 지금 브라우저에서 판정한다 (테스트가 정해 넣는다) */
  pdfViewer?: PdfViewerMode
  /** 올린 원본 파일의 id. 필기 변환 작업이면 이 원본의 쪽을 초안 옆에 보인다 */
  fileId?: string | null
  /** 필기 변환으로 시작한 작업이다 (모델이 옮긴 글이라 원본과 견주어 확인해야 한다) */
  handwritten?: boolean
  fileName: string
  defaultTopicId: string | null
  onClose: () => void
  onCreated: (done: PdfDone) => void
  onConfirmingChange: (confirming: boolean) => void
  onMaybeCreated: () => void
}) {
  const qc = useQueryClient()
  const topics = useTopics()
  const confirm = useConfirmConversion()
  const fetchTitles = useFetchTitlesIn()
  const recommendTrigger = useRecommendTrigger()
  const [title, setTitle] = useState(() => pdfTitle(fileName))
  const [markdown, setMarkdown] = useState(result.markdown)
  const [topicId, setTopicId] = useState<string | null>(defaultTopicId)
  const [error, setError] = useState<{ field: 'title' | null; message: string } | null>(null)
  /** 마지막으로 보낸 확정 요청. 응답을 못 받았으면 같은 내용으로 다시 누를 때 같은 키로 보낸다 */
  const lastSent = useRef<{ signature: string; sent: ConfirmSent } | null>(null)
  const length = textLength(markdown)
  const problem = checkPdfNoteInput(title, markdown)
  const topicName = topicId === null ? '미분류' : topicPathName(topics.data?.topics ?? [], topicId)
  // 필기 변환 작업만: 원본 쪽, 쪽 넘기기, 읽지 못한 곳 (글자 층 작업은 원본을 받지 않는다)
  const textRef = useRef<HTMLTextAreaElement>(null)
  const sourceRef = useRef<HTMLElement>(null)
  // 내장 PDF 보기가 없는 브라우저는 원본을 받지 않는다 (iframe이 내려받기를 일으킬 수 있다). 초안만 보인다
  const source = useSourceView(handwritten && pdfViewer !== 'none' ? fileId : null)
  const totalPages = sourcePageCount(result.pages)
  const [page, setPage] = useState(1)
  const unknownGroups = handwritten ? groupUnknownRegions(result.unknownRegions, totalPages) : []
  /** 원본을 쪽 단위로 넘길 수 있다 (원본이 있고 #page를 따르는 브라우저) */
  const paged = pdfViewer === 'paged' && source.state !== 'unavailable'

  async function create() {
    if (problem || confirm.isPending) return
    setError(null)
    // 같은 내용으로 다시 누르면(응답을 못 받았을 수 있다) 같은 제목과 키로 보내, 이미 만들어졌으면 그 노트를 받는다
    const signature = JSON.stringify([
      conversionId,
      result.resultRevision,
      title,
      topicId,
      markdown,
    ])
    const previous = lastSent.current?.signature === signature ? lastSent.current.sent : undefined
    onConfirmingChange(true)
    try {
      const created = await createNoteFromConversion(
        {
          fetchTitles,
          confirm: (id, input) => confirm.mutateAsync({ conversionId: id, input }),
          newKey: () => crypto.randomUUID(),
          onSend: (sent) => {
            lastSent.current = { signature, sent }
          },
        },
        { conversionId, resultRevision: result.resultRevision, title, topicId, markdown },
        previous,
      )
      // 가져오기는 추천 트리거다. 여러 파일 가져오기와 같이 만들자마자 요청한다
      void recommendTrigger.requestNow(created.confirmed.noteId, created.confirmed.noteVersion)
      onCreated({
        noteId: created.confirmed.noteId,
        title: created.title,
        renamed: created.renamed,
        topicName,
      })
    } catch (e) {
      if (!confirmOutcomeUnknown(e)) lastSent.current = null
      if (isApiError(e, 'CONVERSION_CONFLICT')) {
        // 앞서 보낸 요청이 서버에서 처리되었을 수 있다. 원본을 지우지 않고 목록을 다시 받아 만들어진 노트가 보이게 한다
        onMaybeCreated()
        void qc.invalidateQueries({ queryKey: keys.topics })
        void qc.invalidateQueries({ queryKey: keys.noteLists })
      }
      setError(pdfConfirmError(e))
    } finally {
      onConfirmingChange(false)
    }
  }

  /** 초안에서 커서 뒤의 다음 [읽지 못함] 표시를 고른다 (textarea는 글에 색을 칠할 수 없어 선택으로 보인다) */
  function selectNextMark() {
    const el = textRef.current
    if (!el) return
    const next = nextUnknownMark(el.value, el.selectionEnd)
    if (!next) return
    el.focus()
    el.setSelectionRange(next.start, next.end)
    // 선택한 자리가 보이게: 초점을 다시 주면 브라우저가 선택을 화면 안으로 옮긴다
    el.blur()
    el.focus()
  }

  /** 원본을 그 쪽으로 넘기고, 원본이 화면 밖이면 보이게 한다 */
  function showPage(target: number) {
    setPage(target)
    sourceRef.current?.scrollIntoView({ block: 'nearest' })
  }

  const marks = handwritten ? countUnknownMarks(markdown) : 0
  const textSection = (
    <section className={styles.section}>
      {handwritten ? (
        <div className={pdfStyles.paneHead}>
          <label className={styles.sectionLabel} htmlFor="pdf-import-text">
            뽑은 글
          </label>
          {marks > 0 && (
            <Button variant="ghost" onClick={selectNextMark} disabled={confirm.isPending}>
              다음 {UNKNOWN_MARK} 선택
            </Button>
          )}
        </div>
      ) : (
        <label className={styles.sectionLabel} htmlFor="pdf-import-text">
          뽑은 글
        </label>
      )}
      <textarea
        ref={textRef}
        id="pdf-import-text"
        className={handwritten ? `${pdfStyles.text} ${pdfStyles.draft}` : pdfStyles.text}
        value={markdown}
        onChange={(e) => setMarkdown(e.target.value)}
        spellCheck={false}
        disabled={confirm.isPending}
      />
      <p className={styles.caption}>
        쪽 순서대로 이어 붙인 글입니다. 고친 대로 노트가 됩니다 · {length.toLocaleString('ko-KR')}자
        / {PDF_TEXT_MAX.toLocaleString('ko-KR')}자
        {marks > 0 && ` · ${UNKNOWN_MARK} ${marks.toLocaleString('ko-KR')}곳`}
      </p>
    </section>
  )

  return (
    <>
      <h2 id="pdf-import-title" className={styles.title}>
        뽑은 글을 확인하세요
      </h2>
      <div className={handwritten ? `${pdfStyles.body} ${pdfStyles.reviewBody}` : pdfStyles.body}>
        {handwritten && (
          <Banner
            kind="info"
            title={HANDWRITING_REVIEW_TITLE}
            description={HANDWRITING_REVIEW_LINE}
          />
        )}
        <PageRuns result={result} handwritten={handwritten} />
        {handwritten && unknownGroups.length > 0 && (
          <UnknownRegionList
            groups={unknownGroups}
            page={page}
            onShowPage={paged ? showPage : undefined}
          />
        )}

        {handwritten ? (
          <>
            {source.state === 'unavailable' && (
              <p className={styles.caption}>{SOURCE_UNAVAILABLE_LINE}</p>
            )}
            <div
              className={pdfStyles.compare}
              data-source={source.state === 'unavailable' ? 'none' : undefined}
            >
              {source.state !== 'unavailable' && (
                <SourcePane
                  ref={sourceRef}
                  source={source}
                  paged={paged}
                  page={page}
                  total={totalPages}
                  pages={result.pages}
                  onPage={setPage}
                />
              )}
              {textSection}
            </div>
          </>
        ) : (
          textSection
        )}

        <section className={styles.section}>
          <label className={styles.sectionLabel} htmlFor="pdf-import-title-input">
            노트 제목
          </label>
          <input
            id="pdf-import-title-input"
            className={pdfStyles.titleInput}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            autoComplete="off"
            disabled={confirm.isPending}
            aria-invalid={error?.field === 'title' || undefined}
          />
          {error?.field === 'title' && <FieldError message={error.message} />}
        </section>

        <section className={styles.section}>
          <h3 className={styles.sectionLabel}>넣을 주제</h3>
          <div>
            <TopicSelect
              topics={topics.data?.topics}
              value={topicId}
              header="넣을 주제"
              triggerLabel={(name) => `넣을 주제: ${name}`}
              onChange={(id) => setTopicId(id)}
              disabled={confirm.isPending}
            />
          </div>
        </section>
        {problem && markdown.trim() !== '' && <FieldError message={problem} />}
        {error && error.field === null && (
          <Banner kind="alert" title="노트를 만들지 못했습니다" description={error.message} />
        )}
      </div>

      <div className={styles.actions}>
        <Button variant="ghost" onClick={onClose} disabled={confirm.isPending}>
          취소
        </Button>
        <Button
          disabled={problem !== null || !topics.data || confirm.isPending}
          onClick={() => void create()}
        >
          {confirm.isPending ? '만드는 중…' : '노트 만들기'}
        </Button>
      </div>
    </>
  )
}

/** 확인 단계가 그릴 원본 PDF. unavailable이면 원본 없이 초안만 보인다 */
export type SourceView =
  { state: 'loading' } | { state: 'unavailable' } | { state: 'ready'; url: string }

/**
 * 올린 원본을 받아 브라우저가 그릴 수 있는 blob URL로 만든다. 받은 본문은 application/octet-stream이라 처음 몇 바이트로 PDF인지 가려
 * application/pdf 형식을 붙인 Blob을 만든다(PDF가 아니면 그리지 않는다). URL은 원본이 바뀌거나 화면이 사라질 때 해제한다.
 * fileId가 null이면 받지 않고 unavailable이다
 */
function useSourceView(fileId: string | null): SourceView {
  const file = useSourceFile(fileId)
  const blob = file.data?.blob
  const [made, setMade] = useState<{ from: Blob; url: string | null }>()
  useEffect(() => {
    if (!blob) return
    let url: string | null = null
    let live = true
    blob
      .slice(0, 8)
      .arrayBuffer()
      .then(
        (head) => {
          if (!live) return
          url = isPdfSource(new Uint8Array(head))
            ? URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }))
            : null
          setMade({ from: blob, url })
        },
        () => live && setMade({ from: blob, url: null }),
      )
    return () => {
      live = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [blob])
  if (fileId === null || file.isError) return { state: 'unavailable' }
  if (!blob || made?.from !== blob) return { state: 'loading' }
  return made.url ? { state: 'ready', url: made.url } : { state: 'unavailable' }
}

/**
 * 원본: PDF와, 쪽을 넘길 수 있는 브라우저(paged)면 쪽 넘기기와 그 쪽의 변환 상태 한 줄.
 * 쪽을 여는지 확인하지 못한 브라우저(single)는 PDF 한 벌만 띄우고 쪽 표시를 하지 않는다(보이는 쪽과 어긋나지 않게)
 */
function SourcePane({
  ref,
  source,
  paged,
  page,
  total,
  pages,
  onPage,
}: {
  ref: Ref<HTMLElement>
  source: Exclude<SourceView, { state: 'unavailable' }>
  paged: boolean
  page: number
  total: number
  pages: readonly ConversionPage[]
  onPage: (page: number) => void
}) {
  const row = paged ? pages.find((p) => p.page === page) : undefined
  return (
    <section ref={ref} className={styles.section} aria-labelledby="pdf-source-label">
      <div className={pdfStyles.paneHead}>
        <h3 id="pdf-source-label" className={styles.sectionLabel}>
          원본
        </h3>
        {paged && total > 1 && <Pager page={page} total={total} onPage={onPage} />}
      </div>
      <div className={pdfStyles.frame}>
        {source.state === 'loading' ? (
          <p className={styles.caption}>원본을 불러오는 중…</p>
        ) : paged ? (
          // 쪽마다 새로 연다: 열린 PDF의 #page만 바꾸면 Chrome의 PDF 보기가 쪽을 옮기지 않는다
          <iframe
            key={page}
            className={pdfStyles.sourceView}
            title={`원본 ${page}쪽`}
            src={sourcePageUrl(source.url, page)}
          />
        ) : (
          <iframe className={pdfStyles.sourceView} title="원본" src={source.url} />
        )}
      </div>
      {row && (
        <p className={styles.caption}>
          {pageRange({ from: page, to: page })}:{' '}
          {pageRunLabel(
            { from: page, to: page, status: row.status, errorCode: row.errorCode },
            true,
          )}
        </p>
      )}
    </section>
  )
}

/**
 * "3 / 20쪽"과 이전·다음. 끝에 닿아도 버튼을 끄지 않고(초점을 잃지 않게) aria-disabled로 알린다.
 * 버튼에 초점이 있을 때 ←·→·PageUp·PageDown·Home·End로도 넘긴다
 */
function Pager({
  page,
  total,
  onPage,
}: {
  page: number
  total: number
  onPage: (page: number) => void
}) {
  return (
    <div
      className={pdfStyles.pager}
      role="group"
      aria-label="원본 쪽 넘기기"
      onKeyDown={(e) => {
        const target = pagerKeyTarget(e.key, page, total)
        if (target === null) return
        e.preventDefault()
        onPage(target)
      }}
    >
      <IconButton
        icon="chevron-right"
        className={pdfStyles.previous}
        label="이전 쪽"
        aria-disabled={page <= 1 || undefined}
        onClick={() => onPage(stepPage(page, -1, total))}
      />
      <span className={pdfStyles.pagerLabel} aria-live="polite">
        {pagerLabel(page, total)}
      </span>
      <IconButton
        icon="chevron-right"
        label="다음 쪽"
        aria-disabled={page >= total || undefined}
        onClick={() => onPage(stepPage(page, 1, total))}
      />
    </div>
  )
}

/**
 * 읽지 못한 곳: 쪽 순서로 쪽, 이유, 자리의 설명을 보인다. 원본 쪽을 넘길 수 있으면(onShowPage) 누르면 원본을 그 쪽으로 넘기고,
 * 아니면(원본이 없거나 쪽을 넘길 수 없는 브라우저) 쪽 번호는 글자로만 남는다.
 * 계약은 이 목록과 초안의 [읽지 못함] 표시가 순서·수까지 맞는다고 보장하지 않아 초안의 표시는 고르지 않는다(초안 쪽의 "다음 표시 선택"이 맡는다)
 */
function UnknownRegionList({
  groups,
  page,
  onShowPage,
}: {
  groups: UnknownRegionGroup[]
  /** 원본이 지금 보이는 쪽 */
  page: number
  onShowPage?: (page: number) => void
}) {
  const count = groups.reduce((n, g) => n + g.items.length, 0)
  return (
    <section
      className={`${styles.section} ${pdfStyles.unknown}`}
      aria-labelledby="pdf-unknown-label"
    >
      <h3 id="pdf-unknown-label" className={styles.sectionLabel}>
        {unknownRegionsLabel(count)}
      </h3>
      <ul className={pdfStyles.unknownList}>
        {groups.flatMap((g) =>
          g.items.map((item, i) => {
            const text = (
              <>
                <span className={pdfStyles.pageRange}>
                  {pageRange({ from: g.page, to: g.page })}
                </span>
                <span className={pdfStyles.unknownText}>
                  {item.reason}
                  {item.hint && <span className={styles.fileMeta}>{item.hint}</span>}
                </span>
              </>
            )
            return (
              <li key={`${g.page}-${i}`}>
                {onShowPage ? (
                  <button
                    type="button"
                    className={pdfStyles.unknownItem}
                    aria-current={g.page === page ? 'page' : undefined}
                    onClick={() => onShowPage(g.page)}
                  >
                    {text}
                  </button>
                ) : (
                  <div className={pdfStyles.unknownItem}>{text}</div>
                )}
              </li>
            )
          }),
        )}
      </ul>
    </section>
  )
}

/** 노트를 만들었다 */
export function DoneStep({
  done,
  onClose,
  onOpenNote,
}: {
  done: PdfDone
  onClose: () => void
  onOpenNote: (noteId: string) => void
}) {
  return (
    <>
      <h2 id="pdf-import-title" className={styles.title}>
        노트를 만들었습니다
      </h2>
      <ul className={styles.fileList}>
        <li className={styles.fileRow}>
          <Icon name="check" />
          <div className={styles.fileText}>
            <span className={styles.fileName}>{done.title}</span>
            <span className={styles.fileMeta}>
              {done.renamed
                ? `같은 제목이 있어 번호를 붙였습니다 · ${done.topicName}`
                : done.topicName}
            </span>
          </div>
        </li>
      </ul>
      <div className={styles.actions}>
        <Button variant="ghost" onClick={onClose} autoFocus>
          닫기
        </Button>
        <Button onClick={() => onOpenNote(done.noteId)}>노트 열기</Button>
      </div>
    </>
  )
}
