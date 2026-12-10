// 챗봇 답의 마크다운을 화면 요소로 바꾼다 (Q-09).
// 노트 본문(editorExtensions.ts)이 쓰는 마크다운 파서(@codemirror/lang-markdown의 markdownLanguage, GFM)를 그대로 쓰고,
// 파서가 낸 문법 트리에서 React 요소를 직접 만든다. HTML 문자열을 만들지도 dangerouslySetInnerHTML을 쓰지도 않으므로
// 답에 든 `<script>`·`<img onerror>` 같은 HTML은 요소가 되지 못하고 글자로 보인다.
// 받는 중에 닫히지 않은 서식(`**굵`, 열린 코드 블록)은 파서가 일반 글자나 열린 블록으로 읽어 그대로 보이고, 닫히면 서식이 된다.
import { markdownLanguage } from '@codemirror/lang-markdown'
import type { SyntaxNode } from '@lezer/common'
import { Fragment, type ReactNode } from 'react'
import { toExternalLink } from '../../lib/externalUrl'
import styles from './ChatMarkdown.module.css'

interface Props {
  /** 챗봇 답 (마크다운 원문) */
  text: string
  /**
   * 받는 중인 답이면 글자를 단어로 나눠 이 클래스를 입힌다. 새로 붙은 단어만 흐림에서 또렷해지게 하려는 것이다.
   * 단어는 같은 자리의 요소로 이어지므로, 이미 보인 단어는 다시 움직이지 않는다.
   */
  wordClassName?: string
}

/** 이보다 깊이 겹친 블록(인용·목록)은 서식 없이 글자로 보인다. 아주 깊은 겹침으로 화면이 무거워지는 것을 막는다 */
const MAX_DEPTH = 6

/** 줄 앞에 붙는 표시. 글에서는 보이지 않는다 */
const LINE_MARKS = new Set(['ListMark', 'QuoteMark'])

/** 문법 트리를 훑으며 요소를 만드는 도구. 원문과 단어 효과를 함께 들고 다닌다 */
interface Ctx {
  src: string
  wordClassName?: string
}

export function ChatMarkdown({ text, wordClassName }: Props) {
  const tree = markdownLanguage.parser.parse(text)
  const ctx: Ctx = { src: text, wordClassName }
  return <div className={styles.markdown}>{blocks(tree.topNode, ctx, 0)}</div>
}

function children(node: SyntaxNode): SyntaxNode[] {
  const list: SyntaxNode[] = []
  for (let c = node.firstChild; c; c = c.nextSibling) list.push(c)
  return list
}

/** 줄을 이은 글의 들여쓰기·인용 표시 앞 공백을 걷어 낸다. 줄바꿈은 그대로 둔다 (문단은 pre-wrap) */
function tidy(text: string): string {
  return text.replace(/[ \t]*\n[ \t]*/g, '\n')
}

function words(text: string, ctx: Ctx): ReactNode {
  if (!ctx.wordClassName) return text
  return text.split(/(\s+)/).map((part, i) =>
    /^\s*$/.test(part) ? (
      part
    ) : (
      <span key={i} className={ctx.wordClassName}>
        {part}
      </span>
    ),
  )
}

function plain(from: number, to: number, ctx: Ctx): ReactNode {
  const text = tidy(ctx.src.slice(from, to))
  return text ? words(text, ctx) : null
}

/** 요소 배열에 key를 달아 낸다 (자리가 곧 key. 같은 자리의 요소는 받는 동안 이어진다) */
function keyed(items: ReactNode[]): ReactNode[] {
  return items.map((item, i) => <Fragment key={i}>{item}</Fragment>)
}

/** from 뒤에 이어진 공백(줄 앞 표시 `>` 뒤의 띄어쓰기)을 건너뛴 자리 */
function afterSpaces(src: string, from: number, limit: number): number {
  let at = from
  while (at < limit && (src[at] === ' ' || src[at] === '\t')) at++
  return at
}

/** node 안 [from, to) 범위를 글(인라인)로. 자식이 아닌 사이사이는 글자 그대로 */
function inline(node: SyntaxNode, from: number, to: number, ctx: Ctx): ReactNode[] {
  const out: ReactNode[] = []
  let pos = from
  for (const child of children(node)) {
    if (child.from < from || child.to > to) continue
    if (LINE_MARKS.has(child.name)) {
      if (child.from > pos) out.push(plain(pos, child.from, ctx))
      pos = Math.max(pos, afterSpaces(ctx.src, child.to, to))
      continue
    }
    if (child.from > pos) out.push(plain(pos, child.from, ctx))
    out.push(inlineNode(child, ctx))
    pos = Math.max(pos, child.to)
  }
  if (pos < to) out.push(plain(pos, to, ctx))
  return keyed(out)
}

/** 앞뒤 표시(`**`·`~~`)를 뺀 안쪽 범위. 짝이 안 맞으면 null */
function between(node: SyntaxNode, mark: string, closing = -1): [number, number] | null {
  const marks = children(node).filter((c) => c.name === mark)
  if (marks.length < 2) return null
  return [marks[0].to, marks.at(closing)!.from]
}

function inlineNode(node: SyntaxNode, ctx: Ctx): ReactNode {
  const literal = () => plain(node.from, node.to, ctx)
  switch (node.name) {
    case 'StrongEmphasis': {
      const range = between(node, 'EmphasisMark')
      return range ? <strong>{inline(node, range[0], range[1], ctx)}</strong> : literal()
    }
    case 'Emphasis': {
      const range = between(node, 'EmphasisMark')
      return range ? <em>{inline(node, range[0], range[1], ctx)}</em> : literal()
    }
    case 'Strikethrough': {
      const range = between(node, 'StrikethroughMark')
      return range ? <del>{inline(node, range[0], range[1], ctx)}</del> : literal()
    }
    case 'InlineCode': {
      const range = between(node, 'CodeMark')
      return range ? (
        <code className={styles.code}>{ctx.src.slice(range[0], range[1])}</code>
      ) : (
        literal()
      )
    }
    case 'Escape':
      // `\*` → `*`
      return ctx.src.slice(node.from + 1, node.to)
    case 'HardBreak':
      return <br />
    case 'Link': {
      const url = children(node).find((c) => c.name === 'URL')
      // 링크는 `[`, `]`, `(`, `)` 표시가 있다: 글자는 첫 두 표시 사이
      const range = between(node, 'LinkMark', 1)
      if (!url || !range) return literal()
      return link(ctx.src.slice(url.from, url.to), inline(node, range[0], range[1], ctx), literal())
    }
    case 'URL': {
      // 주소만 적은 글(GFM 자동 링크)
      const href = ctx.src.slice(node.from, node.to)
      return link(href, plain(node.from, node.to, ctx), literal())
    }
    case 'Autolink': {
      // `<https://…>`
      const url = children(node).find((c) => c.name === 'URL')
      if (!url) return literal()
      const href = ctx.src.slice(url.from, url.to)
      return link(href, plain(url.from, url.to, ctx), literal())
    }
    // HTMLTag·Comment·Image 등 그 밖의 인라인은 원문을 글자로 보인다.
    // 요소가 되지 않고, 그림은 불러오지도 않는다 (React가 글자를 이스케이프한다).
    default:
      return literal()
  }
}

/** http·https 주소만 링크로 연다. 그 밖(javascript:·data: 등)은 링크 없이 원문 글자다 */
function link(href: string, content: ReactNode, fallback: ReactNode): ReactNode {
  const safe = toExternalLink(href)
  if (!safe) return fallback
  return (
    <a href={safe.href} target="_blank" rel="noopener noreferrer" className={styles.link}>
      {content}
    </a>
  )
}

/** 블록 하나. 모르는 블록(표·HTML·링크 정의 등)은 원문을 글자 문단으로 보인다 */
function block(node: SyntaxNode, ctx: Ctx, depth: number): ReactNode {
  if (depth >= MAX_DEPTH)
    return <p className={styles.paragraph}>{plain(node.from, node.to, ctx)}</p>
  switch (node.name) {
    case 'Paragraph':
      return <p className={styles.paragraph}>{inline(node, node.from, node.to, ctx)}</p>
    case 'ATXHeading1':
    case 'ATXHeading2':
    case 'ATXHeading3':
    case 'ATXHeading4':
    case 'ATXHeading5':
    case 'ATXHeading6':
    case 'SetextHeading1':
    case 'SetextHeading2':
      return <p className={styles.heading}>{headingContent(node, ctx)}</p>
    case 'BulletList':
      return <ul className={styles.list}>{items(node, ctx, depth)}</ul>
    case 'OrderedList': {
      // 시작 번호는 첫 항목의 번호를 따른다
      const first = children(node)[0]?.firstChild
      const start =
        first?.name === 'ListMark' ? parseInt(ctx.src.slice(first.from, first.to), 10) : 1
      return (
        <ol
          className={styles.list}
          start={Number.isFinite(start) && start !== 1 ? start : undefined}
        >
          {items(node, ctx, depth)}
        </ol>
      )
    }
    case 'Blockquote':
      return <blockquote className={styles.quote}>{blocks(node, ctx, depth + 1)}</blockquote>
    case 'FencedCode':
    case 'CodeBlock': {
      const code = children(node).filter((c) => c.name === 'CodeText')
      const text = code.map((c) => ctx.src.slice(c.from, c.to)).join('\n')
      return (
        <pre className={styles.codeBlock}>
          <code>{text}</code>
        </pre>
      )
    }
    case 'HorizontalRule':
      return <hr className={styles.rule} />
    default:
      return <p className={styles.paragraph}>{plain(node.from, node.to, ctx)}</p>
  }
}

/** 제목: 앞의 `#`(ATX)이나 뒤의 밑줄 줄(Setext)과 닫는 `#`을 뺀 글 */
function headingContent(node: SyntaxNode, ctx: Ctx): ReactNode[] {
  const marks = children(node).filter((c) => c.name === 'HeaderMark')
  const first = marks[0]
  let from = node.from
  let to = node.to
  if (first && first.from === node.from) {
    from = afterSpaces(ctx.src, first.to, node.to)
    if (marks.length > 1) to = marks[marks.length - 1].from
  } else if (first) {
    to = first.from
  }
  while (to > from && /\s/.test(ctx.src[to - 1])) to--
  return inline(node, from, to, ctx)
}

function items(list: SyntaxNode, ctx: Ctx, depth: number): ReactNode[] {
  return children(list)
    .filter((c) => c.name === 'ListItem')
    .map((item, i) => (
      <li key={i} className={styles.item}>
        {blocks(item, ctx, depth + 1)}
      </li>
    ))
}

/** 컨테이너(문서·목록 항목·인용)의 블록들. `-`·`>` 같은 줄 앞 표시는 건너뛴다 */
function blocks(node: SyntaxNode, ctx: Ctx, depth: number): ReactNode[] {
  const out: ReactNode[] = []
  for (const child of children(node)) {
    if (LINE_MARKS.has(child.name)) continue
    // 할 일 항목(`- [ ] 글`)은 안에 문단 없이 글이 바로 있다
    out.push(
      child.name === 'Task' ? (
        <p className={styles.paragraph}>{inline(child, child.from, child.to, ctx)}</p>
      ) : (
        block(child, ctx, depth)
      ),
    )
  }
  return out.map((b, i) => <Fragment key={i}>{b}</Fragment>)
}
