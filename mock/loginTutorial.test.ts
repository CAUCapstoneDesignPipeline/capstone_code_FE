import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { createMockServer } from './server.mjs'

// --login-tutorial (로그인 튜토리얼, FE #168 제안). 응답 모양은 src/api/features.ts의 Features·DeveloperFeature를 따른다.
type Flag = { key: string; enabled: boolean; audience?: string }

let server: ReturnType<typeof createMockServer> | undefined
let base = ''
let token = ''

async function start(options: Parameters<typeof createMockServer>[0] = {}) {
  server = createMockServer({
    ...options,
    analysis: { debounceMs: 10_000, runMs: 20, ...options.analysis },
  })
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  token = (
    (await (await fetch(`${base}/auth/dev/token`, { method: 'POST' })).json()) as {
      accessToken: string
    }
  ).accessToken
}

afterEach(async () => {
  if (server) await new Promise<void>((resolve) => server!.close(() => resolve()))
  server = undefined
})

async function call<T = any>(method: string, path: string, body?: unknown) {
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const res = await fetch(base + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  return { status: res.status, data: (text ? JSON.parse(text) : undefined) as T }
}

const setFlag = (body: unknown) => call<Flag>('PUT', '/developer/features/login_tutorial', body)

describe('--login-tutorial 없이 (기존 응답)', () => {
  it('GET /features에 loginTutorialEnabled가 없고 응답이 옵션이 생기기 전과 같다', async () => {
    await start()
    const { status, data } = await call('GET', '/features')
    expect(status).toBe(200)
    expect(data).toEqual({
      graphV2Enabled: false,
      graphV2StarfieldEnabled: false,
      graphV2SandEnabled: false,
    })
  })

  it('다른 옵션만 켜도 loginTutorialEnabled와 login_tutorial 행이 없다', async () => {
    await start({ reminder: true, folderLink: true })
    expect((await call('GET', '/features')).data).not.toHaveProperty('loginTutorialEnabled')
    const keys = (await call<{ features: Flag[] }>('GET', '/developer/features')).data.features.map(
      (f) => f.key,
    )
    expect(keys).toEqual(['reminder', 'folder_link'])
    expect((await setFlag({ enabled: true })).status).toBe(404)
  })

  it('개발자 플래그 경로는 옵션이 없으면 그대로 개발자 전용이다', async () => {
    await start()
    expect((await call('GET', '/developer/features')).status).toBe(403)
  })
})

describe('--login-tutorial', () => {
  it('켜진 채로 시작해 GET /features에 loginTutorialEnabled: true가 온다', async () => {
    await start({ loginTutorial: true })
    const { data } = await call('GET', '/features')
    expect(data).toMatchObject({ loginTutorialEnabled: true, graphV2Enabled: false })
  })

  it('개발자 플래그 목록 맨 앞쪽에 login_tutorial 행이 있다 (audience developers)', async () => {
    await start({ loginTutorial: true })
    const { status, data } = await call<{ features: Flag[] }>('GET', '/developer/features')
    expect(status).toBe(200)
    const row = data.features.find((f) => f.key === 'login_tutorial')
    expect(row).toMatchObject({ enabled: true, audience: 'developers' })
    // 다른 옵션이 없으면 이 행뿐이다
    expect(data.features).toHaveLength(1)
  })

  it('PUT으로 audience를 전체로 넓히고, 끄면 developers로 돌아가며 loginTutorialEnabled가 사라진다', async () => {
    await start({ loginTutorial: true })
    expect((await setFlag({ enabled: true, audience: 'all' })).data).toMatchObject({
      enabled: true,
      audience: 'all',
    })
    expect((await call('GET', '/features')).data).toHaveProperty('loginTutorialEnabled', true)
    expect((await setFlag({ enabled: false, audience: 'all' })).data).toMatchObject({
      enabled: false,
      audience: 'developers',
    })
    const features = (await call('GET', '/features')).data
    expect(features).not.toHaveProperty('loginTutorialEnabled')
    // 끈 뒤의 응답은 옵션이 없을 때와 같다
    expect(features).toEqual({
      graphV2Enabled: false,
      graphV2StarfieldEnabled: false,
      graphV2SandEnabled: false,
    })
  })

  it('틀린 본문은 400이고 다른 key에 audience를 보내면 400이다', async () => {
    await start({ loginTutorial: true, graphV2: 'default' })
    expect((await setFlag({ enabled: 'yes' })).status).toBe(400)
    expect((await setFlag({ enabled: true, audience: 'nobody' })).status).toBe(400)
    const other = await call('PUT', '/developer/features/graph_v2', {
      enabled: true,
      audience: 'all',
    })
    expect(other.status).toBe(400)
  })

  it('다른 기능 플래그와 따로 움직인다', async () => {
    await start({ loginTutorial: true, reminder: true })
    await setFlag({ enabled: false })
    const features = (await call('GET', '/features')).data
    expect(features).toHaveProperty('reminderEnabled', true)
    expect(features).not.toHaveProperty('loginTutorialEnabled')
  })
})
