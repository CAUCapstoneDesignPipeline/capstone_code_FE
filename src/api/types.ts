// openapi.yaml에서 만든 타입(schema.gen.ts)에 짧은 이름을 붙인다. schema.gen.ts는 직접 고치지 않고 `npm run gen:api`로 다시 만든다.
import type { components } from './schema.gen'

type Schemas = components['schemas']

export type Topic = Schemas['Topic']
export type TopicList = Schemas['TopicList']
export type TopicCreate = Schemas['TopicCreate']
export type TopicUpdate = Schemas['TopicUpdate']
export type TopicOrder = Schemas['TopicOrder']
export type TopicMove = Schemas['TopicMove']

export type Note = Schemas['Note']
export type NoteSummary = Schemas['NoteSummary']
export type NoteCreate = Schemas['NoteCreate']
export type NoteUpdate = Schemas['NoteUpdate']
/**
 * 노트의 출처 (docs #63, 팀 확인 전 제안). 연결한 폴더에서 읽어 온 노트(folder)에만 오고 없으면 manual이다.
 * 연결된 노트는 앱에서 고치거나 옮길 수 없다(409 NOTE_READ_ONLY). source=folder인데 linkId가 없으면 연결이 끊긴 노트다
 */
export type NoteSource = Schemas['NoteSource']

/**
 * AI 기능 사용 가능 여부 (GET /capabilities, AI-off 계약). 생성 타입은 지금 값인 false로 고정돼 있어
 * 키는 계약을 따르고 값은 나중에 켜질 것을 생각해 boolean으로 넓힌다.
 */
export type Capabilities = { [K in keyof Schemas['Capabilities']]: boolean }

// 분석·그래프는 계약이 아직 draft다 (x-contract-status: draft).
export type AnalysisJob = Schemas['AnalysisJob']
export type AnalysisStatus = AnalysisJob['status']

// 사용자가 모르는 지식 추천 (v0.4.0-draft · docs PR #22 · Figma W3-02·W3-07~09·W3-12)
/**
 * 추천 카드. id는 후보 지문으로 정해져 다시 분석해도 유지되고, 결론·근거가 바뀌면 revision이 오른다.
 * externalKnowledge는 외부 지식을 쓰지 않으면 null이다 (지금 AI는 만들지 않아 항상 null).
 */
export type Recommendation = Schemas['Recommendation']
/**
 * 추천 카드의 근거 상태. 근거 문장이 모두 지금 본문에 있는 추천만 오므로 응답은 항상 current다
 * (docs api/rules.md "추천 노출과 답"). stale·evidence_lost는 예전 응답과 맞추려고 계약 enum에만 남았다.
 */
export type RecommendationFreshness = Recommendation['freshness']
/**
 * 답할 수 있는 추천 하나 (GET /recommendations). 카드 + status(pending 답 대기 · confused 이해가 안 됨만 남김)
 * + 두 근거 노트의 지금 최상위 주제(topicA·topicB) + 가장 새 결과가 나온 시각
 */
export type OpenRecommendation = Schemas['RecommendationListItem']
export type OpenRecommendationList = Schemas['RecommendationList']
export type RecommendationJob = Schemas['RecommendationJob']
/** 끝난 추천 작업의 결과 (11/04 결정, BE #74). pending이면 null */
export type RecommendationOutcome = NonNullable<RecommendationJob['outcome']>
export type RecommendationEvidence = Schemas['RecommendationEvidence']
/**
 * 추천 종류 (docs #55·#92, 팀 확인 전 제안). 비슷한 개념 추천이나 연결형 카드가 켜진 계정의 카드에만 오고, 없으면 conclusion으로 본다.
 * 화면은 플래그를 따로 읽지 않고 응답에 온 종류대로 그린다. 꺼진 계정은 서버가 그 종류의 추천과 kind·analogy·link를 빼서 준다.
 */
export type RecommendationKind = NonNullable<Recommendation['kind']>
/** 비슷한 개념 카드의 내용 (kind=analogy인 추천·연결에만 온다). 공통 발상, 대응 항목 2~3개, 다른 점, 양쪽 제목 경로 */
export type RecommendationAnalogy = Schemas['RecommendationAnalogy']
/** 대응 항목 하나. 양쪽 근거(evidenceA·evidenceB)는 기존 근거와 같은 방식으로 눌러 연다 */
export type RecommendationAnalogyMapping = Schemas['RecommendationAnalogyMapping']
/**
 * 연결형 카드의 확인 결과 (kind=link인 추천·연결에만 온다, docs #92, 팀 확인 전 제안). 결론을 만든 것과 다른 모델의 판단이며 사실 확인이 아니다.
 * 웹 출처는 카드의 externalKnowledge(첫 출처 하나)에 있다
 */
export type RecommendationLink = Schemas['RecommendationLink']
/** 연결형 카드의 경고. 카드에만 보이고 노트에 넣는 블록에는 넣지 않는다 (docs api/rules.md "노트에 넣는 블록") */
export type RecommendationLinkWarning = RecommendationLink['warnings'][number]
/** 결론이 노트 문장에서 얼마나 멀리 갔는가 (derived · extended · hop). 화면에는 보이지 않는다 */
export type RecommendationLinkReach = RecommendationLink['reach']
/**
 * 노트의 "전에 배운 내용" 알림 (GET /notes/{noteId}/reminders, docs #59, 팀 확인 전 제안).
 * 플래그가 꺼져 있거나 분석된 적이 없으면 noteVersion은 null이고 items는 빈 배열이다
 */
export type NoteReminders = Schemas['NoteReminders']
/** 알림 하나: 지금 노트의 키워드가 처음 나온 곳(위치는 noteVersion 본문 기준)과 그 키워드를 설명한 다른 주제의 예전 노트 */
export type Reminder = Schemas['Reminder']
/** earlier는 예전 노트가 먼저 쓰였고, unknown은 작성 시각으로 선후를 가릴 수 없다 */
export type ReminderTiming = Reminder['timing']
/** 알림이 가리키는 예전 노트와 보여 줄 문장. topicId·topicName은 미분류면 null */
export type ReminderSource = Reminder['source']
export type ReminderEventRequest = Schemas['ReminderEventRequest']
/** 열람 기록의 종류. opened는 알림을 눌러 작은 창을 연 것, navigated는 그 창의 "노트 열기"로 예전 노트로 간 것 */
export type ReminderEventType = ReminderEventRequest['type']
export type ExternalKnowledge = Schemas['ExternalKnowledge']
export type RecommendationFeedback = Schemas['RecommendationFeedback']
/** 추천 챗봇 요청 (docs PR #22). 대화는 BE가 저장하지 않아 매번 지금까지의 messages를 모두 보낸다 */
export type RecommendationChatRequest = Schemas['RecommendationChatRequest']
export type RecommendationChatMessage = RecommendationChatRequest['messages'][number]

export type AuthProvider = Schemas['AuthProvider']
export type AuthProviderList = Schemas['AuthProviderList']
export type Me = Schemas['Me']
export type TokenResponse = Schemas['TokenResponse']
export type DevTokenRequest = Schemas['DevTokenRequest']

export type ErrorBody = Schemas['Error']
/**
 * 서버가 돌려주는 오류 코드. 계약(openapi.yaml)의 코드에 BE가 이미 쓰는 코드를 더했다.
 * - FORBIDDEN: /auth/refresh·/auth/logout의 Origin이 앱 주소가 아님, CORS 거부
 * - NOTE_DELETE_BLOCKED: AI 근거가 연결된 노트 삭제
 */
export type ServerErrorCode = ErrorBody['error']['code'] | 'FORBIDDEN' | 'NOTE_DELETE_BLOCKED'

// 연결한 노트 (docs #63, 팀 확인 전 제안). 계약은 docs `api/openapi.yaml`, 동작은 `api/rules.md`의 "연결한 노트"를 따른다.
/** 분석 진행 현황 (GET /analysis/progress). 모두 노트 수다. 화면의 "N개 중 M개"는 analyzedCount / (noteCount - excludedCount) */
export type AnalysisProgress = Schemas['AnalysisProgress']
export type AnalysisBatchRequest = Schemas['AnalysisBatchRequest']
/** 일괄 분석 접수 결과. accepted는 일괄 작업이 새로 생긴 노트 수이고 0이어도 202다 */
export type AnalysisBatch = Schemas['AnalysisBatch']
/** 예시 노트 묶음을 넣은 결과. noteCount는 계정에 지금 있는 예시 노트 수 */
export type ExampleNotes = Schemas['ExampleNotes']
export type NoteLink = Schemas['NoteLink']
export type NoteLinkCreate = Schemas['NoteLinkCreate']
export type NoteLinkList = Schemas['NoteLinkList']
/** 연결을 끊을 때 그 연결에서 온 노트를 어떻게 할지. keep은 읽기 전용으로 남기고 delete는 모두 지운다 */
export type NoteLinkNotes = 'keep' | 'delete'
/** 시작한 동기화. id가 이어지는 요청의 syncId이고 limits는 그 동기화에서 따를 한도다 */
export type NoteLinkSync = Schemas['NoteLinkSync']
export type NoteLinkSyncLimits = Schemas['NoteLinkSyncLimits']
export type NoteLinkSyncFile = Schemas['NoteLinkSyncFile']
export type NoteLinkSyncFiles = Schemas['NoteLinkSyncFiles']
export type NoteLinkSyncFileResult = Schemas['NoteLinkSyncFileResult']
export type NoteLinkSyncFileResults = Schemas['NoteLinkSyncFileResults']
export type NoteLinkSyncFileStatus = NoteLinkSyncFileResult['status']
export type NoteLinkSyncSkipReason = NonNullable<NoteLinkSyncFileResult['reason']>
export type AccountDeletion = Schemas['AccountDeletion']

// 가져오기 (업로드 → 변환 → 결과 확인 → 확정). PDF 텍스트 변환은 이 계약을 그대로 쓴다
export type UploadReceipt = Schemas['DraftUploadReceipt']
export type ConversionJob = Schemas['DraftConversionJob']
export type ConversionStatus = ConversionJob['status']
export type ConversionStart = Schemas['DraftConversionStart']
/** 오류 409 CONVERSION_PAGE_LIMIT_EXCEEDED의 details (docs #73): 뜻은 ConversionUsage와 같고 requestedPages가 이 파일의 쪽 수다 */
export interface ConversionPageLimitDetails {
  usedPages: number
  pendingPages: number
  limitPages: number
  requestedPages: number
  resetAt: string
}
export type ConversionResult = Schemas['ConversionResult']
export type ConversionPage = Schemas['DraftConversionPage']
/** 필기 변환 (docs #73, 팀 확인 전 제안). 쪽을 옮긴 길: handwriting은 외부 멀티모달 모델이 옮긴 쪽이고, 필드가 없으면 text_layer로 본다 */
export type ConversionPageRoute = NonNullable<ConversionPage['route']>
/** 필기 변환 작업의 진행 (작업에 progress가 있을 때만). 끝난 쪽에는 성공과 실패가 모두 들어간다 */
export type ConversionProgress = NonNullable<ConversionJob['progress']>
/** 필기 변환에서 읽지 못한 곳 하나 (결과의 unknownRegions). 자리는 markdown 안의 [읽지 못함] 표시가 알려 준다 */
export type ConversionUnknownRegion = Schemas['ConversionUnknownRegion']
/** 이번 달 필기 변환 쪽 수와 한도 (GET /conversion-usage). limitPages가 0이면 한도가 없다 */
export type ConversionUsage = Schemas['ConversionUsage']
export type ConversionConfirmation = Schemas['DraftConversionConfirmation']
export type ConversionConfirmed = Schemas['DraftConversionConfirmed']
