import { describe, expect, it } from 'vitest'
import { conclusionMarkdown } from './conclusionMarkdown'

const evidence = (noteTitle: string, quote: string) => ({
  noteId: 'n',
  noteTitle,
  noteVersion: 1,
  startOffset: 0,
  endOffset: quote.length,
  quote,
})

describe('결론 Markdown 복사 (찾은 연결)', () => {
  it('결론 한 문단과 양쪽 근거 문장을 노트 제목과 함께 담는다', () => {
    expect(
      conclusionMarkdown({
        conclusion: '두 대기열 모두 넘치기 전에 들어오는 양을 줄인다.',
        evidenceA: evidence('혼잡 제어', '혼잡 창을 줄여 손실을 막는다.'),
        evidenceB: evidence('스케줄링', '대기열이 길면 작업을 늦춘다.'),
      }),
    ).toBe(
      [
        '**결론** 두 대기열 모두 넘치기 전에 들어오는 양을 줄인다.',
        '',
        '- 혼잡 제어: 혼잡 창을 줄여 손실을 막는다.',
        '- 스케줄링: 대기열이 길면 작업을 늦춘다.',
      ].join('\n'),
    )
  })

  it('줄바꿈은 한 줄로 합치고 Markdown 특수문자는 이스케이프한다', () => {
    const md = conclusionMarkdown({
      conclusion: '  a*b 는\n [링크] 가 아니다  ',
      evidenceA: evidence('# 제목', '첫 줄\r\n둘째 줄'),
      evidenceB: evidence('x_y', '`코드`'),
    })
    expect(md.split('\n')).toEqual([
      '**결론** a\\*b 는 \\[링크\\] 가 아니다',
      '',
      '- \\# 제목: 첫 줄 둘째 줄',
      '- x\\_y: \\`코드\\`',
    ])
  })
})
