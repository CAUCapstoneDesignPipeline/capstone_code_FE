import type { Recommendation } from '../../api'
import { Button } from '../../components/Button'
import type { ChatConversation } from '../recommend/chatConversation'
import { ChatView } from '../recommend/ChatView'
import type { ChatSession } from '../recommend/useChatSession'
import { CONFUSED_TEXT } from './galaxy'
import styles from './GraphView.module.css'

interface Props {
  /** 누른 지식 노드(◇)의 이름 */
  label: string
  recommendation: Recommendation
  session: ChatSession
  conversation: ChatConversation
  onClose: () => void
}

/**
 * 이해 안 된 지식(◇)을 눌렀을 때 그래프 위에 여는 챗봇 (12/01 결정 4, W3-23c → W3-03).
 * 그래프 화면에는 추천 패널이 없으므로(W3-13) 패널의 ChatView를 그대로 팝업에 띄운다. 닫으면 받던 답을 끊는다.
 */
export function GalaxyChatPopup({ label, recommendation, session, conversation, onClose }: Props) {
  return (
    <section
      className={`${styles.docsPopup} ${styles.chatPopup}`}
      aria-labelledby="galaxy-chat-title"
    >
      <header className={styles.docsHeader}>
        <h2 id="galaxy-chat-title" className={styles.docsTitle}>
          챗봇 · 쉽게 풀어보기
        </h2>
        <Button variant="text-link" onClick={onClose}>
          닫기
        </Button>
      </header>
      <p className={styles.caption}>
        {label} · <span className={styles.confusedText}>{CONFUSED_TEXT}</span>
      </p>
      <ChatView
        key={recommendation.id}
        recommendation={recommendation}
        session={session}
        conversation={conversation}
      />
    </section>
  )
}
