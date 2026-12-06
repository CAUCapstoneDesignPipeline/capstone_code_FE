import { ApiError, isApiError, isErrorBody } from './errors'
import type { TokenResponse } from './types'

export type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

/** 이 시간 안에 응답이 끝나지 않으면 NETWORK_ERROR로 본다 (서버가 멈춰도 화면이 계속 기다리지 않게) */
export const REQUEST_TIMEOUT_MS = 10_000

export interface RequestOptions {
  query?: Record<string, string | undefined>
  body?: unknown
  signal?: AbortSignal
  /** false면 Authorization 헤더를 붙이지 않고 401에 refresh도 하지 않는다 (로그인 전에 부르는 /auth/*) */
  auth?: boolean
  /** true면 성공 응답 본문을 파일(BlobResponse)로 읽는다 (내보내기 zip). 실패 응답은 늘 JSON 오류다 */
  blob?: boolean
  /** 이 시간 안에 응답이 끝나지 않으면 NETWORK_ERROR. 없으면 REQUEST_TIMEOUT_MS (파일 올리기·내려받기처럼 오래 걸리는 요청에 늘려 쓴다) */
  timeoutMs?: number
}

/** 파일로 받은 응답. filename은 Content-Disposition에 있을 때만 */
export interface BlobResponse {
  blob: Blob
  filename?: string
}

/** Content-Disposition의 파일 이름. filename*(UTF-8)을 먼저 보고 없으면 filename */
function dispositionFilename(header: string | null): string | undefined {
  if (!header) return undefined
  const star = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(header)?.[1]
  if (star) {
    try {
      return decodeURIComponent(star.trim())
    } catch {
      // 잘못된 인코딩이면 아래 filename을 본다
    }
  }
  const plain = /filename\s*=\s*"?([^";]+)"?/i.exec(header)?.[1]
  return plain?.trim() || undefined
}

// --- 로그인 상태 (docs/api/rules.md "로그인과 소유 · FE") ---
// 액세스 토큰은 메모리에만 둔다. localStorage·sessionStorage에 넣지 않는다.

let accessToken: string | null = null
let refreshing: Promise<TokenResponse> | null = null
const sessionListeners = new Set<(session: TokenResponse | null) => void>()

export function getAccessToken(): string | null {
  return accessToken
}

/** 로그인(refresh·개발용 토큰)으로 받은 토큰을 쓰기 시작하거나, null로 로그아웃한다. 구독자에게 알린다. */
export function setSession(session: TokenResponse | null) {
  accessToken = session?.accessToken ?? null
  sessionListeners.forEach((l) => l(session))
}

/** 로그인·로그아웃·로그인 만료(null)를 듣는다 */
export function onSessionChange(listener: (session: TokenResponse | null) => void) {
  sessionListeners.add(listener)
  return () => {
    sessionListeners.delete(listener)
  }
}

/**
 * refresh 쿠키로 새 액세스 토큰을 받는다. 실패하면 UNAUTHENTICATED.
 * refresh 토큰은 쓸 때마다 바뀌므로 한 탭 안에서는 요청 하나를 같이 기다리고,
 * 여러 탭 사이에서는 navigator.locks로 한 번에 하나만 보낸다 (먼저 끝난 탭이 심은 새 쿠키를 다음 탭이 쓴다).
 */
export function refreshSession(): Promise<TokenResponse> {
  refreshing ??= withRefreshLock(() =>
    request<TokenResponse>('POST', '/auth/refresh', { auth: false }),
  )
    .then(
      (session) => {
        setSession(session)
        return session
      },
      (e: unknown) => {
        if (isApiError(e, 'UNAUTHENTICATED')) setSession(null)
        throw e
      },
    )
    .finally(() => {
      refreshing = null
    })
  return refreshing
}

function withRefreshLock<T>(fn: () => Promise<T>): Promise<T> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks
  return locks ? locks.request('capstone-auth-refresh', fn) : fn()
}

// --- 가로채기 (로그인 튜토리얼의 예시 작업 공간) ---

/** 가로채기 처리기가 보는 요청 */
export interface InterceptedRequest {
  method: Method
  path: string
  query?: RequestOptions['query']
  body?: unknown
  /** 호출한 쪽의 취소. 처리기가 만든 스트림도 이것으로 끊는다 */
  signal?: AbortSignal
}

/** 맡을 요청이면 fetch 대신 쓸 응답을, 아니면 null을 돌려준다 */
export type RequestInterceptor = (request: InterceptedRequest) => Promise<Response> | null

let interceptor: RequestInterceptor | null = null

/**
 * 가로채기 처리기를 등록하고, 푸는 함수를 돌려준다. 하나만 둔다. 등록된 것이 없으면 모든 요청이 fetch로 나간다.
 * 튜토리얼 처리기는 한 번 등록하면 풀지 않는다 (닫힌 뒤 남은 예시 요청도 서버로 보내지 않게)
 */
export function registerRequestInterceptor(next: RequestInterceptor): () => void {
  interceptor = next
  return () => {
    if (interceptor === next) interceptor = null
  }
}

// --- 요청 ---

function baseUrl(): string {
  const url = import.meta.env.VITE_API_BASE_URL
  if (!url) throw new Error('VITE_API_BASE_URL이 없습니다. .env.example을 .env.local로 복사하세요.')
  return url.replace(/\/+$/, '')
}

export function buildUrl(path: string, query?: RequestOptions['query']): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined) params.set(key, value)
  }
  const qs = params.toString()
  return `${baseUrl()}${path}${qs ? `?${qs}` : ''}`
}

async function readJson(res: Response): Promise<unknown> {
  const text = await res.text()
  if (!text) return undefined
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

/**
 * 요청 하나를 보내고 성공 응답 본문을 돌려준다. 204면 undefined.
 * 실패는 모두 ApiError로 던진다. 요청 취소(AbortError)만 그대로 던진다.
 * REQUEST_TIMEOUT_MS 안에 끝나지 않으면 NETWORK_ERROR.
 * 로그인이 필요한 요청이 UNAUTHENTICATED를 받으면 refresh를 한 번 하고 다시 보낸다.
 */
export async function request<T>(
  method: Method,
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const auth = options.auth ?? true
  const sentToken = accessToken
  try {
    return await send<T>(method, path, options, auth ? sentToken : null)
  } catch (e) {
    if (!auth || !isApiError(e, 'UNAUTHENTICATED')) throw e
    // 그 사이 다른 요청이 이미 새 토큰을 받았으면 refresh 없이 그 토큰으로 다시 보낸다.
    if (accessToken === null || accessToken === sentToken) await refreshSession()
    return send<T>(method, path, options, accessToken)
  }
}

async function send<T>(
  method: Method,
  path: string,
  { query, body, signal, blob, timeoutMs }: RequestOptions,
  token: string | null,
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: blob
      ? 'application/zip, application/octet-stream, application/json'
      : 'application/json',
  }
  // FormData(파일 올리기)는 브라우저가 boundary를 붙인 Content-Type을 정하게 둔다
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData
  if (body !== undefined && !isForm) headers['Content-Type'] = 'application/json'
  if (token) headers.Authorization = `Bearer ${token}`

  // 호출한 쪽의 취소(signal)와 시간 제한 중 먼저 오는 쪽으로 끊는다.
  const timeout = AbortSignal.timeout(timeoutMs ?? REQUEST_TIMEOUT_MS)
  let res: Response
  let data: unknown
  try {
    res = await (interceptor?.({ method, path, query, body, signal }) ??
      fetch(buildUrl(path, query), {
        method,
        headers,
        body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        // refresh 쿠키(Path=/api/auth)는 /auth/* 요청에만 필요하다.
        credentials: path.startsWith('/auth/') ? 'include' : 'same-origin',
      }))
    if (res.status === 204) return undefined as T
    if (blob && res.ok) {
      const file: BlobResponse = {
        blob: await readBlob(res),
        filename: dispositionFilename(res.headers.get('Content-Disposition')),
      }
      return file as T
    }
    data = await readJson(res)
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e
    if (isApiError(e)) throw e
    if (e instanceof DOMException && e.name === 'TimeoutError') {
      throw new ApiError('NETWORK_ERROR', '서버가 응답하지 않습니다.', 0)
    }
    throw new ApiError('NETWORK_ERROR', '서버에 연결할 수 없습니다.', 0)
  }

  if (res.ok) return data as T
  throw errorFrom(method, path, res.status, data)
}

/**
 * 성공 응답의 본문을 파일로 끝까지 받는다. 서버가 보내는 도중에 실패하면 오류 본문 없이 연결을 끊으므로(내보내기 zip),
 * 받다가 끊기면 잘린 파일을 돌려주지 않고 NETWORK_ERROR로 던진다. 상태는 받은 응답의 것이라 연결 실패(0)와 가를 수 있다
 */
async function readBlob(res: Response): Promise<Blob> {
  try {
    return await res.blob()
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e
    throw new ApiError('NETWORK_ERROR', '받는 도중 연결이 끊겼습니다.', res.status)
  }
}

/** 실패 응답 본문을 ApiError로 바꾼다 */
function errorFrom(method: Method, path: string, status: number, data: unknown): ApiError {
  if (isErrorBody(data)) {
    const { code, message, details } = data.error
    return new ApiError(code, message, status, details)
  }
  // 계약의 Error 모양이 아닌 응답. BE와 공유할 수 있게 콘솔에 남긴다.
  console.warn('[api] 계약과 다른 오류 응답', method, path, status, data)
  return new ApiError('INTERNAL', '일시적인 오류가 발생했습니다. 잠시 후 다시 시도하세요.', status)
}

/**
 * 본문을 스트림으로 읽는 요청 (SSE, 추천 챗봇). 2xx면 본문을 읽지 않은 Response를 돌려준다.
 * 실패 응답·연결 실패는 request와 같이 ApiError로 던지고, 요청 취소(AbortError)는 그대로 던진다.
 * 로그인이 필요한데 UNAUTHENTICATED를 받으면 refresh를 한 번 하고 다시 보낸다.
 * 응답이 길어(최대 3분) 시간 제한은 두지 않는다. 끊는 것은 signal로 한다.
 */
export async function openStream(
  method: Method,
  path: string,
  options: Pick<RequestOptions, 'body' | 'signal'> = {},
): Promise<Response> {
  const sentToken = accessToken
  try {
    return await sendStream(method, path, options, sentToken)
  } catch (e) {
    if (!isApiError(e, 'UNAUTHENTICATED')) throw e
    if (accessToken === null || accessToken === sentToken) await refreshSession()
    return sendStream(method, path, options, accessToken)
  }
}

async function sendStream(
  method: Method,
  path: string,
  { body, signal }: Pick<RequestOptions, 'body' | 'signal'>,
  token: string | null,
): Promise<Response> {
  const headers: Record<string, string> = { Accept: 'text/event-stream' }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (token) headers.Authorization = `Bearer ${token}`
  let res: Response
  try {
    res = await (interceptor?.({ method, path, body, signal }) ??
      fetch(buildUrl(path), {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal,
        credentials: 'same-origin',
      }))
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e
    throw new ApiError('NETWORK_ERROR', '서버에 연결할 수 없습니다.', 0)
  }
  if (res.ok) return res
  let data: unknown
  try {
    data = await readJson(res)
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e
    if (isApiError(e)) throw e
    throw new ApiError('NETWORK_ERROR', '서버에 연결할 수 없습니다.', 0)
  }
  throw errorFrom(method, path, res.status, data)
}
