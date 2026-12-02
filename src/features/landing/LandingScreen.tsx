import { lazy, Suspense, useEffect, useRef, useState, type CSSProperties } from 'react'
import { oauthLoginUrl } from '../../api'
import { useLoginOptions } from '../auth/useLoginOptions'
import { AnswersDemo } from './AnswersDemo'
import {
  ANSWERS,
  CHECKS,
  COMPARE_ROWS,
  EXAMPLE,
  FAQ,
  GRAPH_POINTS,
  IMPORT_CARDS,
  STATS,
  STEPS,
} from './content'
import { EvidenceDemo } from './EvidenceDemo'
import {
  FINE_POINTER_QUERY,
  NARROW_QUERY,
  useInView,
  useMediaQuery,
  usePointerLerp,
  useReducedMotion,
} from './hooks'
import { LandingBackdrop } from './LandingBackdrop'
import styles from './Landing.module.css'
import { Marker } from './Marker'
import { MiniApp } from './MiniApp'
import { countUpText } from './motion'
import { Pinned } from './Pinned'

// 그래프 캔버스(d3)는 그래프 구간이 화면에 가까워질 때 불러온다
const LandingGraph = lazy(() => import('./LandingGraph'))

const SCENE_LABELS = [
  '노트에 문장을 쓰는 장면',
  '다른 노트의 문장이 노랑·민트로 칠해지며 선으로 이어지는 장면',
  '오른쪽 패널에 추천 카드가 들어오는 장면',
  '추천 카드를 노트로 끌어다 놓아 본문에 들어가는 장면',
]
/** 장면 번호 → 왼쪽 설명(01·02·03) 번호 */
const SCENE_STEP = [0, 1, 2, 2]

/**
 * 시작 버튼: Google 로그인으로 바로 간다. 로그인 방법을 아직 못 받았거나 Google이 없으면 로그인 카드(/login)로 보낸다.
 */
function useStartLogin() {
  const { providers } = useLoginOptions()
  const google = providers.data?.providers.find((p) => p.id === 'google')
  return () => window.location.assign(google ? oauthLoginUrl(google.id, '/') : '/login')
}

/**
 * 랜딩 페이지 (Figma `30 Landing · 형광펜` LP-01, 작업계획 `CAPSTONE_랜딩_인터랙션_작업계획.md`).
 * 로그인하지 않은 방문자가 `/`에 오면 AuthGate가 이 화면을 따로 불러와 그린다.
 * 움직임이 없어도 완성된 페이지이고, 움직임 줄이기 설정에서는 모든 연출이 완성된 상태로 보인다.
 */
export default function LandingScreen() {
  const start = useStartLogin()
  const reduced = useReducedMotion()
  const narrow = useMediaQuery(NARROW_QUERY)
  const finePointer = useMediaQuery(FINE_POINTER_QUERY)

  useEffect(() => {
    const before = document.title
    document.title = 'CAPSTONE: 노트 사이의 연결을 먼저 보여 주는 노트 앱'
    return () => {
      document.title = before
    }
  }, [])

  return (
    <div className={styles.landing} data-reduced={reduced || undefined}>
      {!narrow && <LandingBackdrop moving={!reduced && finePointer} />}
      <a className={styles.skip} href="#main">
        본문으로 건너뛰기
      </a>
      <header className={styles.nav}>
        <div className={styles.navInner}>
          <a href="#top" className={styles.brand}>
            CAPSTONE
          </a>
          <nav aria-label="주요 메뉴" className={styles.navLinks}>
            <a className={styles.navOptional} href="#problem">
              왜 필요한가
            </a>
            <a className={styles.navOptional} href="#how">
              작동 방식
            </a>
            <a className={styles.navOptional} href="#evidence">
              근거 확인
            </a>
            <a className={styles.navOptional} href="#faq">
              자주 묻는 질문
            </a>
            <button type="button" className={styles.buttonSmall} onClick={start}>
              시작하기
            </button>
          </nav>
        </div>
      </header>

      <main id="main">
        <Hero start={start} tilt={!reduced && !narrow && finePointer} />
        <Problem />
        <How stacked={reduced || narrow} />
        <Answers start={start} />
        <Evidence />
        <Compare />
        <Graph />
        <Faq />
        <Final start={start} />
      </main>

      <footer className={styles.footer}>
        <p>CAPSTONE · 팀 캡스톤에서 살아남기 · 2026년 2학기 캡스톤디자인(1)</p>
      </footer>
    </div>
  )
}

function Hero({ start, tilt }: { start: () => void; tilt: boolean }) {
  const [run, setRun] = useState(0)
  const card = useRef<HTMLDivElement>(null)

  // 포인터를 따라 카드가 아주 조금 기울고, 그림자는 반대쪽으로 움직인다
  usePointerLerp(
    (x, y) => {
      card.current?.style.setProperty('--tilt-x', x.toFixed(4))
      card.current?.style.setProperty('--tilt-y', y.toFixed(4))
    },
    { enabled: tilt },
  )

  return (
    <section id="top" className={styles.hero} data-calm>
      <div className={styles.heroCopy}>
        <p className={styles.eyebrow}>컴퓨터공학·소프트웨어 전공생을 위한 노트 앱</p>
        <h1 className={styles.heroTitle}>
          과목 사이의 연결을,
          <br />
          <Marker color="a" play delay={250} duration={760}>
            묻기 전에 먼저
          </Marker>
          <br />
          보여 줍니다
        </h1>
        <p className={styles.lead}>
          노트를 쓰면 다른 노트에서 이어지는 문장을 찾아 줍니다. 두 문장과 웹 출처를 묶어, 어느
          노트에도 없던 결론을 근거와 함께 추천 카드로 보여 줍니다.
        </p>
        <div className={styles.actions}>
          <button type="button" className={styles.buttonPrimary} onClick={start}>
            Google 계정으로 시작하기
          </button>
          <a className={styles.buttonSecondary} href="#how">
            작동 방식 보기
          </a>
        </div>
        <p className={styles.caption}>
          질문을 쓰거나 자료를 모아 넣을 필요가 없습니다. 노트만 쓰면 됩니다.
        </p>
      </div>

      <figure className={styles.heroFigure}>
        <div ref={card} className={styles.tiltBox}>
          <span className={styles.heroShadow} aria-hidden="true" />
          <div key={run} className={styles.heroCard} data-run>
            <p className={styles.cardHead}>
              새로운 지식 추천 <span className={styles.mono}>1 / 3</span>
            </p>
            <div className={styles.cardRow}>
              <span className={styles.mono} aria-hidden="true">
                A
              </span>
              <div>
                <Marker color="a" play delay={1100} duration={520}>
                  {EXAMPLE.a.quote}
                </Marker>
                <p className={styles.cardSource}>{EXAMPLE.a.source}</p>
              </div>
            </div>
            <div className={styles.cardRow}>
              <span className={styles.mono} aria-hidden="true">
                B
              </span>
              <div>
                <Marker color="b" play delay={1550} duration={520}>
                  {EXAMPLE.b.quote}
                </Marker>
                <p className={styles.cardSource}>{EXAMPLE.b.source}</p>
              </div>
            </div>
            <div className={styles.cardRow}>
              <span className={styles.mono} aria-hidden="true">
                +
              </span>
              <div>
                <p>{EXAMPLE.web.title}</p>
                <p className={styles.cardSource}>{EXAMPLE.web.caption}</p>
              </div>
            </div>
            {/* 노랑과 민트가 아래로 흘러 결론을 채운다 */}
            <span className={styles.flow} aria-hidden="true" />
            <div className={styles.heroConclusion}>
              <span className={styles.fill} aria-hidden="true" />
              <p className={styles.conclusionLabel}>결론</p>
              <p>{EXAMPLE.conclusion}</p>
            </div>
            <div className={styles.pills} aria-hidden="true">
              <span>알고 있던 내용</span>
              <span>이해가 안 됨</span>
            </div>
          </div>
          <button
            type="button"
            className={styles.replay}
            aria-label="추천 카드 연출 다시 보기"
            onClick={() => setRun((r) => r + 1)}
          />
        </div>
        <figcaption className={styles.caption}>
          실제로 생성된 추천의 내용을 옮긴 예시입니다. 노란 문장과 초록 문장이 만나 나온 결론은 두
          노트 어디에도 적혀 있지 않았습니다.
        </figcaption>
      </figure>
    </section>
  )
}

/** 화면에 들어오면 숫자가 0에서 올라간다. 움직임 줄이기면 처음부터 최종 값이다 */
function useCountUp(final: string, play: boolean, duration: number): string {
  const reduced = useReducedMotion()
  const [t, setT] = useState(0)
  useEffect(() => {
    if (!play || reduced) return
    let frame = 0
    const begin = performance.now()
    const tick = (now: number) => {
      const next = Math.min(1, (now - begin) / duration)
      setT(next)
      if (next < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [play, reduced, duration])
  return reduced ? final : countUpText(final, t)
}

const COUNT_MS = 1100

function Stat({ stat, index }: { stat: (typeof STATS)[number]; index: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const seen = useInView(ref, { threshold: 0.5 })
  const delay = index * 160
  const [go, setGo] = useState(false)
  useEffect(() => {
    if (!seen) return
    const timer = window.setTimeout(() => setGo(true), delay)
    return () => window.clearTimeout(timer)
  }, [seen, delay])
  const text = useCountUp(stat.value, go, COUNT_MS)
  return (
    <div ref={ref} className={styles.stat}>
      <p className={styles.statValue}>
        <span className={styles.srOnly}>{stat.value}</span>
        <Marker color={stat.color} play={go} delay={COUNT_MS} duration={480}>
          <span aria-hidden="true" className={styles.tabular}>
            {text}
          </span>
        </Marker>
      </p>
      <p className={styles.statText}>{stat.text}</p>
      <p className={styles.source}>{stat.source}</p>
    </div>
  )
}

function Problem() {
  return (
    <section id="problem" className={`${styles.section} ${styles.sand}`} data-calm>
      <div className={styles.inner}>
        <div className={styles.copy}>
          <h2 className={styles.h2}>배운 내용은 이어져 있는데, 노트는 과목별로 흩어져 있습니다</h2>
          <p className={styles.body}>
            자료구조의 2차원 배열 저장 방식과 컴퓨터구조의 공간 지역성을 나란히 놓으면 "행 우선으로
            저장된 배열은 행 단위로 순회해야 캐시를 잘 쓴다"는 판단이 나옵니다. 선수 과목이 아닌 두
            과목 사이의 이런 연결은 수업에서 짚어 주는 일이 드뭅니다.
          </p>
        </div>
        <div className={styles.stats}>
          {STATS.map((s, i) => (
            <Stat key={s.value} stat={s} index={i} />
          ))}
        </div>
        <p className={styles.source}>
          2026년 10~11월 자체 설문입니다. 1차는 대학생·대학원생·졸업생 66명, 2차는
          컴퓨터공학·소프트웨어 전공 14명(분석 기준)이며, 2차는 경향으로만 해석합니다.
        </p>
      </div>
    </section>
  )
}

function StepList({ active }: { active: number | null }) {
  return (
    <ol className={styles.steps}>
      {STEPS.map((step, i) => (
        <li
          key={step.badge}
          className={styles.step}
          data-active={active === null || active === i ? '' : undefined}
          aria-current={active === i ? 'step' : undefined}
        >
          <span className={styles.badge} data-color={step.color}>
            {step.badge}
          </span>
          <h3 className={styles.h3}>{step.title}</h3>
          <p className={styles.body}>{step.text}</p>
        </li>
      ))}
    </ol>
  )
}

function How({ stacked }: { stacked: boolean }) {
  return (
    <section id="how" className={styles.section}>
      <div className={styles.inner}>
        <div className={styles.copy}>
          <h2 className={styles.h2}>노트를 쓰면, 이어지는 문장은 CAPSTONE이 찾습니다</h2>
          <p className={styles.body}>
            관련 노트를 찾고, 어떻게 이어지는지 설명하고, 이어진다는 것을 알아채는 일은 CAPSTONE이
            합니다. 카드를 읽고 이해했는지만 답하면 됩니다.
          </p>
        </div>
      </div>

      {stacked ? (
        // 좁은 화면·움직임 줄이기: 고정 장면 대신 네 장의 그림을 세로로 쌓는다
        <div className={styles.inner}>
          <StepList active={null} />
          <div className={styles.frames}>
            {SCENE_LABELS.map((label, i) => (
              <figure key={label} className={styles.frame}>
                <MiniApp progress={[0.22, 0.5, 0.7, 1][i]} label={label} />
                <figcaption className={styles.caption}>
                  {i + 1}. {label}
                </figcaption>
              </figure>
            ))}
          </div>
        </div>
      ) : (
        <Pinned scenes={4} label="작동 방식 장면">
          {(scene) => (
            <div className={styles.pinStage}>
              <div className={styles.pinSteps}>
                <StepList active={SCENE_STEP[scene]} />
                <p className={styles.srOnly} aria-live="polite">
                  {SCENE_LABELS[scene]}
                </p>
              </div>
              <div className={styles.pinFigure}>
                <MiniApp label="CAPSTONE 화면. 노트를 쓰면 추천 카드가 오른쪽 패널에 나타나고, 카드를 노트로 끌어다 놓으면 본문에 들어간다." />
                <p className={styles.caption}>
                  실제 화면. 추천 카드는 오른쪽 패널에만 나타나 노트 작성을 끊지 않습니다.
                </p>
              </div>
            </div>
          )}
        </Pinned>
      )}

      <div className={styles.inner}>
        <div className={styles.copy}>
          <h3 className={styles.h3Large}>쓰던 노트를 가져와서 시작합니다</h3>
          <p className={styles.body}>
            추천은 쌓아 둔 노트끼리 비교해서 나옵니다. 노트가 여러 개 있어야 이어지는 문장을 찾을 수
            있습니다.
          </p>
        </div>
        <div className={styles.cards3}>
          {IMPORT_CARDS.map((c) => (
            <div key={c.title} className={styles.card}>
              <h4 className={styles.cardTitle}>{c.title}</h4>
              <p className={styles.cardText}>{c.text}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

function Answers({ start }: { start: () => void }) {
  return (
    <section className={`${styles.section} ${styles.yellow}`}>
      <div className={styles.inner}>
        <h2 className={styles.h2}>카드에 답하는 방법은 세 가지입니다</h2>
        <div className={styles.cards3}>
          {ANSWERS.map((c) => (
            <div key={c.title} className={styles.card}>
              <h3 className={styles.cardTitle}>{c.title}</h3>
              <p className={styles.cardText}>{c.text}</p>
            </div>
          ))}
        </div>
        <AnswersDemo />
        <div className={styles.actionsRow}>
          <button type="button" className={styles.buttonDark} onClick={start}>
            Google 계정으로 시작하기
          </button>
          <p className={styles.note}>분석은 노트 하나에 25초쯤 걸립니다.</p>
        </div>
      </div>
    </section>
  )
}

function Evidence() {
  return (
    <section id="evidence" className={styles.section} data-calm>
      <div className={`${styles.inner} ${styles.split}`}>
        <div className={styles.copy}>
          <h2 className={styles.h2}>근거를 확인하지 못한 결론은 보여 주지 않습니다</h2>
          <p className={styles.body}>
            그럴듯한 연결도 근거 없이 받아들이면 틀린 지식이 됩니다. 2차 설문에서 틀린 진술을
            제시했을 때, 응답 22개 중 6개(27.3%)가 맞다고 골랐습니다(분석 14명).
          </p>
          <p className={styles.limit}>
            CAPSTONE은 결론이 사실임을 증명하지는 못합니다. 결론이 두 노트와 실제 웹 출처에
            근거하는지를 확인하고, 사실이 의심되면 이유를 경고로 함께 보여 줍니다. 최종 판단은 직접
            합니다.
          </p>
        </div>
        <ul className={styles.checks}>
          {CHECKS.map((c) => (
            <li key={c.title} className={styles.check}>
              <svg className={styles.checkIcon} viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="12" r="10.5" />
                <path d="M7 12.5l3.2 3.2L17 9" />
              </svg>
              <div>
                <h3 className={styles.checkTitle}>{c.title}</h3>
                <p className={styles.cardText}>{c.text}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
      <div className={styles.inner}>
        <EvidenceDemo />
      </div>
    </section>
  )
}

function CompareRow({ row }: { row: (typeof COMPARE_ROWS)[number] }) {
  const ref = useRef<HTMLTableRowElement>(null)
  const seen = useInView(ref, { threshold: 0.9 })
  return (
    <tr ref={ref}>
      <th scope="row">{row[0]}</th>
      <td>{row[1]}</td>
      <td className={styles.ours}>
        <Marker color="a" play={seen} mode="pass" duration={560}>
          {row[2]}
        </Marker>
      </td>
    </tr>
  )
}

function Compare() {
  return (
    <section className={`${styles.section} ${styles.sand}`} data-calm>
      <div className={styles.inner}>
        <div className={styles.copy}>
          <h2 className={styles.h2}>AI에 물어보면 되지 않나요?</h2>
          <p className={styles.body}>
            범용 AI는 물으면 연결을 잘 설명합니다. 다만 물으려면 두 내용이 이어진다는 것을 먼저
            알아채야 합니다. 1차 설문(66명)에서 AI 도구에 노트나 자료를 넣고 질문해 본 응답자는
            90.9%(60명)였지만, 두 과목 사이의 연결을 물어본 응답자는 39.4%(26명)였습니다.
          </p>
        </div>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <td />
                <th scope="col">범용 AI 채팅</th>
                <th scope="col" className={styles.oursHead}>
                  CAPSTONE
                </th>
              </tr>
            </thead>
            <tbody>
              {COMPARE_ROWS.map((row) => (
                <CompareRow key={row[0]} row={row} />
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  )
}

function Graph() {
  const frame = useRef<HTMLDivElement>(null)
  const show = useInView(frame, { threshold: 0.3 })
  return (
    <section className={styles.section} data-calm>
      <div className={`${styles.inner} ${styles.split}`}>
        <div className={styles.copy}>
          <h2 className={styles.h2}>노트에 적은 내용을 주제별로 돌아봅니다</h2>
          <p className={styles.body}>
            그래프는 최상위 주제부터 보여 주고, 주제를 누르면 하위 주제와 키워드로 한 단계씩
            내려갑니다.
          </p>
          <ul className={styles.dashList}>
            {GRAPH_POINTS.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
        <figure className={styles.graphFigure}>
          <div ref={frame} className={styles.graphFrame}>
            {show && (
              <Suspense fallback={null}>
                <LandingGraph />
              </Suspense>
            )}
          </div>
          <figcaption className={styles.caption}>
            예시 데이터로 그린 주제 연결 그래프입니다. 포인터를 올리면 이어진 선이 밝아집니다.
          </figcaption>
        </figure>
      </div>
    </section>
  )
}

function Faq() {
  return (
    <section id="faq" className={`${styles.section} ${styles.sand}`} data-calm>
      <div className={styles.narrow}>
        <h2 className={styles.h2}>자주 묻는 질문</h2>
        <div className={styles.faq}>
          {FAQ.map((item, i) => (
            <details key={item.q} className={styles.faqItem} open={i === 0}>
              <summary>
                {item.q}
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M6 9l6 6 6-6" />
                </svg>
              </summary>
              <p>{item.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  )
}

function Final({ start }: { start: () => void }) {
  const ref = useRef<HTMLHeadingElement>(null)
  const seen = useInView(ref, { threshold: 0.6 })
  return (
    <section className={`${styles.section} ${styles.final}`}>
      <div className={styles.narrow}>
        <h2 ref={ref} className={styles.finalTitle}>
          <Marker color="a" play={seen} duration={700}>
            지난 학기 노트
          </Marker>
          가,{' '}
          <Marker color="b" play={seen} duration={700} direction="rtl">
            이번 학기 노트
          </Marker>
          와 이어집니다
        </h2>
        <p className={styles.lead}>
          노트를 가져오고 평소처럼 쓰면 됩니다. 이어지는 문장을 찾으면 추천 카드가 패널에
          나타납니다.
        </p>
        <button
          type="button"
          className={styles.buttonPrimary}
          data-bounce={seen || undefined}
          style={{ '--bounce-delay': '780ms' } as CSSProperties}
          onClick={start}
        >
          Google 계정으로 시작하기
        </button>
        <p className={styles.caption}>
          CAPSTONE은 2026년 2학기 캡스톤디자인 프로젝트이고, 지금 실제 사용자와 함께 추천의 쓸모를
          평가하고 있습니다.
        </p>
      </div>
    </section>
  )
}
