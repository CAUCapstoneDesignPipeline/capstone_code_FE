// 가져오기: 파일 올리기 → 변환 → 결과 확인 → 확정 (docs `api/openapi.yaml`의 /source-files, /conversions).
//
// 변환은 서버 설정으로 켜고 끈다. `Features.conversionEnabled`가 true인 서버에서만 입구를 낸다(PDF 텍스트 변환, docs #63 제안).
// 꺼진 서버는 503 CONVERSION_UNAVAILABLE이다. 글자를 읽을 수 없는 파일은 작업이 failed이고 errorCode가 NO_TEXT다(결과가 없어 확정할 수 없다).
import { request } from './client'
import type {
  ConversionConfirmation,
  ConversionConfirmed,
  ConversionJob,
  ConversionResult,
  UploadReceipt,
} from './types'

const filePath = (fileId: string) => `/source-files/${encodeURIComponent(fileId)}`
const conversionPath = (conversionId: string) => `/conversions/${encodeURIComponent(conversionId)}`

/** 파일을 올린다 (201). PNG·JPEG·PDF, 10MiB·20쪽까지다. 한도를 넘으면 413 UPLOAD_LIMIT_EXCEEDED, 지원하지 않는 파일이면 415 */
export function uploadSourceFile(file: Blob, filename?: string): Promise<UploadReceipt> {
  const form = new FormData()
  if (filename === undefined) form.append('file', file)
  else form.append('file', file, filename)
  return request('POST', '/source-files', { body: form, timeoutMs: 120_000 })
}

/** 올린 원본을 지운다 (204) */
export function deleteSourceFile(fileId: string): Promise<void> {
  return request('DELETE', filePath(fileId))
}

/**
 * 변환을 시작한다 (202). 같은 idempotencyKey로 같은 파일을 다시 보내면 같은 작업을 준다.
 * 꺼진 서버는 503 CONVERSION_UNAVAILABLE이고 작업을 만들지 않는다
 */
export function startConversion(fileId: string, idempotencyKey: string): Promise<ConversionJob> {
  return request('POST', '/conversions', { body: { fileId, idempotencyKey } })
}

/** 작업 상태. 비동기로 실패해도 200이고 errorCode에 실패 분류가 온다(글자가 없는 파일은 NO_TEXT) */
export function getConversion(conversionId: string, signal?: AbortSignal): Promise<ConversionJob> {
  return request('GET', conversionPath(conversionId), { signal })
}

/** 진행 중인 변환을 취소한다 (204) */
export function cancelConversion(conversionId: string): Promise<void> {
  return request('DELETE', conversionPath(conversionId))
}

/** 끝난 변환의 Markdown과 쪽별 상태 (확정 전). 끝나지 않았거나 실패한 작업은 409 CONVERSION_CONFLICT다 */
export function getConversionResult(
  conversionId: string,
  signal?: AbortSignal,
): Promise<ConversionResult> {
  return request('GET', `${conversionPath(conversionId)}/result`, { signal })
}

/** 변환 결과로 노트를 만든다 (201). 응답의 noteId가 새 노트이고 직접 쓴 노트와 같다 */
export function confirmConversion(
  conversionId: string,
  input: ConversionConfirmation,
): Promise<ConversionConfirmed> {
  return request('POST', `${conversionPath(conversionId)}/confirm`, { body: input })
}
