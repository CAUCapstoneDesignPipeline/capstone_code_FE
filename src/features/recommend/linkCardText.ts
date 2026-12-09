// 연결형 카드(kind=link, docs #92)의 화면 문구. 경고 문구는 계약(api/rules.md "연결형 카드")에 적힌 그대로이고,
// 웹 출처 안내는 계약이 요구하는 뜻("웹에서 온 내용이 섞였고 결론이 참인지 보증하지 않는다")을 기존 카드 말투로 옮겼다.
import type { RecommendationLinkWarning } from '../../api'

/**
 * 연결형 카드의 경고 문구 (docs api/rules.md "연결형 카드"의 "기존 필드와 새 필드"). 계약에 적힌 문구 그대로다.
 * 카드에만 보이고 노트에 넣는 블록에는 넣지 않는다
 */
export const LINK_WARNING_TEXT: Readonly<Record<RecommendationLinkWarning, string>> = {
  conclusion_may_be_wrong: '결론이 틀렸을 수 있음',
  note_may_be_wrong: '노트 문장이 틀렸을 수 있음',
}

/** 연결형 카드의 외부 지식 출처 줄에서 주소 앞에 붙는 말. 노트 밖(웹)에서 온 문장임을 알린다 */
export const LINK_SOURCE_LABEL = '웹 출처'

/** 웹 출처가 있는 연결형 카드의 안내: 웹에서 온 내용이 섞였고 결론이 맞는지는 보증하지 않는다 (계약이 요구하는 안내, 문구는 FE가 정했다) */
export const LINK_WEB_NOTICE =
  '웹에서 찾은 내용이 섞인 결론입니다. 결론이 맞는지는 보증하지 않습니다.'

/** 웹 출처가 오지 않은 연결형 카드의 안내 (계약상 늘 오지만, 오지 않아도 보증하지 않는다는 말은 남긴다) */
export const LINK_NO_SOURCE_NOTICE =
  '출처를 찾지 못한 결론입니다. 결론이 맞는지는 보증하지 않습니다.'
