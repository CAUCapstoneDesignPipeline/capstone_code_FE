import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { isApiError, type NoteLink, type NoteLinkNotes } from '../../api'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { FieldError } from '../../components/FieldError'
import { Icon } from '../../components/Icon'
import { useToast } from '../../components/toastContext'
import { keys, useDeleteNoteLink } from '../../data/queries'
import styles from './AccountDialogs.module.css'
import {
  DISCONNECT_CHOICES,
  disconnectButton,
  disconnectDescription,
  disconnectDoneText,
  disconnectErrorMessage,
  disconnectTitle,
} from './accountText'

interface ViewProps {
  link: NoteLink
  /** 고른 처리. 처음에는 노트를 남기는 쪽이다 */
  notes: NoteLinkNotes
  onNotesChange: (notes: NoteLinkNotes) => void
  pending: boolean
  error: string | null
  onConfirm: () => void
  onCancel: () => void
}

/** 연결 끊기 확인 창. 그 연결에서 온 노트와 분석 결과를 남길지 지울지 고르고, 버튼을 눌러야 요청이 나간다 */
export function DisconnectLinkDialogView(props: ViewProps) {
  const { link, notes, onNotesChange, pending, error, onConfirm, onCancel } = props
  return (
    <ConfirmDialog
      className="keep-all"
      title={disconnectTitle(link)}
      description={disconnectDescription(link)}
      confirmLabel={disconnectButton(notes)}
      pending={pending}
      onConfirm={onConfirm}
      onCancel={onCancel}
    >
      <ul role="radiogroup" aria-label="연결에서 온 노트" className={styles.choices}>
        {DISCONNECT_CHOICES.map((choice) => (
          <li key={choice.value} role="none">
            <button
              type="button"
              role="radio"
              aria-checked={notes === choice.value}
              disabled={pending}
              className={styles.choice}
              onClick={() => onNotesChange(choice.value)}
            >
              {notes === choice.value ? (
                <Icon name="check" />
              ) : (
                <span aria-hidden className={styles.choiceEmpty} />
              )}
              <span className={styles.choiceText}>
                {choice.label}
                <span className={styles.choiceDetail}>{choice.detail(link)}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {error && <FieldError message={error} />}
    </ConfirmDialog>
  )
}

/** 연결 하나를 끊는다. 렌더링되면 열리고 부모가 빼면 닫힌다 */
export function DisconnectLinkDialog({ link, onClose }: { link: NoteLink; onClose: () => void }) {
  const [notes, setNotes] = useState<NoteLinkNotes>('keep')
  const disconnect = useDeleteNoteLink()
  const toast = useToast()
  const qc = useQueryClient()

  function run() {
    if (disconnect.isPending) return
    disconnect.mutate(
      { linkId: link.id, notes },
      {
        onSuccess: () => {
          toast('info', disconnectDoneText(link, notes))
          onClose()
        },
        onError: (e) => {
          // 이미 끊어진 연결이면 목록을 다시 받는다
          if (isApiError(e, 'NOT_FOUND')) void qc.invalidateQueries({ queryKey: keys.noteLinks })
        },
      },
    )
  }

  return (
    <DisconnectLinkDialogView
      link={link}
      notes={notes}
      onNotesChange={setNotes}
      pending={disconnect.isPending}
      error={disconnect.error ? disconnectErrorMessage(disconnect.error) : null}
      onConfirm={run}
      onCancel={onClose}
    />
  )
}
