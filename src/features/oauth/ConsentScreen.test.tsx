import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import { useMutation, useQuery } from '@tanstack/react-query'
import { ApiError } from '../../api'
import { ConsentScreen } from './ConsentScreen'

vi.mock('@tanstack/react-query', () => ({ useQuery: vi.fn(), useMutation: vi.fn() }))
vi.mock('../auth/authContext', () => ({
  useAuth: () => ({ user: { email: 'fixture@example.test' } }),
}))
const data = {
  clientName: 'Fixture client',
  redirectHost: '127.0.0.1',
  localClient: true,
  scopes: ['capstone:read', 'capstone:write'],
  expiresAt: '2099-01-01T00:00:00Z',
}
beforeEach(() => {
  vi.mocked(useQuery).mockReturnValue({ data, error: null, isPending: false } as never)
  vi.mocked(useMutation).mockReturnValue({
    error: null,
    isPending: false,
    isSuccess: false,
    mutate: vi.fn(),
  } as never)
})
it.each(['조회', '결정'])(
  '%s가 NOT_FOUND이면 예전 요청 정보·허용 버튼을 숨기고 다시 연결을 안내한다',
  (source) => {
    const error = new ApiError('NOT_FOUND', '없는 요청입니다.', 404)
    if (source === '조회')
      vi.mocked(useQuery).mockReturnValue({ data, error, isPending: false } as never)
    else
      vi.mocked(useMutation).mockReturnValue({
        error,
        isPending: false,
        isSuccess: false,
        mutate: vi.fn(),
      } as never)
    const html = renderToStaticMarkup(<ConsentScreen requestId="fixture-request" />)
    expect(html).toContain('Claude에서 다시 연결하세요')
    expect(html).not.toContain('Fixture client')
    expect(html).not.toMatch(/<button[^>]*>허용<\/button>/)
  },
)
it('유효한 요청에는 허용·거부와 요청 권한을 표시한다', () => {
  const html = renderToStaticMarkup(<ConsentScreen requestId="fixture-request" />)
  expect(html).toContain('Fixture client')
  expect(html).toMatch(/<button[^>]*>허용<\/button>/)
  expect(html).toMatch(/<button[^>]*>거부<\/button>/)
})
