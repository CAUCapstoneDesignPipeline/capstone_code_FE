import { createContext, useContext } from 'react'

export type ToastKind = 'info' | 'error'

/** 알림 끝의 글자 단추 하나 (예: 새 연결 알림의 "보기"). 누르면 onClick을 부르고 알림을 닫는다 */
export interface ToastAction {
  label: string
  onClick: () => void
}

export type ShowToast = (kind: ToastKind, message: string, action?: ToastAction) => void

export const ToastContext = createContext<ShowToast>(() => {})

/** 화면 아래 가운데에 잠깐 뜨는 알림 */
export function useToast(): ShowToast {
  return useContext(ToastContext)
}
