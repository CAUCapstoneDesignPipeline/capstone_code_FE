import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Features, Topic, TopicList } from '../../api'
import { keys } from '../../data/queries'
import { ImportDialog } from './ImportDialog'

const base = { sortOrder: 0, noteCount: 0, colorSlot: 1, createdAt: '2026-03-02T00:00:00Z' }
/** 지어낸 주제: 학기를 적은 과목, 적지 않은 과목, 하위 주제 */
const written: Topic = { ...base, id: 'os', parentId: null, name: '운영체제' }
const blank: Topic = { ...base, id: 'db', parentId: null, name: '데이터베이스', colorSlot: 2 }
const child: Topic = { ...base, id: 'vm', parentId: 'os', name: '가상 메모리' }
const topics: TopicList = {
  topics: [{ ...written, termYear: 2025, term: 'second' }, blank, child],
  unassignedNoteCount: 0,
}

const OFF: Features = {
  graphV2Enabled: false,
  graphV2StarfieldEnabled: false,
  graphV2SandEnabled: false,
}
const ON: Features = { ...OFF, reminderEnabled: true }

function render(defaultTopicId: string | null, features: Features | undefined) {
  const qc = new QueryClient()
  qc.setQueryData(keys.topics, topics)
  if (features) qc.setQueryData(keys.features, features)
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <ImportDialog
        run={null}
        defaultTopicId={defaultTopicId}
        onStart={() => {}}
        onClose={() => {}}
        onDone={() => {}}
      />
    </QueryClientProvider>,
  )
}

describe('가져오기 대화 상자의 수강 학기 입력 (docs #61)', () => {
  it.each([
    ['알림이 꺼진 계정', 'db', OFF],
    ['기능 플래그를 받지 못한 때', 'db', undefined],
    ['하위 주제를 고른 때', 'vm', ON],
    ['미분류를 고른 때', null, ON],
  ])('%s에는 입력이 없고 가져오기 화면은 그대로다', (_, topicId, features) => {
    const html = render(topicId, features)
    expect(html).not.toContain('수강 학기')
    expect(html).not.toContain('<select')
    expect(html).toContain('넣을 주제')
    expect(html).toContain('>가져오기</button>')
  })

  it('켜진 계정에서 학기가 빈 최상위 주제를 고르면 적을 수 있다', () => {
    const html = render('db', ON)
    expect(html).toContain('수강 학기')
    expect(html).toContain('<option value="" selected="">연도</option>')
    // 가져오기 버튼은 그대로다
    expect(html).toContain('>가져오기</button>')
  })

  it('이미 적힌 최상위 주제는 그 값을 보인다', () => {
    const html = render('os', ON)
    expect(html).toContain('<option value="2025" selected="">2025</option>')
    expect(html).toMatch(/aria-pressed="true"[^>]*>2학기</)
  })

  it('꺼진 계정의 화면은 켜진 계정에서 입력만 뺀 것과 같다', () => {
    const off = render('db', OFF)
    const on = render('db', ON)
    expect(on.replace(/<div class="_field_[^"]*" role="group".*?<\/div><\/div><\/div>/, '')).toBe(
      off,
    )
  })
})
