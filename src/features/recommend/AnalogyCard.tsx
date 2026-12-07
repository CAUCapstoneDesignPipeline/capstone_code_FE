import type {
  Recommendation,
  RecommendationAnalogy,
  RecommendationAnalogyMapping,
  RecommendationEvidence,
} from '../../api'
import { headingTrail } from '../../lib/insertedKnowledge'
import styles from './AnalogyCard.module.css'
import { useNoteTopicName } from './noteTopic'

/** 카드 머리의 종류 표시. 한 패널에 새 결론 추천과 섞여 나오므로 글로 알린다 (docs #55 제안서 5.5). 머리는 RecommendView가 그린다 */
export const ANALOGY_KIND_LABEL = '대응형'
/** 새 결론 추천 카드의 종류 표시 */
export const CONCLUSION_KIND_LABEL = '연결형'
/** 두 문단에 공통인 발상 한 문장 (analogy.idea) */
export const ANALOGY_IDEA_LABEL = '공통 발상'
/** 대응 표의 접근 이름. 두 노트에서 서로 대응하는 항목을 나란히 둔 표다 */
export const ANALOGY_TABLE_LABEL = '대응 항목'
/** 비유가 깨지는 지점 (analogy.difference) */
export const ANALOGY_DIFFERENCE_LABEL = '다른 점'

/** 대응 표 칸의 근거 key. 패널이 누른 근거를 `${카드 id}:${key}`로 기억한다 (기존 카드의 a·b와 겹치지 않는다) */
const mappingEvidenceKey = (side: 'a' | 'b', index: number) => `${side}${index}`

export interface AnalogyCardProps {
  /** 카드. 근거 A가 이 패널의 노트(왼쪽 열), B가 다른 노트(오른쪽 열)다 */
  recommendation: Pick<Recommendation, 'id' | 'evidenceA' | 'evidenceB'>
  analogy: RecommendationAnalogy
  /** 패널이 기억하는 누른 근거 (`${카드 id}:${key}`) */
  shownEvidence: string | null
  /** 대응 표의 칸을 누르면 그 항목의 근거 문장이 있는 노트를 열고 문장을 강조한다 (W3-12와 같다) */
  onOpenEvidence: (key: string, evidence: RecommendationEvidence) => void
}

/**
 * 비슷한 개념 카드의 본문 (docs api/rules.md "비슷한 개념 추천", 제안서 2장): 공통 발상 · 대응 표 · 다른 점.
 * 끌기 손잡이·답 버튼·"비슷한 연결"은 기존 카드(RecommendView)의 것을 그대로 두고, 근거 A·B와 결론 자리만 바꾼다.
 * 두 노트의 주제 이름은 기존 근거처럼 사이드바 목록에서 찾는다.
 */
export function AnalogyCard(props: AnalogyCardProps) {
  const topicA = useNoteTopicName(props.recommendation.evidenceA.noteId)
  const topicB = useNoteTopicName(props.recommendation.evidenceB.noteId)
  return <AnalogyCardView {...props} topicA={topicA} topicB={topicB} />
}

/** 머리글 한 칸: 노트 제목 › 문단 제목 · 주제 (기존 근거의 출처 줄과 같은 모양) */
function ColumnHeader({ trail, topic }: { trail: string; topic: string | null }) {
  return (
    <th scope="col" className={styles.head}>
      <span className={styles.noteTitle}>{trail}</span>
      {topic && <span> · {topic}</span>}
    </th>
  )
}

/** 표의 칸 하나: 항목 이름과 그 근거 문장. 누르면 그 노트를 열고 문장을 강조한다 */
function MappingCell({
  item,
  evidence,
  selected,
  onOpen,
}: {
  item: string
  evidence: RecommendationEvidence
  selected: boolean
  onOpen: () => void
}) {
  return (
    <td className={styles.cell}>
      <button
        type="button"
        className={styles.cellButton}
        aria-pressed={selected}
        aria-label={`${item}, ${evidence.noteTitle} 열고 근거 문장 보기: ${evidence.quote}`}
        onClick={onOpen}
      >
        <span className={styles.item}>{item}</span>
        <span className={styles.quote}>{evidence.quote}</span>
      </button>
    </td>
  )
}

/** 훅을 쓰지 않는 그림 부분 (테스트가 바로 부른다) */
export function AnalogyCardView({
  recommendation,
  analogy,
  shownEvidence,
  onOpenEvidence,
  topicA,
  topicB,
}: AnalogyCardProps & { topicA: string | null; topicB: string | null }) {
  const { id, evidenceA, evidenceB } = recommendation
  const cell = (m: RecommendationAnalogyMapping, side: 'a' | 'b', i: number) => {
    const key = mappingEvidenceKey(side, i)
    const evidence = side === 'a' ? m.evidenceA : m.evidenceB
    return (
      <MappingCell
        item={side === 'a' ? m.itemA : m.itemB}
        evidence={evidence}
        selected={shownEvidence === `${id}:${key}`}
        onOpen={() => onOpenEvidence(key, evidence)}
      />
    )
  }
  return (
    <>
      <section className={styles.idea} aria-label={ANALOGY_IDEA_LABEL}>
        <h3 className={styles.label}>{ANALOGY_IDEA_LABEL}</h3>
        <p className={styles.ideaText}>{analogy.idea}</p>
      </section>
      <table className={styles.table} aria-label={ANALOGY_TABLE_LABEL}>
        <thead>
          <tr>
            <ColumnHeader
              trail={headingTrail(evidenceA.noteTitle, analogy.headingPathA)}
              topic={topicA}
            />
            <ColumnHeader
              trail={headingTrail(evidenceB.noteTitle, analogy.headingPathB)}
              topic={topicB}
            />
          </tr>
        </thead>
        <tbody>
          {analogy.mappings.map((m, i) => (
            <tr key={i}>
              {cell(m, 'a', i)}
              {cell(m, 'b', i)}
            </tr>
          ))}
        </tbody>
      </table>
      <section className={styles.difference} aria-label={ANALOGY_DIFFERENCE_LABEL}>
        <h3 className={styles.label}>{ANALOGY_DIFFERENCE_LABEL}</h3>
        <p className={styles.differenceText}>{analogy.difference}</p>
      </section>
    </>
  )
}
