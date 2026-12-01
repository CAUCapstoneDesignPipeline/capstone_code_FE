import { describe, expect, it } from 'vitest'
import { ApiError, type ApiErrorCode } from '../../api'
import { deleteTopicMoves, moveTopicErrorMessage } from './topicDialogs'

describe('주제 삭제 안내 (BE #141: 한 단계 위로)', () => {
  it('하위 주제를 지우면 노트와 하위 주제가 부모 주제로', () => {
    expect(deleteTopicMoves({ parentName: '네트워크', noteCount: 3, childCount: 2 })).toEqual({
      notesTo: '네트워크',
      childrenTo: '네트워크',
      sentence: '이 주제의 하위 주제 2개와 노트 3개는 지워지지 않고 네트워크로 옮겨집니다.',
    })
  })

  it('최상위 주제: 노트는 미분류로, 하위 주제는 최상위로', () => {
    expect(deleteTopicMoves({ parentName: null, noteCount: 3, childCount: 0 }).sentence).toBe(
      '이 주제의 노트 3개는 지워지지 않고 미분류로 옮겨집니다.',
    )
    expect(deleteTopicMoves({ parentName: null, noteCount: 0, childCount: 2 }).sentence).toBe(
      '이 주제의 하위 주제 2개는 지워지지 않고 최상위로 옮겨집니다.',
    )
    expect(deleteTopicMoves({ parentName: null, noteCount: 1, childCount: 1 }).sentence).toBe(
      '이 주제의 하위 주제 1개는 최상위로, 노트 1개는 미분류로 옮겨집니다. 지워지지 않습니다.',
    )
  })

  it('비었으면', () => {
    expect(deleteTopicMoves({ parentName: 'DB', noteCount: 0, childCount: 0 }).sentence).toBe(
      '이 주제에는 하위 주제와 노트가 없습니다.',
    )
  })
})

describe('주제 이동 실패 안내', () => {
  const err = (code: ApiErrorCode, details: Record<string, unknown> = {}) =>
    new ApiError(code, '서버 문구', 409, details)
  it('같은 이름 · 자기 하위 주제 아래 · 그 밖', () => {
    expect(moveTopicErrorMessage(err('TOPIC_NAME_TAKEN'))).toBe(
      '옮길 곳에 같은 이름의 주제가 있습니다.',
    )
    expect(
      moveTopicErrorMessage(
        err('VALIDATION_FAILED', { fields: [{ field: 'parentId', reason: 'cycle' }] }),
      ),
    ).toBe('자기 자신이나 하위 주제 아래로는 옮길 수 없습니다.')
    expect(moveTopicErrorMessage(err('INTERNAL'))).toBe('옮기지 못했습니다. 서버 문구')
  })
})
