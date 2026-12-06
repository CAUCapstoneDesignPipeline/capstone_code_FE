import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { CandidateCountBadge, CountBadge, MissingBadge } from './Badge'

describe('숫자 배지', () => {
  it('까만 배지는 화면 낭독기에 "확인할 연결 N개"로 읽히고 브라우저 기본 툴팁을 쓰지 않는다', () => {
    const html = renderToStaticMarkup(<CandidateCountBadge count={3} />)
    expect(html).toContain('<span aria-hidden="true">3</span>')
    expect(html).toContain('확인할 연결 3개')
    expect(html).not.toContain('title=')
    expect(html).not.toContain('답 대기 추천')
  })

  it('회색 배지는 label을 주면 그 뜻을 읽히고, 없으면 숫자만 보인다', () => {
    expect(renderToStaticMarkup(<CountBadge count={4} label="연결 4개" />)).toContain('연결 4개')
    expect(renderToStaticMarkup(<CountBadge count={4} />)).toMatch(
      /^<span class="[^"]+">4<\/span>$/,
    )
  })
})

describe('사라진 노트 배지', () => {
  it('글자로 보이고 화면 낭독기에는 뜻을 풀어 읽힌다', () => {
    const html = renderToStaticMarkup(<MissingBadge />)
    expect(html).toContain('<span aria-hidden="true">사라짐</span>')
    expect(html).toContain('연결한 폴더에서 이 파일이 보이지 않음')
  })
})
