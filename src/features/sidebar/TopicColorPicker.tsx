import { useEffect, useLayoutEffect, useRef, type CSSProperties, type KeyboardEvent } from 'react'
import folder from '../../assets/icons/topic.svg'
import { Tooltip } from '../../components/Tooltip'
import { josaIGa } from '../../lib/korean'
import { TOPIC_SLOTS } from '../../lib/topicColors'
import styles from './TopicColorPicker.module.css'

/** 한 줄의 칸 수. 줄은 그래프 사구의 모양 묶음(1~8 둔덕, 9~16 별, 17~24 초승달)과 같다 */
const ROW = 8
/** 화면 가장자리에서 띄울 거리 */
const EDGE = 8

interface Props {
  /** 화면 좌표 (고르기 창의 왼쪽 위) */
  x: number
  y: number
  topicName: string
  /** 지금 칸. 기타(칸 없음)면 null */
  current: number | null
  /** 칸 → 그 칸을 쓰는 다른 주제 이름 */
  usedBy: ReadonlyMap<number, readonly string[]>
  onPick: (slot: number) => void
  onClose: () => void
}

/**
 * Figma ColorPicker (주제색·라벨 설계서 5장): 24칸을 8칸씩 세 줄로. 지금 색은 ink 테두리, 다른 주제가 쓰는 색은 작은 폴더.
 * 다른 주제가 쓰는 색도 고를 수 있다 (맞바꾸지 않는다). 바깥을 누르거나 Esc·스크롤이면 닫힌다. 화살표로 칸을 옮겨 다닌다.
 */
export function TopicColorPicker({ x, y, topicName, current, usedBy, onPick, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null)

  // 화면 밖으로 나가지 않게 자리를 맞춘다
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const r = el.getBoundingClientRect()
    el.style.left = `${Math.max(EDGE, Math.min(x, window.innerWidth - r.width - EDGE))}px`
    el.style.top = `${Math.max(EDGE, Math.min(y, window.innerHeight - r.height - EDGE))}px`
  }, [x, y])

  useEffect(() => {
    const buttons = ref.current?.querySelectorAll<HTMLButtonElement>('button')
    buttons?.[(current ?? 1) - 1]?.focus()
    function onPointerDown(e: PointerEvent) {
      if (!ref.current?.contains(e.target as Node)) onClose()
    }
    function onEscape(e: globalThis.KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onEscape)
    window.addEventListener('resize', onClose)
    window.addEventListener('scroll', onClose, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onEscape)
      window.removeEventListener('resize', onClose)
      window.removeEventListener('scroll', onClose, true)
    }
  }, [current, onClose])

  function moveFocus(e: KeyboardEvent) {
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: ROW, ArrowUp: -ROW }[e.key]
    if (!step) return
    e.preventDefault()
    const buttons = [...(ref.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])]
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement)
    buttons[(i + step + TOPIC_SLOTS) % TOPIC_SLOTS]?.focus()
  }

  const rows = Array.from({ length: TOPIC_SLOTS / ROW }, (_, r) =>
    Array.from({ length: ROW }, (_, c) => r * ROW + c + 1),
  )
  return (
    <div
      ref={ref}
      className={styles.picker}
      role="dialog"
      aria-label={`${topicName} 색 바꾸기`}
      style={{ left: x, top: y }}
      onKeyDown={moveFocus}
      onContextMenu={(e) => e.preventDefault()}
    >
      {rows.map((row) => (
        <div key={row[0]} className={styles.row}>
          {row.map((slot) => {
            const users = usedBy.get(slot) ?? []
            const usedText =
              users.length > 0 ? `${users.join(', ')}${josaIGa(users.at(-1)!)} 쓰는 색` : undefined
            const swatch = (
              <button
                type="button"
                className={styles.swatch}
                aria-pressed={slot === current}
                aria-label={`색 ${slot}${usedText ? `, ${usedText}` : ''}`}
                onClick={() => {
                  onClose()
                  if (slot !== current) onPick(slot)
                }}
              >
                <span
                  className={styles.color}
                  style={
                    {
                      '--swatch': `var(--color-topic-${slot})`,
                      '--used-glyph': `url("${folder}")`,
                    } as CSSProperties
                  }
                  data-used={users.length > 0 || undefined}
                />
              </button>
            )
            return usedText ? (
              <Tooltip key={slot} text={usedText}>
                {swatch}
              </Tooltip>
            ) : (
              <span key={slot} className={styles.cell}>
                {swatch}
              </span>
            )
          })}
        </div>
      ))}
    </div>
  )
}
