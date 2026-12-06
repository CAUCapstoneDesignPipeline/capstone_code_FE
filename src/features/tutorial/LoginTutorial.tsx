import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import { Button } from '../../components/Button'
import { ExampleWorkspace } from './ExampleWorkspace'
import { TutorialCoach, TutorialProgress } from './TutorialCoach'
import {
  activeTarget,
  BAND_COPY,
  DONE_COPY,
  initialTutorialState,
  INTRO_COPY,
  tutorialReducer,
  type TutorialState,
} from './tutorialSteps'
import type { LoginTutorialProps, TutorialEvent } from './types'
import styles from './LoginTutorial.module.css'

/** 시작·마지막 화면처럼 작업 공간을 덮는 화면인가. 이때만 Esc가 건너뛰기다 */
function isCovered(state: TutorialState): boolean {
  return state.phase === 'intro' || state.phase === 'done'
}

/**
 * 로그인 튜토리얼: 화면 전체를 덮는 대화 상자. 시작 화면 → 예시 작업 공간에서 네 단계 → 마지막 화면.
 * 다른 대화 상자(ConfirmDialog)처럼 <dialog>의 showModal로 열어 바깥을 막고 초점을 가두며, 닫으면 브라우저가 연 자리로 초점을 돌린다.
 * 위쪽 띠의 "예시 작업 공간"은 늘 보이고, 건너뛰기는 마지막 화면에서만 숨긴다.
 */
export function LoginTutorial({ opened, onClose }: LoginTutorialProps) {
  const [state, dispatch] = useReducer(tutorialReducer, initialTutorialState)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const startRef = useRef<HTMLButtonElement>(null)
  const [stage, setStage] = useState<HTMLDivElement | null>(null)
  const covered = isCovered(state)
  const closed = state.phase === 'closed'

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
    // showModal은 첫 버튼(띠의 건너뛰기)에 초점을 두므로 시작 화면의 "시작하기"로 옮긴다
    startRef.current?.focus()
    return () => dialog?.close()
  }, [])

  // 닫힌 이유는 한 번만 알린다
  const reported = useRef(false)
  useEffect(() => {
    if (!closed || reported.current || state.closeReason === null) return
    reported.current = true
    onClose(state.closeReason)
  }, [closed, state.closeReason, onClose])

  // 브라우저가 Esc를 거듭 누른 것으로 보고 대화 상자를 직접 닫는 경우가 있다. 아직 닫지 않았으면 다시 연다
  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    const reopen = () => {
      if (!reported.current && dialog.isConnected && !dialog.open) dialog.showModal()
    }
    dialog.addEventListener('close', reopen)
    return () => dialog.removeEventListener('close', reopen)
  }, [])

  // 시작하기를 누르면 그 버튼이 사라진다. 초점이 갈 곳을 잃지 않게 작업 공간 맨 앞에 둔다 (단계가 바뀔 때는 옮기지 않는다)
  const prevPhase = useRef(state.phase)
  useEffect(() => {
    if (prevPhase.current === 'intro' && state.phase !== 'intro') stage?.focus()
    prevPhase.current = state.phase
  }, [state.phase, stage])

  const onEvent = useCallback((event: TutorialEvent) => dispatch({ type: 'event', event }), [])
  const skip = () => dispatch({ type: 'skip' })

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-labelledby="login-tutorial-label"
      onCancel={(e) => {
        // 작업 공간 안의 Esc(키보드 넣기 취소 등)는 실제 조각의 것이다. 덮는 화면에서만 건너뛰기
        e.preventDefault()
        if (covered) skip()
      }}
      onKeyDown={(e) => {
        // 작업 공간에서 누른 Esc가 이 대화 상자 닫기로 번지지 않게 한다 (조각의 처리는 이미 끝났다).
        // 작업 공간 안에 다른 대화 상자가 열려 있으면 그것이 Esc로 닫혀야 하므로 그대로 둔다
        if (e.key !== 'Escape' || covered) return
        const others = [...document.querySelectorAll('dialog[open]')].some(
          (d) => d !== dialogRef.current,
        )
        if (!others) e.preventDefault()
      }}
    >
      <header className={styles.band}>
        <span id="login-tutorial-label" className={styles.bandLabel}>
          {BAND_COPY.label}
        </span>
        <TutorialProgress state={state} />
        <div className={styles.bandEnd}>
          {/* 마지막 화면에서는 건너뛸 것이 없다 */}
          {state.phase !== 'done' && (
            <Button variant="ghost" onClick={skip}>
              {BAND_COPY.skip}
            </Button>
          )}
        </div>
      </header>

      {/* 안내 상자는 띠 바로 뒤에 둔다: "마치기"가 작업 공간을 다 지나지 않아도 닿는다. 단계 중에는 누를 것이 없어 Tab을 막지 않는다 */}
      <TutorialCoach state={state} root={stage} onFinish={() => dispatch({ type: 'finish' })} />

      <div ref={setStage} className={styles.stage} tabIndex={-1} inert={covered}>
        <ExampleWorkspace onEvent={onEvent} activeTarget={activeTarget(state)} />
      </div>

      {state.phase === 'intro' && (
        <div className={styles.cover}>
          <section className={styles.card} aria-labelledby="login-tutorial-intro">
            <h2 id="login-tutorial-intro" className={styles.title}>
              {INTRO_COPY.title}
            </h2>
            <p className={styles.body}>{INTRO_COPY.body}</p>
            <div className={styles.actions}>
              {opened === 'login' && (
                <Button variant="ghost" onClick={() => dispatch({ type: 'never' })}>
                  {INTRO_COPY.never}
                </Button>
              )}
              <Button variant="ghost" onClick={skip}>
                {INTRO_COPY.skip}
              </Button>
              <Button ref={startRef} onClick={() => dispatch({ type: 'start' })}>
                {INTRO_COPY.start}
              </Button>
            </div>
          </section>
        </div>
      )}

      {state.phase === 'done' && (
        <div className={styles.cover}>
          <section className={styles.card} aria-labelledby="login-tutorial-done">
            <h2 id="login-tutorial-done" className={styles.title}>
              {DONE_COPY.title}
            </h2>
            <p className={styles.body}>{DONE_COPY.body}</p>
            <div className={styles.actions}>
              <Button onClick={() => dispatch({ type: 'close' })} autoFocus>
                {DONE_COPY.start}
              </Button>
            </div>
          </section>
        </div>
      )}
    </dialog>
  )
}
