import { useState } from 'react'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { FieldError } from '../../components/FieldError'
import { Icon } from '../../components/Icon'
import { useToast } from '../../components/toastContext'
import { useExportAccountNotes } from '../../data/queries'
import { saveFile } from '../../lib/saveFile'
import styles from './AccountDialogs.module.css'
import {
  EXPORT_DESCRIPTION,
  EXPORT_FALLBACK_NAME,
  EXPORT_LINKED_HINT,
  EXPORT_LINKED_LABEL,
  EXPORT_PENDING,
  EXPORT_TITLE,
  exportDoneText,
  exportErrorMessage,
} from './accountText'

interface ViewProps {
  includeLinked: boolean
  onIncludeLinkedChange: (value: boolean) => void
  /** 내려받는 중. 끝날 때까지 닫지 않는다 */
  pending: boolean
  /** 실패했을 때 화면에 보일 문구 */
  error: string | null
  onConfirm: () => void
  onCancel: () => void
}

/** 내보내기 확인 창. "내려받기"를 눌러야 요청이 나간다 */
export function ExportDialogView(props: ViewProps) {
  const { includeLinked, onIncludeLinkedChange, pending, error, onConfirm, onCancel } = props
  return (
    <ConfirmDialog
      className="keep-all"
      title={EXPORT_TITLE}
      description={EXPORT_DESCRIPTION}
      confirmLabel={error ? '다시 내려받기' : '내려받기'}
      pending={pending}
      onConfirm={onConfirm}
      onCancel={onCancel}
    >
      <label className={styles.checkRow}>
        <input
          type="checkbox"
          checked={includeLinked}
          disabled={pending}
          onChange={(e) => onIncludeLinkedChange(e.target.checked)}
        />
        <span className={styles.checkText}>
          {EXPORT_LINKED_LABEL}
          <span className={styles.checkHint}>{EXPORT_LINKED_HINT}</span>
        </span>
      </label>
      {pending && (
        <p className={styles.status} role="status">
          <Icon name="loader" className={styles.spin} />
          {EXPORT_PENDING}
        </p>
      )}
      {error && <FieldError message={error} />}
    </ConfirmDialog>
  )
}

/** 계정 메뉴의 "노트 내보내기". 받으면 브라우저의 내려받기로 저장하고 닫는다. 렌더링되면 열리고 부모가 빼면 닫힌다 */
export function ExportDialog({ onClose }: { onClose: () => void }) {
  const [includeLinked, setIncludeLinked] = useState(false)
  const exportNotes = useExportAccountNotes()
  const toast = useToast()

  function run() {
    if (exportNotes.isPending) return
    exportNotes.mutate(
      { includeLinked },
      {
        onSuccess: (file) => {
          toast('info', exportDoneText(saveFile(file, EXPORT_FALLBACK_NAME)))
          onClose()
        },
      },
    )
  }

  return (
    <ExportDialogView
      includeLinked={includeLinked}
      onIncludeLinkedChange={setIncludeLinked}
      pending={exportNotes.isPending}
      error={exportNotes.error ? exportErrorMessage(exportNotes.error) : null}
      onConfirm={run}
      onCancel={onClose}
    />
  )
}
