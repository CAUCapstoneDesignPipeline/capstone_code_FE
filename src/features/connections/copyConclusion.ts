import { useCallback } from 'react'
import { useToast, type ShowToast } from '../../components/toastContext'
import {
  CONCLUSION_COPIED_TOAST,
  CONCLUSION_COPY_FAILED_TOAST,
  conclusionMarkdown,
  type CopiedConclusion,
} from '../../lib/conclusionMarkdown'

/** 클립보드에서 쓰는 부분 (테스트에서 바꿔 넣는다) */
export type ClipboardWriter = Pick<Clipboard, 'writeText'>

/** 결론을 Markdown으로 클립보드에 쓰고 결과를 알린다. 클립보드가 없으면(보안 연결이 아님) 실패로 알린다 */
export async function copyConclusion(
  r: CopiedConclusion,
  clipboard: ClipboardWriter | undefined,
  toast: ShowToast,
): Promise<boolean> {
  try {
    if (!clipboard) throw new Error('clipboard unavailable')
    await clipboard.writeText(conclusionMarkdown(r))
    toast('info', CONCLUSION_COPIED_TOAST)
    return true
  } catch {
    toast('error', CONCLUSION_COPY_FAILED_TOAST)
    return false
  }
}

/** 카드의 "결론 복사" 버튼이 쓴다 */
export function useCopyConclusion() {
  const toast = useToast()
  return useCallback(
    (r: CopiedConclusion) =>
      void copyConclusion(
        r,
        typeof navigator === 'undefined' ? undefined : navigator.clipboard,
        toast,
      ),
    [toast],
  )
}

/** 버튼 글 (design.md 찾은 연결: 항목마다 고스트 버튼 "결론 복사") */
export const COPY_CONCLUSION_TEXT = '결론 복사'
