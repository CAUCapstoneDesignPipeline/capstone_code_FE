// 주제 이동·삭제 대화 상자의 문구 (BE #141 주제 계층). Figma에 없어 기존 주제 삭제 문구의 말투를 따른다.
import { isApiError, validationFields } from '../../api'
import { withRo } from '../../lib/korean'

/** 이동이 실패한 이유 (BE #141: 같은 이름 409, 자기·하위 주제 아래 400 cycle) */
export function moveTopicErrorMessage(e: Error): string {
  if (isApiError(e, 'TOPIC_NAME_TAKEN')) return '옮길 곳에 같은 이름의 주제가 있습니다.'
  if (isApiError(e, 'VALIDATION_FAILED') && validationFields(e).some((f) => f.reason === 'cycle'))
    return '자기 자신이나 하위 주제 아래로는 옮길 수 없습니다.'
  if (isApiError(e, 'NOT_FOUND')) return '옮길 주제를 찾을 수 없습니다. 목록을 새로 고쳤습니다.'
  return `옮기지 못했습니다. ${e.message}`
}

/**
 * 지울 때 하위 주제·노트가 어디로 가는지 (BE #141: 한 단계 위로).
 * 노트는 부모 주제로(최상위면 미분류로), 하위 주제는 부모 주제 아래로(최상위면 최상위로)
 */
export function deleteTopicMoves(input: {
  parentName: string | null
  noteCount: number
  childCount: number
}): { notesTo: string; childrenTo: string; sentence: string } {
  const notesTo = input.parentName ?? '미분류'
  const childrenTo = input.parentName ?? '최상위'
  const parts: string[] = []
  if (input.childCount > 0) parts.push(`하위 주제 ${input.childCount}개`)
  if (input.noteCount > 0) parts.push(`노트 ${input.noteCount}개`)
  let sentence: string
  if (parts.length === 0) sentence = '이 주제에는 하위 주제와 노트가 없습니다.'
  else if (input.parentName !== null || input.childCount === 0)
    sentence = `이 주제의 ${parts.join('와 ')}는 지워지지 않고 ${withRo(
      input.childCount > 0 ? childrenTo : notesTo,
    )} 옮겨집니다.`
  else if (input.noteCount === 0)
    sentence = `이 주제의 하위 주제 ${input.childCount}개는 지워지지 않고 최상위로 옮겨집니다.`
  else
    sentence = `이 주제의 하위 주제 ${input.childCount}개는 최상위로, 노트 ${input.noteCount}개는 미분류로 옮겨집니다. 지워지지 않습니다.`
  return { notesTo, childrenTo, sentence }
}
