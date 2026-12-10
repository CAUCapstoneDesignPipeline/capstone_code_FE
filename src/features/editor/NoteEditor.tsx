import { useQueryClient } from '@tanstack/react-query'
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  useSyncExternalStore,
  type Ref,
} from 'react'
import {
  getNote,
  isApiError,
  isInNoteFindEnabled,
  onSessionChange,
  updateNote,
  type AnalysisJob,
  type Note,
  type OpenRecommendationList,
  type Reminder,
  type ReminderSource,
} from '../../api'
import { Banner } from '../../components/Banner'
import { Button, IconButton } from '../../components/Button'
import { ContextMenu } from '../../components/ContextMenu'
import { FieldError } from '../../components/FieldError'
import { useToast } from '../../components/toastContext'
import {
  keys,
  useApplySavedNote,
  useCachedFeatures,
  useDeleteNote,
  useDismissReminderKeyword,
  useNote,
  useNoteReminders,
  useRecommendTrigger,
  useRecordReminderEvent,
} from '../../data/queries'
import { isAnalysisDebugEnabled } from '../../lib/debug'
import { useInsertBridge, type InsertTarget } from '../recommend/insertBridge'
import { AnalysisDebugButton } from './AnalysisDebugButton'
import { AnalysisStatusIndicator } from './AnalysisStatusIndicator'
import type { FindSnapshot } from './inNoteFind'
import { MarkdownEditor, type MarkdownEditorHandle } from './MarkdownEditor'
import { leaveReason, type LeaveGuard } from './leaveGuard'
import styles from './NoteEditor.module.css'
import { NoteSaver, type Draft } from './noteSaver'
import { NoteDeleteDialog } from './NoteDeleteDialog'
import { isEvidenceOfOpenRecommendation } from './noteDelete'
import { routeBodyChange } from './recommendDrop'
import { analysisNewlySucceeded, reminderEvent, reminderItemsToDraw } from './reminderFlow'
import type { ReminderAnchor } from './reminderMarks'
import { REMINDER_DISMISS_FAILED, ReminderPopover } from './ReminderPopover'
import { SaveStatusIndicator } from './SaveStatusIndicator'
import { TopicDropdown } from './TopicDropdown'

/** 패널이 편집기에 근거 문장을 보일 때, 사이드바 검색 결과가 노트 안 찾기를 열 때 쓴다 */
export type NoteEditorHandle = Pick<MarkdownEditorHandle, 'showEvidence' | 'openFind'>

export type { LeaveGuard }

interface Props {
  /** 편집을 시작할 때의 노트. 이후 바뀌어도 반영하지 않는다 (노트가 바뀌면 key로 새로 만든다). */
  note: Note
  /** 떠나기 전 확인 함수를 등록한다. 편집기가 사라지면 null로 부른다. */
  registerLeaveGuard?: (guard: LeaveGuard | null) => void
  /** 이 화면에서 노트를 삭제했을 때 */
  onDeleted: () => void
  /** 본문의 노트 링크를 ⌘/Ctrl+클릭했을 때 그 노트를 연다 */
  onOpenNote?: (noteId: string) => void
  /**
   * 전에 배운 내용 창의 "노트 열기": 예전 노트를 열고 그 문장을 강조한다 (근거로 이동과 같은 길).
   * 없으면 onOpenNote로 노트만 연다
   */
  onOpenReminderSource?: (source: ReminderSource) => void
  /** 가장 최근 분석 작업. 불러오기 전이거나 분석한 적이 없으면 표시하지 않는다. */
  analysis?: AnalysisJob | null
  ref?: Ref<NoteEditorHandle>
}

export function NoteEditor({
  note,
  registerLeaveGuard,
  onDeleted,
  onOpenNote,
  onOpenReminderSource,
  analysis,
  ref,
}: Props) {
  const applySavedNote = useApplySavedNote()
  // 입력은 추천 트리거다 (11/04). 입력이 멈추거나 오래 이어지면 저장된 내용으로 요청한다.
  const recommendTrigger = useRecommendTrigger()
  const [saver] = useState(
    () =>
      new NoteSaver(note, {
        save: updateNote,
        onSaved: (saved) => {
          applySavedNote(saved)
          recommendTrigger.onSaved(saved.id, saved.version)
        },
      }),
  )
  /** 제목·본문 입력. 저장과 추천 트리거에 같이 알린다. */
  const edit = (change: Partial<Draft>) => {
    saver.edit(change)
    recommendTrigger.onInput(note.id, saver)
  }
  const state = useSyncExternalStore(saver.subscribe, saver.getState)
  // 빵부스러기는 마지막으로 저장된 제목을 보여준다 (W1-09).
  const latest = useNote(note.id).data
  const savedTitle = latest?.title ?? note.title
  // 폴더에서 읽어 온 노트(docs #63)는 이 앱에서 고칠 수 없다. 제목·본문·주제를 막고 출처를 보인다
  const source = latest ?? note
  const readOnly = source.readOnly === true
  // 노트 안에서 찾기 (FE #171). 플래그가 꺼져 있으면 Ctrl+F가 지금처럼 브라우저의 찾기를 연다.
  // App이 받아 둔 플래그를 캐시에서만 읽어 노트를 열 때 요청이 늘지 않는다
  const findEnabled = isInNoteFindEnabled(useCachedFeatures().data)
  const [title, setTitle] = useState(note.title)
  // 본문 편집기는 자기 원문을 스스로 들고 있다. 다른 곳의 내용을 불러오면 key를 바꿔 새로 만든다.
  const [bodyDoc, setBodyDoc] = useState({ key: 0, text: note.body })
  const bodyRef = useRef<MarkdownEditorHandle>(null)
  // 읽기 전용 노트가 새 본문을 받아 편집기를 다시 만들 때 찾기 창을 이어 연다 (사이드바 검색 결과로 연 창 포함)
  const findCarry = useRef<FindSnapshot | null>(null)
  useImperativeHandle(ref, () => ({
    // 지금 노트의 저장된 version과 비교해, 분석한 뒤 저장된 적이 있으면 강조하지 않는다
    showEvidence: (evidence) => bodyRef.current?.showEvidence(evidence, saver.getVersion()) ?? null,
    openFind: (query) => bodyRef.current?.openFind(query) ?? false,
  }))
  // 읽기 전용 노트는 다시 연결(동기화)로만 바뀐다. 새 본문을 받으면 편집기를 그 내용으로 다시 만든다
  const [shownVersion, setShownVersion] = useState(note.version)
  if (readOnly && latest && latest.version !== shownVersion) {
    setShownVersion(latest.version)
    setTitle(latest.title)
    setBodyDoc((prev) => ({ key: prev.key + 1, text: latest.body }))
  }
  // 근거 강조가 새 본문의 version으로 비교하도록 저장기도 맞춘다 (읽기 전용이라 저장할 내용은 없다)
  useEffect(() => {
    if (readOnly && latest && latest.version !== saver.getVersion()) saver.loadServerVersion(latest)
  }, [readOnly, latest, saver])
  const [loadError, setLoadError] = useState<string | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const closeMenu = useCallback(() => setMenu(null), [])
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const moreRef = useRef<HTMLButtonElement>(null)
  const remove = useDeleteNote()
  const toast = useToast()

  // 전에 배운 내용 표시 (docs #59, 제안). 플래그가 켜진 계정만 조회하고(useNoteReminders), 목록이 비면 편집기를 건드리지 않는다.
  const reminders = useNoteReminders(note.id)
  const reminderData = reminders.data
  const recordReminderEvent = useRecordReminderEvent()
  const dismissReminder = useDismissReminderKeyword()
  /** 이 화면에서 그만 보기를 누른 키워드. 서버가 반영한 목록을 다시 받기 전에도 그리지 않는다 */
  const dismissedKeys = useRef(new Set<string>())
  /** 그만 보기가 실패해 표시를 되돌릴 때 올린다 */
  const [reminderRedraw, setReminderRedraw] = useState(0)
  const [openReminder, setOpenReminder] = useState<{
    reminder: Reminder
    anchor: ReminderAnchor
  } | null>(null)
  const closeReminder = useCallback(() => setOpenReminder(null), [])
  // 받은 목록이 바뀌거나 편집기를 새로 만들면 지금 본문에서 위치를 다시 찾는다
  useEffect(() => {
    const items = reminderItemsToDraw(reminderData, dismissedKeys.current)
    bodyRef.current?.showReminders(items, reminderData?.noteVersion ?? null, saver.getVersion())
  }, [reminderData, saver, bodyDoc.key, reminderRedraw])
  // 저장 뒤 분석이 끝나면(가장 최근 분석 작업이 새로 성공하면) 다시 조회한다. 노트를 열 때와 창 포커스 복귀 때는 쿼리가 받는다
  const qc = useQueryClient()
  const succeededJob = analysis?.status === 'succeeded' ? analysis.id : null
  const seenJob = useRef<string | null | undefined>(undefined)
  useEffect(() => {
    if (analysis === undefined) return
    const previous = seenJob.current
    seenJob.current = succeededJob
    if (analysisNewlySucceeded(previous, succeededJob)) {
      void qc.invalidateQueries({ queryKey: keys.noteReminders(note.id) })
    }
  }, [analysis, succeededJob, qc, note.id])

  function openReminderAt(keywordKey: string, anchor: ReminderAnchor) {
    const reminder = reminderData?.items.find((r) => r.keywordKey === keywordKey)
    if (!reminder) return
    setOpenReminder({ reminder, anchor })
    // 열람 기록은 실패해도 알리지 않는다
    recordReminderEvent.mutate(reminderEvent(note.id, reminder, 'opened'))
  }

  function openReminderSource(reminder: Reminder) {
    closeReminder()
    recordReminderEvent.mutate(reminderEvent(note.id, reminder, 'navigated'))
    if (onOpenReminderSource) onOpenReminderSource(reminder.source)
    else onOpenNote?.(reminder.source.noteId)
  }

  /**
   * "이 키워드는 그만 보기": 표시를 바로 지우고 보낸다. 실패하면 알리고 표시를 되돌린다.
   * 404 NOT_FOUND는 이 계정에 플래그가 꺼진 것이라 되돌리지 않는다 (기능 플래그를 다시 받으면 남은 표시도 사라진다)
   */
  function dismissReminderKeyword(reminder: Reminder) {
    const key = reminder.keywordKey
    closeReminder()
    dismissedKeys.current.add(key)
    bodyRef.current?.hideReminder(key)
    dismissReminder.mutate(key, {
      onError: (e) => {
        dismissedKeys.current.delete(key)
        if (isApiError(e, 'NOT_FOUND')) return
        toast('error', `${REMINDER_DISMISS_FAILED} ${e.message}`)
        setReminderRedraw((n) => n + 1)
      },
    })
  }

  // 추천 카드를 끌어다 놓을 곳으로 등록한다 (Issue #43). 넣은 블록은 바로 저장한다.
  // 넣기는 입력이 아니므로 추천(분석) 트리거에 알리지 않는다 (onChange의 inserted).
  const bridge = useInsertBridge()
  useEffect(() => {
    if (!bridge) return
    const target: InsertTarget = {
      noteId: note.id,
      // 읽기 전용 노트에는 카드를 넣지 않는다. 패널은 끌기를 막고 버튼으로 답을 받는다
      ...(readOnly && { readOnly: true }),
      boundaries: () => bodyRef.current?.boundaries() ?? [],
      describe: (pos) => bodyRef.current?.describeBoundary(pos) ?? null,
      showIndicator: (pos, scroll) => bodyRef.current?.showInsertIndicator(pos, scroll),
      insert: async (pos, markdown) => {
        const body = bodyRef.current
        // 저장이 멈춰 있으면 넣어도 저장되지 않는다. 읽기 전용 노트에도 넣지 않는다
        if (!body || readOnly || !saver.canSave()) return { ok: false, reason: 'stuck' }
        body.insertBlock(pos, markdown)
        const result = await saver.saveNow()
        if (result.ok) return { ok: true }
        return { ok: false, reason: 'failed', conflict: result.status === 'conflict' }
      },
      save: async () => {
        const result = await saver.saveNow()
        return result.ok ? { ok: true } : { ok: false, conflict: result.status === 'conflict' }
      },
    }
    bridge.setTarget(target)
    return () => bridge.setTarget(null, target)
  }, [bridge, note.id, saver, readOnly])

  // 노트를 떠날 때 남은 입력을 바로 저장한다.
  useEffect(() => () => saver.flush(), [saver])

  // 로그인이 만료돼 멈춘 저장을 다시 로그인하면 잇는다.
  useEffect(() => onSessionChange((session) => session && saver.resume()), [saver])

  // 떠나기 전에 남은 입력을 저장하고, 저장하지 못하면 확인을 묻게 한다 (QA Q-01·Q-03)
  useEffect(() => {
    registerLeaveGuard?.(() => leaveReason(saver))
    return () => registerLeaveGuard?.(null)
  }, [saver, registerLeaveGuard])

  // 노트를 다른 주제로 옮겼다 (빵부스러기·사이드바 어느 쪽이든 캐시의 topicId가 바뀐다).
  // 옮기기 전 주제의 같은 제목 때문에 멈춘 저장을 다시 보낸다 (QA Q-04)
  const topicId = latest?.topicId
  const seenTopicId = useRef(note.topicId)
  useEffect(() => {
    if (topicId === undefined || topicId === seenTopicId.current) return
    seenTopicId.current = topicId
    saver.topicChanged()
  }, [topicId, saver])

  // 로그인 튜토리얼이 덮은 동안(편집기가 inert 아래)에는 ⌘S로 이 노트를 저장하지 않는다 (브라우저 저장 창은 그대로 막는다)
  const rootRef = useRef<HTMLElement>(null)
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        if (!rootRef.current?.closest('[inert]')) saver.flush()
      }
    }
    function onBeforeUnload(e: BeforeUnloadEvent) {
      if (saver.hasUnsavedChanges()) e.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('beforeunload', onBeforeUnload)
    }
  }, [saver])

  async function loadServerVersion() {
    setLoadError(null)
    try {
      const current = state.conflictNote ?? (await getNote(note.id))
      const draft = saver.loadServerVersion(current)
      setTitle(draft.title)
      setBodyDoc((prev) => ({ key: prev.key + 1, text: draft.body }))
      applySavedNote(current)
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : '불러오지 못했습니다.')
    }
  }

  function deleteNote() {
    remove.mutate(note.id, {
      onSuccess: () => {
        // 떠날 때 남은 입력을 저장하지 않게 한다 (지운 노트에 저장하면 404).
        saver.discard()
        setConfirmingDelete(false)
        onDeleted()
      },
      onError: (e) => {
        setConfirmingDelete(false)
        // 서버는 근거로 쓰인 노트도 지우게 한다. 아직 NOTE_DELETE_BLOCKED(409)를 내는 서버면 그 문구를 그대로 보이고 노트는 둔다.
        toast('error', `노트를 삭제하지 못했습니다. ${e.message}`)
      },
    })
  }

  const titleError = state.status === 'invalid' ? state.message : null
  // 새로 만든 노트는 제목부터 고치게 한다.
  const isNew = note.version === 0 && note.body === ''

  return (
    <article ref={rootRef} className={styles.editor}>
      <header className={styles.topBar}>
        <nav className={styles.breadcrumb} aria-label="노트 위치">
          <TopicDropdown noteId={note.id} readOnly={readOnly} />
          <span className={styles.breadcrumbSeparator} aria-hidden>
            ›
          </span>
          <span className={styles.breadcrumbTitle}>{savedTitle}</span>
        </nav>
        <div className={styles.actions}>
          {isAnalysisDebugEnabled() && <AnalysisDebugButton noteId={note.id} job={analysis} />}
          <AnalysisStatusIndicator job={analysis} />
          <SaveStatusIndicator status={state.status} />
          <IconButton
            ref={moreRef}
            icon="more"
            label="노트 메뉴"
            selected={menu !== null}
            aria-haspopup="menu"
            aria-expanded={menu !== null}
            onClick={() => {
              const rect = moreRef.current?.getBoundingClientRect()
              if (rect) setMenu(menu ? null : { x: rect.right, y: rect.bottom + 4 })
            }}
          />
        </div>
      </header>
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          align="right"
          label="노트 메뉴"
          onClose={closeMenu}
          items={[{ label: '삭제', icon: 'trash', onSelect: () => setConfirmingDelete(true) }]}
        />
      )}

      <div className={styles.scroll}>
        <div className={styles.content}>
          {state.status === 'conflict' && (
            <Banner
              kind="alert"
              title="다른 곳에서 이 노트가 먼저 수정되었습니다."
              description={loadError ?? '자동 저장을 멈췄습니다. 편집기 내용은 그대로 두었습니다.'}
              action={
                <Button variant="secondary" onClick={loadServerVersion}>
                  다른 곳의 내용 불러오기
                </Button>
              }
            />
          )}
          {state.status === 'deleted' && (
            <Banner
              kind="alert"
              title="다른 곳에서 삭제된 노트입니다"
              description="자동 저장을 멈췄습니다. 편집기 내용은 지우지 않았으니 필요한 부분을 복사할 수 있습니다."
            />
          )}
          {state.status === 'error' && (
            <Banner
              kind="alert"
              title="저장하지 못했습니다."
              description={`${state.message ?? ''} 계속 입력하거나 다시 시도하면 저장합니다.`.trim()}
              action={
                <Button variant="secondary" onClick={() => saver.flush()}>
                  다시 시도
                </Button>
              }
            />
          )}

          {readOnly && <LinkedNoteNotice note={source} />}

          <div className={styles.titleField}>
            <input
              className={styles.title}
              value={title}
              readOnly={readOnly || undefined}
              onChange={(e) => {
                if (readOnly) return
                setTitle(e.target.value)
                edit({ title: e.target.value })
              }}
              onFocus={(e) => isNew && e.target.select()}
              onKeyDown={(e) => {
                // 제목에서 Enter·↓를 누르면 본문 첫 줄로
                if ((e.key === 'Enter' && !e.nativeEvent.isComposing) || e.key === 'ArrowDown') {
                  e.preventDefault()
                  bodyRef.current?.focus()
                }
              }}
              placeholder="제목"
              aria-label="제목"
              aria-invalid={titleError !== null}
              aria-describedby={titleError ? 'title-error' : undefined}
              autoFocus={isNew && !readOnly}
            />
            {titleError && <FieldError id="title-error" message={titleError} />}
          </div>

          <MarkdownEditor
            key={`${bodyDoc.key}:${readOnly}`}
            ref={bodyRef}
            initialValue={bodyDoc.text}
            readOnly={readOnly || undefined}
            findEnabled={findEnabled || undefined}
            findCarry={findCarry}
            onChange={(text, inserted) => {
              if (readOnly) return
              // 본문이 바뀌면 전에 배운 내용 창을 닫는다
              closeReminder()
              routeBodyChange(text, inserted, {
                input: (body) => edit({ body }),
                save: (body) => saver.edit({ body }),
              })
            }}
            onRecommendationDrop={(id, pos) => bridge?.drop(id, pos)}
            acceptsRecommendationDrop={() => !readOnly && (bridge?.acceptsDrop(note.id) ?? false)}
            onOpenNote={onOpenNote}
            onOpenReminder={(mark, anchor) => openReminderAt(mark.keywordKey, anchor)}
            placeholder="내용을 입력하세요"
            ariaLabel="본문"
            autoFocus={!isNew && !readOnly}
          />
          {openReminder && (
            <ReminderPopover
              key={openReminder.reminder.keywordKey}
              reminder={openReminder.reminder}
              anchor={openReminder.anchor}
              onOpenNote={() => openReminderSource(openReminder.reminder)}
              onDismiss={() => dismissReminderKeyword(openReminder.reminder)}
              onClose={closeReminder}
              editor={{
                hasFocus: () => bodyRef.current?.hasFocus() ?? false,
                restoreFocus: () => bodyRef.current?.restoreFocus(),
              }}
            />
          )}
        </div>
      </div>

      {confirmingDelete && (
        <NoteDeleteDialog
          title={savedTitle}
          usedAsEvidence={isEvidenceOfOpenRecommendation(
            qc.getQueryData<OpenRecommendationList>(keys.openRecommendations)?.recommendations,
            note.id,
          )}
          pending={remove.isPending}
          onCancel={() => setConfirmingDelete(false)}
          onConfirm={deleteNote}
        />
      )}
    </article>
  )
}

/**
 * 폴더에서 읽어 온 노트의 출처와 안내 (docs #63 "노트의 출처와 읽기 전용").
 * 바깥 파일이 사라졌거나 연결을 끊고 남긴 노트면 그 사실을 먼저 알린다
 */
export function LinkedNoteNotice({ note }: { note: Note }) {
  const path = note.externalPath ?? ''
  if (note.externalMissing) {
    return (
      <Banner
        className="keep-all"
        kind="alert"
        title="연결한 폴더에서 이 파일이 보이지 않습니다"
        description={`${path} · 마지막으로 다시 연결했을 때 파일이 없었습니다. 노트와 분석 결과는 그대로 둡니다.`}
      />
    )
  }
  if (!note.linkId) {
    return (
      <Banner
        className="keep-all"
        kind="info"
        title="연결을 끊고 남긴 노트입니다"
        description={`${path} · 폴더에서 읽어 온 노트라 여기서는 고칠 수 없습니다.`}
      />
    )
  }
  return (
    <Banner
      className="keep-all"
      kind="info"
      title="폴더에서 읽어 온 노트입니다"
      description={`${path} · 여기서는 고칠 수 없습니다. 원래 쓰던 앱에서 고친 뒤 다시 연결하면 반영됩니다.`}
    />
  )
}
