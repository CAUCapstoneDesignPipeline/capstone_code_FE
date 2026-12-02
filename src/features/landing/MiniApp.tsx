import { useEffect, useRef, type CSSProperties } from 'react'
import { EXAMPLE } from './content'
import styles from './MiniApp.module.css'

/** 축소 앱 화면의 설계 크기. 바깥 폭에 맞춰 통째로 줄이거나 키운다 */
const WIDTH = 960

interface MiniAppProps {
  /**
   * 고정한 진행률. 주면 이 장면 그대로 멈춘 그림이다 (좁은 화면·움직임 줄이기의 네 장 그림).
   * 주지 않으면 바깥 고정 구간의 --progress를 따른다.
   */
  progress?: number
  /** 화면 읽기 프로그램에 줄 설명 */
  label: string
}

/**
 * 축소 앱 화면 (작업계획 5장 MiniApp). 영상이 아니라 DOM으로 그린 노트 목록·편집기·추천 패널이다.
 * 색과 간격은 앱의 CSS 변수를 그대로 써서 실제 앱과 같은 모양을 유지한다.
 * --progress 하나로 네 장면이 이어진다: ① 글자가 쳐진다 ② 두 노트의 문장이 칠해지고 이어진다
 * ③ 추천 카드가 들어온다 ④ 카드가 노트로 끌려가 본문에 들어간다. 움직이는 속성은 transform과 opacity뿐이다.
 */
export function MiniApp({ progress, label }: MiniAppProps) {
  const outer = useRef<HTMLDivElement>(null)

  // 설계 크기(960)를 바깥 폭에 맞춘다
  useEffect(() => {
    const el = outer.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const fit = () => el.style.setProperty('--mini-scale', String(el.clientWidth / WIDTH))
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const style = progress === undefined ? undefined : ({ '--progress': progress } as CSSProperties)

  return (
    <div ref={outer} className={styles.outer} role="img" aria-label={label}>
      <div className={styles.mini} style={style} aria-hidden="true">
        <aside className={styles.sidebar}>
          <p className={styles.brand}>CAPSTONE</p>
          <ul className={styles.tree}>
            <li className={styles.topic}>
              운영체제 <span className={styles.count}>2</span>
            </li>
            <li className={styles.topic} data-open>
              데이터베이스 <span className={styles.count}>2</span>
            </li>
            <li className={styles.note} data-selected>
              {EXAMPLE.a.noteTitle}
            </li>
            <li className={styles.note}>인덱스</li>
            <li className={styles.topic}>
              알고리즘·자료구조 <span className={styles.count}>4</span>
            </li>
            <li className={styles.topic}>
              컴퓨터구조 <span className={styles.count}>3</span>
            </li>
          </ul>
        </aside>

        <section className={styles.editor}>
          <p className={styles.crumb}>데이터베이스 › {EXAMPLE.a.noteTitle}</p>
          <p className={styles.title}>{EXAMPLE.a.noteTitle}</p>
          <p className={styles.line}>
            <span className={styles.typed}>
              <span className={styles.band} data-color="a" />
              {EXAMPLE.a.quote}
              <span className={styles.cover} />
            </span>
          </p>
          <div className={styles.inserted}>
            <p className={styles.insertedLabel}>새로 이해한 지식</p>
            <p className={styles.insertedBody}>{EXAMPLE.conclusion}</p>
          </div>
        </section>

        <aside className={styles.panel}>
          <p className={styles.panelHead}>
            새로운 지식 추천 <span className={styles.mono}>1 / 3</span>
          </p>
          <span className={styles.panelEmpty} />
        </aside>

        {/* ② 다른 노트의 문장과 잇는 선 */}
        <div className={styles.peek}>
          <p className={styles.peekLabel}>
            운영체제 · <span>{EXAMPLE.b.noteTitle}</span>
          </p>
          <p className={styles.peekLine}>
            <span className={styles.band} data-color="b" />
            {EXAMPLE.b.quote}
          </p>
        </div>
        <span className={styles.link} />

        {/* ③·④ 추천 카드: 패널로 들어왔다가 노트로 끌려간다 */}
        <div className={styles.card}>
          <p className={styles.row}>
            <span className={styles.mono}>A</span>
            <span>
              <span className={styles.static} data-color="a">
                {EXAMPLE.a.quote}
              </span>
            </span>
          </p>
          <p className={styles.row}>
            <span className={styles.mono}>B</span>
            <span>
              <span className={styles.static} data-color="b">
                {EXAMPLE.b.quote}
              </span>
            </span>
          </p>
          <div className={styles.conclusion}>
            <p className={styles.conclusionLabel}>결론</p>
            <p>{EXAMPLE.conclusion}</p>
          </div>
        </div>
      </div>
    </div>
  )
}
