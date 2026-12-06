import { useState } from 'react'
import { ACCOUNT_DELETE_CONFIRM } from '../../api'
import { Button } from '../../components/Button'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { FieldError } from '../../components/FieldError'
import { useDeleteAccount } from '../../data/queries'
import { useAuth } from '../auth/authContext'
import styles from './AccountDialogs.module.css'
import {
  DELETE_ACCOUNT_BUTTON,
  DELETE_ACCOUNT_DESCRIPTION,
  DELETE_ACCOUNT_DETAIL,
  DELETE_ACCOUNT_INPUT_LABEL,
  DELETE_ACCOUNT_TITLE,
  deleteAccountErrorMessage,
  isDeleteConfirmation,
} from './accountText'

interface ViewProps {
  typed: string
  onTypedChange: (value: string) => void
  pending: boolean
  error: string | null
  /** 확인 문구가 맞을 때만 호출된다 */
  onConfirm: () => void
  onCancel: () => void
}

/** 탈퇴 확인 창. 확인 문구를 직접 입력해야 "탈퇴" 버튼이 켜지고, 누르기 전에는 요청이 나가지 않는다 */
export function DeleteAccountDialogView(props: ViewProps) {
  const { typed, onTypedChange, pending, error, onConfirm, onCancel } = props
  const confirmed = isDeleteConfirmation(typed)
  const submit = () => {
    if (confirmed && !pending) onConfirm()
  }
  return (
    <ConfirmDialog
      className="keep-all"
      title={DELETE_ACCOUNT_TITLE}
      description={DELETE_ACCOUNT_DESCRIPTION}
      pending={pending}
      onCancel={onCancel}
      actions={
        <Button disabled={!confirmed || pending} onClick={submit}>
          {DELETE_ACCOUNT_BUTTON}
        </Button>
      }
    >
      <p className={styles.detail}>{DELETE_ACCOUNT_DETAIL}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <div className={styles.field}>
          <input
            className={styles.input}
            value={typed}
            onChange={(e) => onTypedChange(e.target.value)}
            placeholder={ACCOUNT_DELETE_CONFIRM}
            aria-label={DELETE_ACCOUNT_INPUT_LABEL}
            autoComplete="off"
            spellCheck={false}
            disabled={pending}
            autoFocus
          />
        </div>
      </form>
      {error && <FieldError message={error} />}
    </ConfirmDialog>
  )
}

/** 계정 메뉴의 "탈퇴". 서버가 지우고 나면 로그아웃 요청 없이 세션을 정리하고 로그인 전 화면으로 간다 */
export function DeleteAccountDialog({ onClose }: { onClose: () => void }) {
  const [typed, setTyped] = useState('')
  const { accountDeleted } = useAuth()
  const remove = useDeleteAccount(accountDeleted)

  return (
    <DeleteAccountDialogView
      typed={typed}
      onTypedChange={setTyped}
      pending={remove.isPending}
      error={remove.error ? deleteAccountErrorMessage(remove.error) : null}
      onConfirm={() => remove.mutate(typed)}
      onCancel={onClose}
    />
  )
}
