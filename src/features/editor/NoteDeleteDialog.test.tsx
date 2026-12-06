import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { OpenRecommendation } from '../../api'
import { NoteDeleteDialog } from './NoteDeleteDialog'
import { isEvidenceOfOpenRecommendation, noteDeleteDescription } from './noteDelete'

const rec = (a: string, b: string) =>
  ({ id: `${a}-${b}`, evidenceA: { noteId: a }, evidenceB: { noteId: b } }) as OpenRecommendation

describe('노트 삭제 확인 문구', () => {
  it('답을 기다리는 추천의 근거(A·B 어느 쪽이든)이면 알 수 있다', () => {
    const list = [rec('n1', 'n2'), rec('n3', 'n4')]
    expect(isEvidenceOfOpenRecommendation(list, 'n1')).toBe(true)
    expect(isEvidenceOfOpenRecommendation(list, 'n4')).toBe(true)
    expect(isEvidenceOfOpenRecommendation(list, 'n9')).toBe(false)
    expect(isEvidenceOfOpenRecommendation(undefined, 'n1')).toBe(false)
  })

  it('근거이면 추천이 근거를 잃는다고 알리고, 모르면 그럴 수 있다고 알린다', () => {
    expect(noteDeleteDescription(true)).toBe(
      '삭제한 노트는 되돌릴 수 없습니다. 이 노트는 추천의 근거로 쓰였습니다. 삭제하면 그 추천은 근거를 잃습니다.',
    )
    expect(noteDeleteDescription(false)).toContain('추천의 근거로 쓰인 노트라면')
    expect(noteDeleteDescription(false)).toContain('근거를 잃습니다')
  })
})

describe('노트 삭제 확인 창', () => {
  it('제목과 근거 소실 안내를 보이고 취소 버튼이 있다', () => {
    const html = renderToStaticMarkup(
      <NoteDeleteDialog
        title="OSI 7계층"
        usedAsEvidence
        pending={false}
        onConfirm={() => {}}
        onCancel={() => {}}
      />,
    )
    expect(html).toContain('OSI 7계층')
    expect(html).toContain('노트를 삭제할까요?')
    expect(html).toContain('삭제하면 그 추천은 근거를 잃습니다')
    expect(html).toContain('>삭제</button>')
    expect(html).toContain('>취소</button>')
  })

  it('삭제를 누르는 쪽(onConfirm)만 요청으로 이어지고, 그리기만 해서는 불리지 않는다', () => {
    const onConfirm = vi.fn()
    const tree = NoteDeleteDialog({
      title: 't',
      usedAsEvidence: false,
      pending: false,
      onConfirm,
      onCancel: () => {},
    })
    expect(onConfirm).not.toHaveBeenCalled()
    ;(tree.props as { onConfirm: () => void }).onConfirm()
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })
})
