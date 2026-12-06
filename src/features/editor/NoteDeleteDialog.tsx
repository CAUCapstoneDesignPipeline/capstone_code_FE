import { ConfirmDialog } from '../../components/ConfirmDialog'
import { noteDeleteDescription } from './noteDelete'

interface DialogProps {
  /** 지금 저장된 제목 */
  title: string
  usedAsEvidence: boolean
  pending: boolean
  onConfirm: () => void
  onCancel: () => void
}

/** 노트 삭제 확인 창. "삭제"를 눌러야 요청이 나간다 */
export function NoteDeleteDialog({
  title,
  usedAsEvidence,
  pending,
  onConfirm,
  onCancel,
}: DialogProps) {
  return (
    <ConfirmDialog
      className="keep-all"
      title={`'${title}' 노트를 삭제할까요?`}
      description={noteDeleteDescription(usedAsEvidence)}
      confirmLabel="삭제"
      pending={pending}
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  )
}
