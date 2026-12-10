import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ChatMarkdown } from './ChatMarkdown'

const html = (text: string, wordClassName?: string) =>
  renderToStaticMarkup(<ChatMarkdown text={text} wordClassName={wordClassName} />)

/** 그려진 HTML의 요소 이름들 */
const tagNames = (out: string) => [...out.matchAll(/<([a-z][a-z0-9]*)/g)].map((m) => m[1])

/** 챗봇 답에서 나와도 되는 요소. 이 밖의 요소(script·img·iframe 등)가 있으면 주입이다 */
const ALLOWED = new Set([
  'div',
  'p',
  'strong',
  'em',
  'del',
  'code',
  'pre',
  'a',
  'ul',
  'ol',
  'li',
  'blockquote',
  'hr',
  'br',
  'span',
])

/** 어떤 요소에도 이벤트 속성(onerror 등)이나 javascript: 주소가 없어야 한다 */
function expectNoInjection(out: string) {
  for (const name of tagNames(out))
    expect(ALLOWED.has(name), `허용하지 않은 요소 <${name}>`).toBe(true)
  const tags = [...out.matchAll(/<[a-z][^>]*>/g)].map((m) => m[0])
  for (const tag of tags) expect(tag).not.toMatch(/\s(on[a-z]+|src|srcdoc)\s*=/i)
  for (const m of out.matchAll(/href="([^"]*)"/g)) expect(m[1]).toMatch(/^https?:\/\//)
}

describe('ChatMarkdown 서식', () => {
  it('굵게·기울임·취소선·코드를 서식으로 보이고 표시 기호는 보이지 않는다', () => {
    const out = html('**굵게** 와 *기울임* 과 ~~취소~~ 와 `코드`')
    expect(out).toContain('<strong>굵게</strong>')
    expect(out).toContain('<em>기울임</em>')
    expect(out).toContain('<del>취소</del>')
    expect(out).toMatch(/<code class="[^"]*">코드<\/code>/)
    expect(out).not.toContain('**')
    expect(out).not.toContain('`')
  })

  it('- 목록과 번호 목록이 목록이 된다', () => {
    const bullets = html('- 하나\n- 둘\n- **셋**')
    expect(bullets).toMatch(
      /<ul[^>]*><li[^>]*><p[^>]*>하나<\/p><\/li><li[^>]*><p[^>]*>둘<\/p><\/li>/,
    )
    expect(bullets).toContain('<strong>셋</strong>')
    expect(bullets).not.toContain('- ')

    const numbered = html('1. 가\n2. 나')
    expect(numbered).toMatch(/<ol[^>]*>/)
    expect(numbered.match(/<li/g)).toHaveLength(2)
    expect(html('3. 가\n4. 나')).toContain('start="3"')
  })

  it('운영에서 본 답(굵은 말머리 + 목록)을 서식으로 보인다', () => {
    const out = html(
      '쉽게 풀면 이렇습니다.\n\n**핵심**\n\n- 공유 자원을 오래 붙잡지 않는다\n- 대기열이 길어지면 **늦춘다**',
    )
    expect(out).toContain('<strong>핵심</strong>')
    expect(out.match(/<li/g)).toHaveLength(2)
    expect(out.match(/<p/g)).toHaveLength(4)
    expect(out).not.toContain('**')
  })

  it('중첩 목록·인용·코드 블록·구분선·제목', () => {
    expect(html('- 위\n  - 아래')).toMatch(/<ul[^>]*><li[^>]*><p[^>]*>위<\/p><ul/)
    expect(html('> 인용 글\n> 둘째 줄')).toMatch(/<blockquote[^>]*><p[^>]*>인용 글\n둘째 줄<\/p>/)
    expect(html('```js\nconst a = 1\n```')).toMatch(/<pre[^>]*><code>const a = 1<\/code><\/pre>/)
    expect(html('---')).toContain('<hr')
    // 제목은 요소 위계를 만들지 않고 굵은 문단으로 (말풍선 안이다)
    expect(html('## 제목')).toMatch(/<p[^>]*>제목<\/p>/)
    expect(tagNames(html('## 제목'))).not.toContain('h2')
    expect(html('## 제목 ##')).toMatch(/<p[^>]*>제목<\/p>/)
    expect(html('제목\n---')).toMatch(/<p[^>]*>제목<\/p>/)
  })

  it('이스케이프와 줄바꿈', () => {
    expect(html('\\*별\\*')).toContain('*별*')
    expect(html('첫째\n둘째')).toMatch(/첫째\n둘째/)
    expect(html('첫째  \n둘째')).toContain('<br')
  })

  it('받는 중인 답이면 단어마다 효과 클래스를 입힌다 (서식 안의 글자도)', () => {
    const out = html('**굵은 글** 뒤', 'w')
    expect(out).toContain('<strong><span class="w">굵은</span> <span class="w">글</span></strong>')
    expect(html('**굵은 글**')).not.toContain('class="w"')
  })

  it('빈 글은 빈 상자만 낸다', () => {
    expect(html('')).toMatch(/^<div[^>]*><\/div>$/)
  })
})

describe('ChatMarkdown 받는 중(닫히지 않은 마크다운)', () => {
  const ANSWER =
    '쉽게 풀면 **이렇게** 됩니다.\n\n- 첫째 *항목*\n- 둘째 `코드` [링크](https://example.com/a)\n\n> 인용\n\n```\nx = 1\n```\n\n1. 가\n2. 나\n'

  it('답을 한 글자씩 받는 모든 중간 상태에서 던지지 않고 허용한 요소만 낸다', () => {
    for (let i = 0; i <= ANSWER.length; i++) {
      const out = html(ANSWER.slice(0, i), 'w')
      expectNoInjection(out)
      // 열린 따옴표·요소 없이 닫힌 태그로 끝난다
      expect(out.startsWith('<div')).toBe(true)
      expect(out.endsWith('</div>')).toBe(true)
    }
  })

  it('닫히지 않은 서식은 글자로 보이다가 닫히면 서식이 된다', () => {
    expect(html('**굵')).not.toContain('<strong')
    expect(html('**굵')).toContain('**굵')
    expect(html('**굵**')).toContain('<strong>굵</strong>')
    expect(html('`코')).not.toContain('<code')
    expect(html('[링크](https://exam')).not.toContain('<a ')
  })

  it('열린 코드 블록은 받은 데까지 코드 블록으로 보인다', () => {
    expect(html('```\nx = 1')).toMatch(/<pre[^>]*><code>x = 1<\/code><\/pre>/)
  })

  it('목록 표시만 온 상태도 깨지지 않는다', () => {
    for (const partial of ['-', '- ', '- **', '1.', '> ', '#', '# ', '---', '|a|']) {
      expectNoInjection(html(partial))
    }
  })

  it('아주 깊이 겹친 인용·목록은 서식 없이 글자로 보여 화면이 무거워지지 않는다', () => {
    const deep = '> '.repeat(300) + '끝'
    const out = html(deep)
    expect(out).toContain('끝')
    expect(out.match(/<blockquote/g)!.length).toBeLessThan(10)
  })
})

describe('ChatMarkdown HTML 주입 차단', () => {
  const ATTACKS: [string, string][] = [
    ['script 요소', '<script>alert(1)</script>'],
    ['문단 안의 script', '앞 <script>alert(1)</script> 뒤'],
    ['img onerror', '<img src=x onerror=alert(1)>'],
    ['굵게 안의 img onerror', '**<img src=x onerror=alert(1)>**'],
    ['목록 안의 img onerror', '- <img src=x onerror=alert(1)>'],
    ['인용 안의 iframe', '> <iframe src="https://evil.example"></iframe>'],
    ['svg onload', '<svg onload=alert(1)>'],
    ['HTML 링크', '<a href="javascript:alert(1)">눌러</a>'],
    ['javascript 링크', '[눌러](javascript:alert(1))'],
    ['대소문자를 섞은 javascript 링크', '[눌러](JaVaScRiPt:alert(1))'],
    ['개행으로 쪼갠 javascript 링크', '[눌러](java\tscript:alert(1))'],
    ['data 링크', '[눌러](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)'],
    ['vbscript 링크', '[눌러](vbscript:msgbox(1))'],
    ['javascript 이미지', '![x](javascript:alert(1))'],
    ['외부 이미지(추적)', '![x](https://tracker.example/p.png)'],
    ['javascript 자동 링크', '<javascript:alert(1)>'],
    ['코드 안의 script', '`<script>alert(1)</script>`'],
    ['코드 블록 안의 script', '```html\n<script>alert(1)</script>\n```'],
    ['표 안의 img', '| a |\n|---|\n| <img src=x onerror=alert(1)> |'],
    ['HTML 주석·CDATA', '<!-- x --><![CDATA[<script>alert(1)</script>]]>'],
    ['이벤트 속성을 단 닫힌 태그', '<div onclick="alert(1)">x</div>'],
  ]

  it.each(ATTACKS)('%s: 요소나 이벤트 속성이 되지 않는다', (_name, attack) => {
    expectNoInjection(html(attack))
    expectNoInjection(html(attack, 'w'))
    expectNoInjection(html(`**굵게** 와\n\n- ${attack}\n\n${attack}`))
  })

  it('HTML은 글자로 이스케이프되어 그대로 보인다', () => {
    const out = html('<script>alert(1)</script>')
    expect(out).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(out).not.toContain('<script')
    expect(html('<img src=x onerror=alert(1)>')).toContain('&lt;img src=x onerror=alert(1)&gt;')
  })

  it('javascript: 링크는 링크가 되지 않고 원문 글자로 보인다', () => {
    const out = html('[눌러](javascript:alert(1))')
    expect(out).not.toContain('<a ')
    expect(out).toContain('[눌러](javascript:alert(1))')
  })

  it('이미지는 그리지도 불러오지도 않고 원문 글자로 보인다', () => {
    const out = html('![x](https://tracker.example/p.png)')
    expect(out).not.toContain('<img')
    expect(out).toContain('![x](https://tracker.example/p.png)')
  })

  it('http·https 링크만 새 탭 링크가 된다 (opener를 넘기지 않는다)', () => {
    const out = html('[문서](https://example.com/a?b=1) 와 https://example.org/x')
    expect(out).toContain('href="https://example.com/a?b=1"')
    expect(out).toContain('href="https://example.org/x"')
    expect(out.match(/rel="noopener noreferrer"/g)).toHaveLength(2)
    expect(out.match(/target="_blank"/g)).toHaveLength(2)
  })
})
