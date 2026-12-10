import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { analogyCard } from '../../test/analogyFixture'
import { ChatView } from './ChatView'
import type { ChatConversation } from './chatConversation'
import type { ChatSession } from './useChatSession'

function view(messages: ChatConversation['messages'], streaming = false) {
  const conversation: ChatConversation = { recommendationId: 'r1', conversationId: 'c1', messages }
  const session = {
    conversation,
    notice: null,
    streaming,
    open: () => {},
    send: () => {},
    stop: () => {},
    retry: () => {},
    restart: () => {},
  } satisfies ChatSession
  return renderToStaticMarkup(
    <ChatView recommendation={analogyCard()} session={session} conversation={conversation} />,
  )
}

describe('ChatView 말풍선', () => {
  it('챗봇 답의 굵게·목록은 서식으로, 내 말은 글자 그대로 보인다 (Q-09)', () => {
    const out = view([
      { id: 'u1', role: 'user', text: '**굵게**는 뭐예요?' },
      { id: 'a1', role: 'assistant', text: '**핵심**\n\n- 하나\n- 둘' },
    ])
    expect(out).toContain('<strong>핵심</strong>')
    // 컨텍스트 목록(li 둘)을 뺀 대화 안의 목록 항목
    expect(out.slice(out.indexOf('role="log"')).match(/<li/g)).toHaveLength(4)
    expect(out).toContain('**굵게**는 뭐예요?')
    expect(out).not.toContain('**핵심**')
  })

  it('답을 받는 중에도 서식이 서고, 아직 빈 답은 도는 아이콘이다', () => {
    const out = view(
      [
        { id: 'u1', role: 'user', text: '질문' },
        { id: 'a1', role: 'assistant', text: '앞부분 **굵' },
      ],
      true,
    )
    expect(out).toContain('**굵')
    expect(view([{ id: 'a1', role: 'assistant', text: '' }], true)).toMatch(/class="[^"]*spin/)
  })

  it('답에 든 HTML은 요소가 되지 않는다', () => {
    const out = view([
      { id: 'a1', role: 'assistant', text: '<img src=x onerror=alert(1)> <script>x</script>' },
    ])
    expect(out).not.toContain('<img')
    expect(out).not.toContain('<script')
    expect(out).toContain('&lt;script&gt;')
  })
})
