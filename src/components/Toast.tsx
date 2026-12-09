import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Icon } from './Icon'
import styles from './Toast.module.css'
import { ToastContext, type ToastAction, type ToastKind } from './toastContext'

const VISIBLE_MS = 4000
/** 단추가 있는 알림은 누를 틈을 조금 더 준다 */
const ACTION_VISIBLE_MS = 8000
/** 닫히는 전환 시간 (Toast.module.css의 --duration-exit) */
const EXIT_MS = 350

interface ToastItem {
  id: number
  kind: ToastKind
  message: string
  action?: ToastAction
}

/**
 * Figma Toast: ink 배경 + canvas 글자. error는 alert 아이콘으로만 구분한다. 한 번에 하나만 보여준다.
 * action이 있으면 글 끝에 밑줄 글자 단추를 두고(Figma 35 시안 NA-02), 누르면 그 일을 하고 바로 닫는다.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastItem | null>(null)
  const [leaving, setLeaving] = useState(false)
  const nextId = useRef(0)

  const show = useCallback((kind: ToastKind, message: string, action?: ToastAction) => {
    setLeaving(false)
    setToast({ id: nextId.current++, kind, message, action })
  }, [])

  // 보인 뒤 닫는 전환을 걸고, 전환이 끝나면 뺀다. 움직임 줄이기 설정이면 전환 없이 바로 뺀다
  useEffect(() => {
    if (!toast) return
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    let removeTimer: ReturnType<typeof setTimeout> | undefined
    const timer = setTimeout(
      () => {
        if (reduce) {
          setToast(null)
          return
        }
        setLeaving(true)
        removeTimer = setTimeout(() => setToast(null), EXIT_MS)
      },
      toast.action ? ACTION_VISIBLE_MS : VISIBLE_MS,
    )
    return () => {
      clearTimeout(timer)
      clearTimeout(removeTimer)
    }
  }, [toast])

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className={styles.region} role="status" aria-live="polite">
        {toast && (
          <div
            key={toast.id}
            className={leaving ? `${styles.toast} ${styles.leaving}` : styles.toast}
          >
            <Icon name={toast.kind === 'error' ? 'alert' : 'info'} />
            <span>{toast.message}</span>
            {toast.action && (
              <button
                type="button"
                className={styles.action}
                onClick={() => {
                  toast.action?.onClick()
                  setToast(null)
                }}
              >
                {toast.action.label}
              </button>
            )}
          </div>
        )}
      </div>
    </ToastContext.Provider>
  )
}
