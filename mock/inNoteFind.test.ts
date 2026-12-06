import type { AddressInfo } from 'node:net'
import { afterEach, expect, it } from 'vitest'
import { createMockServer } from './server.mjs'

// --in-note-find (노트 안에서 찾기, FE #171, 계약 반영 전 가정). GET /features의 inNoteFindEnabled만 바꾼다
let server: ReturnType<typeof createMockServer> | undefined

async function features(options: Parameters<typeof createMockServer>[0] = {}) {
  server = createMockServer({ ...options, analysis: { debounceMs: 10_000, runMs: 20 } })
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const { accessToken } = (await (
    await fetch(`${base}/auth/dev/token`, { method: 'POST' })
  ).json()) as { accessToken: string }
  const res = await fetch(`${base}/features`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  return (await res.json()) as Record<string, unknown>
}

afterEach(async () => {
  if (server) await new Promise<void>((resolve) => server!.close(() => resolve()))
  server = undefined
})

it('옵션이 없으면 inNoteFindEnabled가 없고 응답이 옵션이 생기기 전과 같다', async () => {
  expect(await features()).toEqual({
    graphV2Enabled: false,
    graphV2StarfieldEnabled: false,
    graphV2SandEnabled: false,
  })
})

it('--in-note-find면 inNoteFindEnabled: true를 준다', async () => {
  expect(await features({ inNoteFind: true })).toEqual({
    graphV2Enabled: false,
    graphV2StarfieldEnabled: false,
    graphV2SandEnabled: false,
    inNoteFindEnabled: true,
  })
})
