// 노트 안에서 찾기의 일치기 (FE #171, OCR 제안서 5.7절). 찾기·세기·다음/이전·순번·강조·바꾸기·사이드바에서 온 이동이
// 모두 이것 하나로 일치를 정한다.
//
// 규칙은 사이드바 검색(서버, docs F-SRCH-01: NFC로 맞춘 검색어를 toLowerCase한 뒤 제목·본문의 부분 일치)과 같다.
// - 원문(NFC로 저장됨)을 코드 단위로 그대로 견준다. 원문을 정규화하지 않으므로 위치가 원문과 1:1이다.
//   @codemirror/search의 SearchCursor처럼 NFKD로 풀지 않는다 ("하"가 "한"의 앞부분에, "g"가 "㎏"에, "1"이 "①"에 맞지 않는다).
// - 대소문자 무시는 원문과 검색어를 같은 방식으로 toLowerCase한다 (그리스어 끝 시그마 ς는 σ로 맞춘다). 길이가 달라지는 글자(İ → i̇)만은 접지 않고 그대로 둔다.
//   그래야 위치가 1:1로 남는다. 그 글자 하나만 서버와 다르다 (서버는 "İ"를 "i"로도 찾는다).
// - 일치는 앞에서부터 겹치지 않게 센다 ("aaa"에서 "aa"는 한 번). 바꾸기와 같은 수다.
//
// 일치 목록은 (문서, 검색어, 대소문자 구분)마다 캐시한다. 앞에서부터 필요한 만큼만 훑고 이어서 훑으므로
// 다음·이전·순번·강조가 매번 문서를 처음부터 훑지 않는다.
import type { Text } from '@codemirror/state'

export interface MatchRange {
  from: number
  to: number
}

/** 찾기 창의 검색어. search는 NFC로 맞춘 값이다 (inNoteFind.ts makeQuery) */
export interface FindQuery {
  readonly search: string
  readonly caseSensitive: boolean
}

/** 일치를 셀 때의 상한. 넘으면 "1000개 이상"으로 보인다 */
export const COUNT_LIMIT = 1000
/** 일치를 한 번 셀 때 쓸 수 있는 시간 (ms). 넘으면 거기까지 센 수에 "이상"을 붙인다 */
export const COUNT_BUDGET_MS = 25

/** 셈 결과. capped면 상한이나 시간에 걸려 count가 일부다 */
export interface MatchCount {
  count: number
  capped: boolean
}

/**
 * 대소문자를 접는다. 결과의 길이와 글자 위치가 원문과 같다.
 * toLowerCase로 길이가 바뀌는 글자는 유니코드에 İ(U+0130) 하나뿐이고 줄어드는 글자는 없다. 그 글자만 접지 않고 둔다.
 * toLowerCase는 낱말 끝의 Σ를 ς로 바꿔 "ΟΣΑ"의 "ΟΣ"가 "ος"가 되므로, 접은 뒤 ς를 σ로 맞춘다 (길이 그대로)
 */
export function foldCase(text: string): string {
  return lowerKeepingLength(text).replaceAll('ς', 'σ')
}

function lowerKeepingLength(text: string): string {
  const lower = text.toLowerCase()
  if (lower.length === text.length) return lower
  let out = ''
  let start = 0
  for (let i = 0; i < text.length;) {
    const width = text.codePointAt(i)! > 0xffff ? 2 : 1
    const ch = text.slice(i, i + width)
    if (ch.toLowerCase().length !== width) {
      out += text.slice(start, i).toLowerCase() + ch
      start = i + width
    }
    i += width
  }
  return out + text.slice(start).toLowerCase()
}

/** 정렬된 수 목록에서 value 이상인 첫 자리 */
function lowerBound(list: readonly number[], value: number): number {
  let lo = 0
  let hi = list.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (list[mid] < value) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** 한 문서에서 한 검색어의 일치 목록. 앞에서부터 필요한 만큼만 훑는다 */
export class MatchList {
  /** 지금까지 찾은 일치의 시작 위치 (오름차순, 겹치지 않음) */
  private readonly starts: number[] = []
  /** 다음에 찾기 시작할 위치 */
  private pos = 0
  /** 문서 끝까지 훑었다 */
  private done = false

  private readonly hay: string
  private readonly needle: string

  constructor(hay: string, needle: string) {
    this.hay = hay
    this.needle = needle
  }

  private range(i: number): MatchRange {
    return { from: this.starts[i], to: this.starts[i] + this.needle.length }
  }

  /** 하나 더 찾는다. 없으면 false */
  private more(): boolean {
    if (this.done) return false
    const at = this.hay.indexOf(this.needle, this.pos)
    if (at < 0) {
      this.done = true
      return false
    }
    this.starts.push(at)
    this.pos = at + this.needle.length
    return true
  }

  /** pos 앞에서 시작하는 일치를 모두, 그리고 pos 이상에서 시작하는 첫 일치(있으면)까지 훑는다 */
  private scanTo(pos: number) {
    while (!this.done && (this.starts.length === 0 || this.starts[this.starts.length - 1] < pos))
      this.more()
  }

  private scanAll() {
    while (this.more());
  }

  /** pos 이상에서 시작하는 첫 일치. 없으면 null */
  firstFrom(pos: number): MatchRange | null {
    this.scanTo(pos)
    const i = lowerBound(this.starts, pos)
    return i < this.starts.length ? this.range(i) : null
  }

  /** pos 앞에서 시작하는 마지막 일치. 없으면 null */
  lastBefore(pos: number): MatchRange | null {
    this.scanTo(pos)
    const i = lowerBound(this.starts, pos) - 1
    return i >= 0 ? this.range(i) : null
  }

  /** 문서의 마지막 일치. 없으면 null */
  last(): MatchRange | null {
    this.scanAll()
    return this.starts.length > 0 ? this.range(this.starts.length - 1) : null
  }

  /** from~to가 정확히 일치 하나면 그 순서(0부터), 아니면 -1 */
  indexOf(from: number, to: number): number {
    if (to - from !== this.needle.length) return -1
    this.scanTo(from)
    const i = lowerBound(this.starts, from)
    return this.starts[i] === from ? i : -1
  }

  /** from~to에 걸치는 일치마다 (화면에 보이는 범위의 강조) */
  between(from: number, to: number, f: (from: number, to: number) => void) {
    this.scanTo(to)
    for (
      let i = lowerBound(this.starts, from - this.needle.length + 1);
      i < this.starts.length;
      i++
    ) {
      const start = this.starts[i]
      if (start >= to) break
      f(start, start + this.needle.length)
    }
  }

  /** 모든 일치 (모두 바꾸기). 세기의 상한과 상관없이 끝까지 훑는다 */
  all(): MatchRange[] {
    this.scanAll()
    return this.starts.map((_, i) => this.range(i))
  }

  /** 일치를 센다. 상한(limit)을 넘거나 시간(budgetMs)이 다 되면 거기서 멈추고 capped로 알린다. 이어서 세면 멈춘 곳부터 훑는다 */
  count({
    limit = COUNT_LIMIT,
    budgetMs = COUNT_BUDGET_MS,
    now = () => performance.now(),
  }: { limit?: number; budgetMs?: number; now?: () => number } = {}): MatchCount {
    const started = now()
    while (this.starts.length <= limit && this.more()) {
      // 시간은 64개마다 본다
      if ((this.starts.length & 63) === 0 && now() - started > budgetMs)
        return { count: Math.min(this.starts.length, limit), capped: true }
    }
    if (this.starts.length > limit) return { count: limit, capped: true }
    return { count: this.starts.length, capped: !this.done }
  }
}

const texts = new WeakMap<Text, string>()
const foldedTexts = new WeakMap<Text, string>()
const lists = new WeakMap<Text, Map<string, MatchList>>()
/** 한 문서에 둘 검색어 수. 검색어를 입력하는 동안 쌓이지 않게 넘으면 비운다 */
const LISTS_PER_DOC = 8

function textOf(doc: Text): string {
  let text = texts.get(doc)
  if (text === undefined) texts.set(doc, (text = doc.toString()))
  return text
}

function foldedOf(doc: Text): string {
  let text = foldedTexts.get(doc)
  if (text === undefined) foldedTexts.set(doc, (text = foldCase(textOf(doc))))
  return text
}

/** 문서에서 검색어의 일치 목록 (캐시). 검색어가 비면 null */
export function matchesIn(doc: Text, query: FindQuery): MatchList | null {
  if (query.search === '') return null
  let byQuery = lists.get(doc)
  if (!byQuery) lists.set(doc, (byQuery = new Map()))
  const key = `${query.caseSensitive ? 'c' : 'i'}${query.search}`
  let list = byQuery.get(key)
  if (!list) {
    if (byQuery.size >= LISTS_PER_DOC) byQuery.clear()
    list = query.caseSensitive
      ? new MatchList(textOf(doc), query.search)
      : new MatchList(foldedOf(doc), foldCase(query.search))
    byQuery.set(key, list)
  }
  return list
}
