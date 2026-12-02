import {
  useEffect,
  useReducer,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react'
import { demoReducer, initialDemo } from './demoState'
import { EXAMPLE, SECOND_EXAMPLE } from './content'
import styles from './Demo.module.css'
import { useReducedMotion } from './hooks'
import { pointInRect } from './motion'

const CARDS = [EXAMPLE, SECOND_EXAMPLE]
/** 이만큼 움직여야 끌기로 본다 (px). 그보다 짧으면 누르기다 */
const DRAG_THRESHOLD = 4

interface Drag {
  pointerId: number
  startX: number
  startY: number
  dragging: boolean
}

/**
 * 직접 해 보는 데모 (작업계획 3장 "세 가지 답"). 작은 노트와 카드 한 장을 두고, 카드를 노트로 끌어다 놓으면 "이해함"이 된다.
 * 마우스·터치는 Pointer Events로 끌고, 키보드는 카드에 초점을 두고 Enter로 넣는다. 상태 변화는 화면 읽기 프로그램에 알린다.
 */
export function AnswersDemo() {
  const [state, dispatch] = useReducer(
    (s: ReturnType<typeof initialDemo>, a: Parameters<typeof demoReducer>[1]) =>
      demoReducer(s, a, CARDS.length),
    undefined,
    initialDemo,
  )
  const [over, setOver] = useState(false)
  const [dragging, setDragging] = useState(false)
  const note = useRef<HTMLDivElement>(null)
  const cardEl = useRef<HTMLButtonElement>(null)
  const drag = useRef<Drag | null>(null)
  const reduced = useReducedMotion()
  const doneButton = useRef<HTMLButtonElement>(null)
  // 키보드로 넣으면 카드가 사라지므로 다음 카드(또는 다시 해 보기)로 초점을 옮긴다
  const refocus = useRef(false)
  useEffect(() => {
    if (!refocus.current) return
    refocus.current = false
    ;(cardEl.current ?? doneButton.current)?.focus()
  }, [state.card])

  const card = state.card === null ? null : CARDS[state.card]

  function overNote(x: number, y: number): boolean {
    const rect = note.current?.getBoundingClientRect()
    return rect ? pointInRect(x, y, rect) : false
  }

  function moveCard(dx: number, dy: number) {
    const el = cardEl.current
    if (el)
      el.style.transform = `translate(${dx}px, ${dy}px) rotate(${Math.max(-6, Math.min(6, dx / 40))}deg)`
  }

  function release(drop: boolean) {
    const el = cardEl.current
    drag.current = null
    setDragging(false)
    setOver(false)
    if (!el) return
    if (drop) {
      el.style.transform = ''
      dispatch({ type: 'insert' })
      return
    }
    // 놓을 자리가 아니면 제자리로 돌아간다
    if (!reduced) el.dataset.returning = ''
    el.style.transform = ''
    window.setTimeout(() => {
      delete el.dataset.returning
    }, 260)
  }

  function onPointerDown(e: PointerEvent<HTMLButtonElement>) {
    if (e.button !== 0) return
    drag.current = { pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, dragging: false }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  function onPointerMove(e: PointerEvent<HTMLButtonElement>) {
    const d = drag.current
    if (!d || d.pointerId !== e.pointerId) return
    const dx = e.clientX - d.startX
    const dy = e.clientY - d.startY
    if (!d.dragging && Math.hypot(dx, dy) < DRAG_THRESHOLD) return
    if (!d.dragging) {
      d.dragging = true
      setDragging(true)
    }
    moveCard(dx, dy)
    const now = overNote(e.clientX, e.clientY)
    setOver((prev) => (prev === now ? prev : now))
  }

  function onPointerUp(e: PointerEvent<HTMLButtonElement>) {
    const d = drag.current
    if (!d || d.pointerId !== e.pointerId) return
    if (!d.dragging) {
      drag.current = null
      return
    }
    release(overNote(e.clientX, e.clientY))
  }

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      refocus.current = true
      dispatch({ type: 'insert' })
    }
  }

  return (
    <div className={styles.demo} data-dragging={dragging || undefined}>
      <div ref={note} className={styles.note} data-over={over || undefined}>
        <p className={styles.noteMeta}>데이터베이스 › {EXAMPLE.a.noteTitle}</p>
        <p className={styles.noteTitle}>{EXAMPLE.a.noteTitle}</p>
        <p className={styles.noteLine}>{EXAMPLE.a.quote}</p>
        {state.inserted.map((i) => (
          <div key={i} className={styles.inserted}>
            <p className={styles.insertedLabel}>새로 이해한 지식</p>
            <p>{CARDS[i].conclusion}</p>
          </div>
        ))}
        <p className={styles.dropLine} aria-hidden="true">
          여기에 넣기
        </p>
      </div>

      <div className={styles.panel}>
        <p className={styles.panelHead}>
          새로운 지식 추천
          {state.card !== null && (
            <span className={styles.mono}>
              {state.card + 1} / {CARDS.length}
            </span>
          )}
        </p>

        {card ? (
          <>
            <button
              key={state.card}
              ref={cardEl}
              type="button"
              className={styles.card}
              aria-label={`추천 카드: ${card.conclusion} 노트로 끌어다 놓거나 Enter를 누르면 이해함으로 노트에 넣습니다.`}
              aria-describedby="landing-demo-hint"
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={() => release(false)}
              onKeyDown={onKeyDown}
            >
              <span className={styles.row}>
                <span className={styles.mono}>A</span>
                <span>
                  <span className={styles.mark} data-color="a">
                    {card.a.quote}
                  </span>
                  <span className={styles.source}>{card.a.source}</span>
                </span>
              </span>
              <span className={styles.row}>
                <span className={styles.mono}>B</span>
                <span>
                  <span className={styles.mark} data-color="b">
                    {card.b.quote}
                  </span>
                  <span className={styles.source}>{card.b.source}</span>
                </span>
              </span>
              <span className={styles.conclusion}>
                <span className={styles.conclusionLabel}>결론</span>
                {card.conclusion}
              </span>
            </button>
            <p id="landing-demo-hint" className={styles.hint}>
              카드를 노트로 끌어다 놓으면 이해함입니다.
            </p>
            <div className={styles.answers}>
              <button
                type="button"
                className={styles.answer}
                onClick={() => dispatch({ type: 'known' })}
              >
                알고 있던 내용
              </button>
              <button
                type="button"
                className={styles.answer}
                aria-expanded={state.chat}
                onClick={() => dispatch({ type: 'confused' })}
              >
                이해가 안 됨
              </button>
            </div>
            {state.chat && (
              <div className={styles.chat} role="group" aria-label="챗봇 · 쉽게 풀어보기">
                <p className={styles.chatHead}>
                  챗봇 · 쉽게 풀어보기
                  <button
                    type="button"
                    className={styles.chatClose}
                    onClick={() => dispatch({ type: 'closeChat' })}
                  >
                    닫기
                  </button>
                </p>
                <p className={styles.chatQuote}>{card.conclusion}</p>
                <p className={styles.chatInput}>궁금한 점을 입력하세요</p>
              </div>
            )}
          </>
        ) : (
          <div className={styles.done}>
            <p>추천을 모두 확인했습니다</p>
            <button
              type="button"
              className={styles.answer}
              onClick={() => dispatch({ type: 'reset' })}
            >
              다시 해 보기
            </button>
          </div>
        )}
      </div>

      <p className={styles.live} role="status" aria-live="polite">
        {state.announce}
      </p>
    </div>
  )
}
