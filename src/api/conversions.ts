// 가져오기: 파일 올리기 → 변환 → 결과 확인 → 확정 (docs `api/openapi.yaml`의 /source-files, /conversions).
//
// 변환은 서버 설정으로 켜고 끈다. `Features.conversionEnabled`가 true인 서버에서만 입구를 낸다(PDF 텍스트 변환, docs #63 제안).
// 꺼진 서버는 503 CONVERSION_UNAVAILABLE이다. 글자를 읽을 수 없는 파일은 작업이 failed이고 errorCode가 NO_TEXT다(결과가 없어 확정할 수 없다).
import { request, type BlobResponse } from './client'
import type {
  ConversionConfirmation,
  ConversionConfirmed,
  ConversionJob,
  ConversionResult,
  ConversionUsage,
  UploadReceipt,
} from './types'

const filePath = (fileId: string) => `/source-files/${encodeURIComponent(fileId)}`
const conversionPath = (conversionId: string) => `/conversions/${encodeURIComponent(conversionId)}`

/** 파일을 올린다 (201). PNG·JPEG·PDF, 30MiB(31,457,280바이트)·60쪽까지다. 한도를 넘으면 413 UPLOAD_LIMIT_EXCEEDED, 지원하지 않는 파일이면 415 */
export function uploadSourceFile(file: Blob, filename?: string): Promise<UploadReceipt> {
  const form = new FormData()
  if (filename === undefined) form.append('file', file)
  else form.append('file', file, filename)
  return request('POST', '/source-files', { body: form, timeoutMs: 120_000 })
}

/**
 * 올린 원본을 받는다 (확인 화면이 원본 쪽을 보일 때). 본문은 application/octet-stream이고 소유자만 받을 수 있다.
 * 형식은 올릴 때의 mediaType(UploadReceipt)으로 안다. 남의 것·지워진 것·만료된 것은 404
 */
export function downloadSourceFile(fileId: string, signal?: AbortSignal): Promise<BlobResponse> {
  return request('GET', filePath(fileId), { blob: true, signal, timeoutMs: 120_000 })
}

/** 올린 원본을 지운다 (204) */
export function deleteSourceFile(fileId: string): Promise<void> {
  return request('DELETE', filePath(fileId))
}

/**
 * 변환을 시작한다 (202). 같은 idempotencyKey로 같은 파일을 다시 보내면 같은 작업을 준다.
 * 꺼진 서버는 503 CONVERSION_UNAVAILABLE이고 작업을 만들지 않는다.
 *
 * handwritten(docs #73, 제안)은 "손으로 쓴 내용이 있다"는 사용자의 답이다. true일 때만 필드를 보내고, 없다고 답했으면(false·undefined) 필드를 넣지 않는다.
 * 외부 모델 회사로 쪽 이미지가 나간다는 안내를 보인 뒤에만 true를 준다. 이 계정에 필기 변환 플래그가 꺼져 있으면 400 VALIDATION_FAILED,
 * 이번 달 쪽 수 한도를 넘게 되면 409 CONVERSION_PAGE_LIMIT_EXCEEDED(pageLimitDetails)이고 작업을 만들지 않는다
 */
export function startConversion(
  fileId: string,
  idempotencyKey: string,
  handwritten?: boolean,
): Promise<ConversionJob> {
  return request('POST', '/conversions', {
    body: { fileId, idempotencyKey, ...(handwritten === true && { handwritten: true }) },
  })
}

/**
 * 이번 달 필기 변환 쪽 수 (docs #73, 제안). 필기 변환 플래그가 이 계정에 꺼져 있으면 404 NOT_FOUND라 켜진 계정에서만 부른다
 * (useConversionUsage). externalProvider가 없으면 서버가 필기 변환을 받지 않는 상태라 필기 여부를 묻지 않는다
 */
export function getConversionUsage(signal?: AbortSignal): Promise<ConversionUsage> {
  return request('GET', '/conversion-usage', { signal })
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
