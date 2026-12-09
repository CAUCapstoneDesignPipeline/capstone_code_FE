import { useState } from 'react'
import type { OpenRecommendation, RecommendationEvidence } from '../../api'
import { Button } from '../../components/Button'
import { EvidenceQuote } from '../../components/EvidenceQuote'
import {
  ANSWER_BUTTONS,
  linkOf,
  recommendationKind,
  type RecommendationAnswer,
} from '../../lib/recommendations'
import { LinkWarnings, LinkWebNotice } from '../recommend/LinkCardNotice'
import { LINK_SOURCE_LABEL } from '../recommend/linkCardText'
import styles from './BridgeView.module.css'
import { BRIDGE_ANALOGY_IDEA_TEXT, BRIDGE_ANALOGY_TEXT, conclusionOf } from './bridges'

/**
 * 그래프 v2 패널 위쪽: 고른 주제 쌍(또는 주제)의 확인 전 연결을 한 장씩 보이고 그 자리에서 답한다 (#108).
 * 결론은 여기서 카드를 열 때 처음 보인다 (캔버스의 점선은 수만 그린다). 답하면 카드가 빠지고 다음 카드가 온다.
 * 카드를 노트에 끌어다 놓는 일은 노트 패널에서만 한다 (그래프에는 넣을 노트가 없다).
 */
export function PendingCards({
  cards,
  onAnswer,
  onOpenEvidence,
}: {
  /** 답 대기 추천. 고른 주제가 근거 A 쪽이다 (waitingForSelection) */
  cards: readonly OpenRecommendation[]
  onAnswer: (id: string, action: RecommendationAnswer) => void
  onOpenEvidence: (evidence: RecommendationEvidence) => void
}) {
  // 보고 있는 카드는 id로 기억한다. 답해서 빠지면 같은 자리의 다음 카드(마지막이면 앞 카드)를 본다
  const [currentId, setCurrentId] = useState<string | null>(null)
  if (cards.length === 0) return null
  const found = currentId === null ? -1 : cards.findIndex((c) => c.id === currentId)
  const index = found < 0 ? 0 : found
  const card = cards[index]
  const { analogy, conclusion } = conclusionOf(card)
  // 연결형 카드: 웹 출처 표시·경고·안내를 노트 패널의 카드와 같게 보인다 (docs #92)
  const isLink = recommendationKind(card) === 'link'

  function answer(action: RecommendationAnswer) {
    setCurrentId((cards[index + 1] ?? cards[index - 1])?.id ?? null)
    onAnswer(card.id, action)
  }

  return (
    <section className={styles.pending} aria-labelledby="bridge-pending-title">
      <header className={styles.pendingHeader}>
        <h3 id="bridge-pending-title" className={styles.panelLabel}>
          확인할 연결 {cards.length}
        </h3>
        {cards.length > 1 && (
          <nav className={styles.pendingPager} aria-label="확인할 연결 넘기기">
            <button
              type="button"
              className={styles.pagerButton}
              disabled={index <= 0}
              onClick={() => setCurrentId(cards[index - 1].id)}
            >
              이전
            </button>
            <span className={styles.caption}>
              {index + 1} / {cards.length}
            </span>
            <button
              type="button"
              className={styles.pagerButton}
              disabled={index >= cards.length - 1}
              onClick={() => setCurrentId(cards[index + 1].id)}
            >
              다음
            </button>
          </nav>
        )}
      </header>
      <article key={card.id} className={styles.pendingCard} aria-label="확인할 연결">
        {analogy && <span className={styles.kindTag}>{BRIDGE_ANALOGY_TEXT}</span>}
        <div className={styles.evidenceList}>
          <EvidenceQuote
            kind="evidence"
            label="A"
            quote={card.evidenceA.quote}
            noteTitle={card.evidenceA.noteTitle}
            topic={card.topicA.name}
            onOpen={() => onOpenEvidence(card.evidenceA)}
          />
          <EvidenceQuote
            kind="evidence"
            label="B"
            quote={card.evidenceB.quote}
            noteTitle={card.evidenceB.noteTitle}
            topic={card.topicB.name}
            onOpen={() => onOpenEvidence(card.evidenceB)}
          />
          {card.externalKnowledge && (
            <EvidenceQuote
              kind="external"
              label="↗"
              quote={card.externalKnowledge.summary}
              url={card.externalKnowledge.sourceUrl}
              sourceLabel={isLink ? LINK_SOURCE_LABEL : undefined}
            />
          )}
        </div>
        <section aria-label={analogy ? BRIDGE_ANALOGY_IDEA_TEXT : '결론'}>
          <h4 className={styles.panelLabel}>{analogy ? BRIDGE_ANALOGY_IDEA_TEXT : '결론'}</h4>
          <p className={styles.conclusionText}>{conclusion}</p>
          {isLink && <LinkWarnings link={linkOf(card)} />}
        </section>
        {isLink && <LinkWebNotice external={card.externalKnowledge} />}
        <div className={styles.pendingActions} role="group" aria-label="이 추천에 대한 답">
          {/* 어느 답도 권하지 않으므로 모두 secondary다 (노트 패널과 같다) */}
          {ANSWER_BUTTONS.map((b) => (
            <Button key={b.id} variant="secondary" onClick={() => answer(b.id)}>
              {b.label}
            </Button>
          ))}
        </div>
      </article>
    </section>
  )
}
