// 가짜 서버(mock/server.mjs)를 띄워 받은 응답을 QueryClient 캐시에 넣는다. 브라우저 없이 화면을 정적으로 그려 볼 때 쓴다.
// 앱 tsconfig는 mock(.mjs, Node 타입)을 읽지 않으므로 경로를 값으로 넘겨 불러오고, 쓰는 부분만 타입을 적는다.
import { QueryClient } from '@tanstack/react-query'
import { keys } from '../data/queries'

/** createMockServer의 옵션 가운데 테스트가 쓰는 것 (mock/server.mjs 맨 위 주석) */
export interface MockOptions {
  connectionsHome?: boolean
  folderLink?: boolean
  /** 로그인 튜토리얼(FE #168)을 켠다 */
  loginTutorial?: boolean
  /** 노트 안에서 찾기(FE #171, 기능 플래그 in_note_find)를 켠다 */
  inNoteFind?: boolean
  noteCardLimit?: number
  /** 가져오기 변환(PDF 텍스트, docs #63)을 켠다 */
  conversion?: boolean
  /** 필기 변환(docs #73, 기능 플래그 convert_handwriting)을 켠다. 가져오기 변환도 함께 켜진다 */
  convertHandwriting?: boolean
  /** 계정의 한 달 필기 변환 쪽 수 한도 (시작값 0, 한도 없음) */
  conversionPageLimit?: number
  /** 이번 달에 이미 쓴 필기 변환 쪽 수의 시작값 (시작값 0) */
  conversionUsedPages?: number
  /** 외부 모델 회사 식별자(externalProvider)를 비운다: 서버가 필기 변환 요청을 503으로 거절하는 상태 */
  conversionNoProvider?: boolean
  /** 폴더 동기화 한도 (docs NoteLinkSyncLimits). 주지 않은 값은 시작값이다 */
  syncLimits?: Partial<
    Record<
      | 'maxFilesPerRequest'
      | 'maxRequestBytes'
      | 'maxNotes'
      | 'maxBodyChars'
      | 'maxAnalyzableChars'
      | 'maxFolderDepth'
      | 'maxNewTopicsPerRequest'
      | 'maxTopics',
      number
    >
  >
  /** 계정의 일괄 분석 대기 상한 (시작값 1000) */
  batchMaxWaiting?: number
  analysis?: { debounceMs?: number; runMs?: number }
}

interface MockServer {
  listen(port: number, host: string, onListening: () => void): void
  address(): { port: number }
  close(onClose: () => void): void
}

const SERVER_URL = new URL('../../mock/server.mjs', import.meta.url).href

export interface MockApi {
  /** 서버 주소와 개발용 액세스 토큰 (API 모듈을 이 서버에 직접 붙일 때) */
  url: string
  token: string
  call: <T = unknown>(method: string, path: string, body?: unknown) => Promise<T>
  /** 지금 서버 상태로 화면이 처음 받는 응답을 캐시에 넣은 QueryClient */
  seed: () => Promise<QueryClient>
  close: () => Promise<void>
}

export async function startMock(options: MockOptions = {}): Promise<MockApi> {
  const { createMockServer } = (await import(/* @vite-ignore */ SERVER_URL)) as {
    createMockServer: (options: MockOptions) => MockServer
  }
  const server = createMockServer({
    ...options,
    analysis: { debounceMs: 10_000, runMs: 15, ...options.analysis },
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  const token = (
    (await (await fetch(`${base}/auth/dev/token`, { method: 'POST' })).json()) as {
      accessToken: string
    }
  ).accessToken

  async function call<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` }
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    const res = await fetch(base + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const text = await res.text()
    if (!res.ok) throw new Error(`${method} ${path} ${res.status} ${text}`)
    return (text ? JSON.parse(text) : undefined) as T
  }

  async function seed(): Promise<QueryClient> {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const features = await call<Record<string, unknown>>('GET', '/features')
    qc.setQueryData(keys.features, features)
    qc.setQueryData(keys.capabilities, await call('GET', '/capabilities'))
    qc.setQueryData(keys.topics, await call('GET', '/topics'))
    qc.setQueryData(keys.openRecommendations, await call('GET', '/recommendations'))
    const notes = await call<{ notes: unknown[] }>('GET', '/notes')
    qc.setQueryData([...keys.noteLists, 'all'], notes.notes)
    qc.setQueryData(keys.notesIn(null), notes.notes)
    if (features.connectionsHomeEnabled || features.folderLinkEnabled)
      qc.setQueryData(keys.analysisProgress, await call('GET', '/analysis/progress'))
    return qc
  }

  return {
    url: base,
    token,
    call,
    seed,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  }
}

/** 분석 대기·진행이 모두 끝날 때까지 기다린다 */
export async function untilIdle(api: MockApi) {
  for (let i = 0; i < 300; i++) {
    const p = await api.call<{ runningCount: number; waitingCount: number }>(
      'GET',
      '/analysis/progress',
    )
    if (p.runningCount + p.waitingCount === 0) return
    await new Promise((r) => setTimeout(r, 10))
  }
  throw new Error('분석이 끝나지 않았다')
}

/**
 * 키워드를 함께 쓰는 두 노트를 만들고 추천 작업이 끝날 때까지 기다린다 (지어낸 글).
 * 쌍마다 다른 키워드를 주면 다른 쌍의 노트와는 이어지지 않는다
 */
export async function notePairWithConnections(
  api: MockApi,
  titles: [string, string],
  keywords: readonly string[] = ['가나', '다라', '마바'],
) {
  const body = keywords.map((k) => `**${k}**는 이렇다.`).join('\n\n')
  const a = await api.call<{ id: string }>('POST', '/notes', { title: titles[0], body })
  await api.call('POST', '/notes', { title: titles[1], body })
  const job = await api.call<{ id: string }>('POST', `/notes/${a.id}/recommendation-jobs`)
  for (let i = 0; i < 200; i++) {
    const now = await api.call<{ status: string }>('GET', `/recommendation-jobs/${job.id}`)
    if (now.status === 'completed') return
    await new Promise((r) => setTimeout(r, 10))
  }
  throw new Error('추천 작업이 끝나지 않았다')
}
