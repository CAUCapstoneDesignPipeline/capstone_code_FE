import { useEffect, useRef, useState } from 'react'
import { EXAMPLE } from './content'
import styles from './Demo.module.css'
import { useReducedMotion } from './hooks'
import { Marker } from './Marker'

type Side = 'a' | 'b'

/** 데모 노트 본문. 근거 문장이 아래쪽에 있어 누르면 노트가 그 자리로 스크롤된다 */
const NOTES: Record<Side, { topic: string; title: string; lines: string[]; quoteAt: number }> = {
  a: {
    topic: '데이터베이스',
    title: EXAMPLE.a.noteTitle,
    lines: [
      '디스크에서 읽은 페이지를 메모리에 두고 다시 쓴다.',
      '찾는 페이지가 없으면 디스크에서 읽어 빈 프레임에 올린다.',
      '자리가 없으면 교체 정책으로 내보낼 페이지를 고른다.',
      '쓰기',
      EXAMPLE.a.quote,
      '고친 페이지는 dirty로 표시하고 나중에 디스크에 쓴다.',
    ],
    quoteAt: 4,
  },
  b: {
    topic: '운영체제',
    title: EXAMPLE.b.noteTitle,
    lines: [
      '파일을 읽을 때 커널이 디스크 블록을 메모리에 남겨 둔다.',
      '같은 파일을 다시 읽으면 디스크 대신 메모리에서 가져온다.',
      '쓰기도 먼저 메모리에 하고 나중에 디스크로 내보낸다.',
      '정리',
      EXAMPLE.b.quote,
      '메모리가 모자라면 오래 쓰지 않은 페이지부터 비운다.',
    ],
    quoteAt: 4,
  },
}

/**
 * 근거 확인 데모 (작업계획 3장). 카드의 문장을 누르면 옆의 작은 노트가 그 문장으로 스크롤되고 형광펜으로 강조된다.
 * 앱에서 근거 문장을 누르면 노트의 해당 문장으로 이동하는 동작을 그대로 줄인 것이다.
 */
export function EvidenceDemo() {
  const [side, setSide] = useState<Side>('a')
  const [run, setRun] = useState(0)
  const [play, setPlay] = useState(false)
  const body = useRef<HTMLDivElement>(null)
  const quote = useRef<HTMLParagraphElement>(null)
  const reduced = useReducedMotion()
  const note = NOTES[side]

  useEffect(() => {
    if (run === 0) return
    const box = body.current
    const target = quote.current
    if (!box || !target) return
    box.scrollTo({ top: target.offsetTop - 16, behavior: reduced ? 'auto' : 'smooth' })
    // 스크롤이 끝날 즈음 긋는다
    const timer = window.setTimeout(() => setPlay(true), reduced ? 0 : 380)
    return () => window.clearTimeout(timer)
  }, [run, reduced])

  function open(next: Side) {
    setPlay(false)
    setSide(next)
    if (next !== side && body.current) body.current.scrollTop = 0
    setRun((r) => r + 1)
  }

  return (
    <div className={styles.evidence}>
      <div className={styles.evidenceCard}>
        <p className={styles.panelHead}>새로운 지식 추천</p>
        {(['a', 'b'] as const).map((s) => (
          <button
            key={s}
            type="button"
            className={styles.quoteButton}
            aria-pressed={run > 0 && side === s}
            onClick={() => open(s)}
          >
            <span className={styles.mono}>{s.toUpperCase()}</span>
            <span>
              <span className={styles.mark} data-color={s}>
                {EXAMPLE[s].quote}
              </span>
              <span className={styles.source}>{EXAMPLE[s].source}</span>
            </span>
          </button>
        ))}
        <p className={styles.hint}>문장을 누르면 노트의 그 자리로 이동합니다.</p>
      </div>

      <div className={styles.evidenceNote}>
        <p className={styles.noteMeta}>
          {note.topic} › {note.title}
        </p>
        <div
          ref={body}
          className={styles.evidenceBody}
          tabIndex={0}
          aria-label={`${note.title} 노트`}
        >
          <p className={styles.noteTitle}>{note.title}</p>
          {note.lines.map((line, i) =>
            i === note.quoteAt ? (
              <p key={`${side}-${i}`} ref={quote} className={styles.noteLine}>
                <Marker key={run} color={side} play={play} duration={520}>
                  {line}
                </Marker>
              </p>
            ) : (
              <p key={`${side}-${i}`} className={i === 3 ? styles.noteHeading : styles.noteLine}>
                {line}
              </p>
            ),
          )}
        </div>
      </div>
    </div>
  )
}
