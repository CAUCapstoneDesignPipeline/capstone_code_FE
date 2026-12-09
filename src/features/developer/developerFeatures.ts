// 개발자 대시보드의 "기능 설정" (전체 그래프 v2 설계서 5.4). 스위치를 누르고 확인하고 저장하는 흐름을 순수 함수로 둔다.
import type {
  AudienceFeatureKey,
  DeveloperFeature,
  FeatureAudience,
  FeatureKey,
} from '../../api/features'

/** 스위치 흐름. 스위치 자체는 언제나 서버 값을 보인다 (낙관적 갱신을 하지 않는다) */
export interface FeatureSwitchState {
  /** 확인 창을 띄운 바꿀 값. 확인 창이 없으면 null */
  confirming: boolean | null
  /** 저장 요청 중인 값 */
  saving: boolean | null
  /** 마지막 저장 실패 문구 */
  error: string | null
}

export type FeatureSwitchAction =
  | { type: 'request'; enabled: boolean }
  | { type: 'cancel' }
  | { type: 'confirm' }
  | { type: 'saved' }
  | { type: 'failed'; message: string }

export const initialFeatureSwitch: FeatureSwitchState = {
  confirming: null,
  saving: null,
  error: null,
}

export function featureSwitchReducer(
  state: FeatureSwitchState,
  action: FeatureSwitchAction,
): FeatureSwitchState {
  switch (action.type) {
    case 'request':
      // 저장 중에는 다시 묻지 않는다
      return state.saving !== null ? state : { ...state, confirming: action.enabled }
    case 'cancel':
      return state.saving !== null ? state : { ...state, confirming: null }
    case 'confirm':
      return state.confirming === null
        ? state
        : { confirming: null, saving: state.confirming, error: null }
    case 'saved':
      return initialFeatureSwitch
    case 'failed':
      return { confirming: null, saving: null, error: action.message }
  }
}

/** 대시보드가 다루는 기능 플래그와 화면 이름. 이 순서로 보인다 */
export const DEVELOPER_FEATURE_LABELS: Record<FeatureKey, string> = {
  graph_v2: '전체 그래프 v2',
  graph_v2_sand: '전체 그래프 v2 모래알 배경',
  graph_v2_starfield: '전체 그래프 v2 별 무리 배경',
}

export const DEVELOPER_FEATURE_KEYS = Object.keys(DEVELOPER_FEATURE_LABELS) as FeatureKey[]

/** 받침이 있으면 '을', 없으면 '를'. 한글로 끝나지 않으면 읽는 소리를 알 수 없어 '를'로 둔다 */
export function objectParticle(word: string): '을' | '를' {
  const code = word.charCodeAt(word.length - 1) - 0xac00
  if (code < 0 || code > 11171) return '를'
  return code % 28 === 0 ? '를' : '을'
}

/** 켜고 끌 때의 확인 문구 */
export function featureConfirmText(key: FeatureKey, enabled: boolean): string {
  if (key === 'graph_v2_sand') {
    return enabled
      ? '모든 사용자의 라이트 모드 전체 그래프 v2 배경이 모래알로 바뀝니다. 켤까요?'
      : '모든 사용자의 라이트 모드 전체 그래프 v2 배경이 2D 배경으로 돌아갑니다. 끌까요?'
  }
  if (key === 'graph_v2_starfield') {
    return enabled
      ? '모든 사용자의 다크 모드 전체 그래프 v2 배경이 3D 별 무리로 바뀝니다. 켤까요?'
      : '모든 사용자의 전체 그래프 v2 배경이 2D 배경으로 돌아갑니다. 끌까요?'
  }
  const label = DEVELOPER_FEATURE_LABELS[key]
  return enabled
    ? `모든 사용자에게 ${label}가 보입니다. 켤까요?`
    : `모든 사용자에게서 ${label}가 사라집니다. 보고 있던 사용자는 이전 전체 그래프로 돌아갑니다. 끌까요?`
}

/** 플래그마다 따로 도는 스위치 흐름 */
export type FeatureSwitchStates = Record<FeatureKey, FeatureSwitchState>

export const initialFeatureSwitches = Object.fromEntries(
  DEVELOPER_FEATURE_KEYS.map((key) => [key, initialFeatureSwitch]),
) as FeatureSwitchStates

export function featureSwitchesReducer(
  states: FeatureSwitchStates,
  { key, action }: { key: FeatureKey; action: FeatureSwitchAction },
): FeatureSwitchStates {
  const next = featureSwitchReducer(states[key], action)
  return next === states[key] ? states : { ...states, [key]: next }
}

// 비슷한 개념 추천(analogy, docs #55 제안)·전에 배운 내용 알림(reminder, docs #59 제안) 같은 플래그는 켜고 끄는 스위치가 아니라
// 꺼짐 · 개발자 계정만 · 전체의 세 단계다. 단계를 고르면 스위치처럼 확인 창을 거쳐 저장하고,
// 화면은 서버 값을 그대로 보인다 (낙관적 갱신 없음). 이 플래그들은 같은 흐름을 쓰고 따로 켜고 끈다.

/** 꺼짐 · 개발자 계정만 · 전체. 서버는 enabled와 audience 둘로 저장한다 */
export type AudienceLevel = 'off' | 'developers' | 'all'
export type AnalogyLevel = AudienceLevel

/** 세 단계를 가진 플래그의 화면 이름 (기존 "전체 그래프 v2"처럼 기능 이름 하나) */
export const ANALOGY_FEATURE_LABEL = '비슷한 개념 추천'
export const REMINDER_FEATURE_LABEL = '전에 배운 내용 알림'
/** 찾은 연결 첫 화면과 폴더 연결 (docs #63, 팀 확인 전 제안). 같은 세 단계를 따로 켜고 끈다 */
export const CONNECTIONS_HOME_FEATURE_LABEL = '찾은 연결 첫 화면'
export const FOLDER_LINK_FEATURE_LABEL = '폴더 연결'
/** 로그인 직후 예시 작업 공간 (FE #168, 팀 확인 전 제안). 같은 세 단계다 */
export const LOGIN_TUTORIAL_FEATURE_LABEL = '로그인 튜토리얼'
/** 노트 안에서 찾기(in_note_find)와 필기 PDF 변환(convert_handwriting) (docs #73, 팀 확인 전 제안). 같은 세 단계를 따로 켜고 끈다 */
export const IN_NOTE_FIND_FEATURE_LABEL = '노트 안에서 찾기'
export const CONVERT_HANDWRITING_FEATURE_LABEL = '필기 PDF 변환'
/** 웹 출처와 함께 만드는 연결형 카드 (docs #92, 팀 확인 전 제안). 같은 세 단계다 */
export const LINK_CARDS_FEATURE_LABEL = '연결형 카드'

/** 단계를 고르는 버튼의 글. 이 순서로 보인다 */
export const AUDIENCE_LEVELS: readonly { level: AudienceLevel; label: string }[] = [
  { level: 'off', label: '꺼짐' },
  { level: 'developers', label: '개발자 계정만' },
  { level: 'all', label: '전체' },
]

/** 전체로 켜면 남는 것 (제안서 5.6). 전체 단계 곁에 늘 보이고 확인 창에도 같은 뜻을 쓴다 */
export const ANALOGY_ALL_WARNING =
  '전체로 켜면 다른 사용자의 노트에 되돌릴 수 없는 인용 블록이 남을 수 있습니다.'

/** 필기 PDF 변환을 전체로 켜면 남는 것 (docs #73 "외부 전송 안내"·"비용"). 전체 단계 곁에 늘 보이고 확인 창에도 같은 뜻을 쓴다 */
export const CONVERT_HANDWRITING_ALL_WARNING =
  '전체로 켜면 사용자가 올린 쪽 이미지가 외부 모델 회사로 전송되고 비용이 듭니다.'

/** 연결형 카드를 전체로 켜면 남는 것 (docs api/rules.md "밖으로 나가는 것"). 전체 단계 곁에 늘 보이고 확인 창에도 같은 뜻을 쓴다 */
export const LINK_CARDS_ALL_WARNING =
  '전체로 켜면 사용자의 노트 문장이 모델 회사로 전송되고 웹 검색어에 섞일 수 있습니다.'

/** 서버가 준 행의 단계. 켜져 있는데 audience가 없으면 가장 좁은 개발자 계정만으로 본다 */
export function audienceLevelOf(
  feature: Pick<DeveloperFeature, 'enabled' | 'audience'>,
): AudienceLevel {
  if (!feature.enabled) return 'off'
  return feature.audience === 'all' ? 'all' : 'developers'
}
export const analogyLevelOf = audienceLevelOf

/**
 * 단계를 PUT /developer/features/{analogy|reminder}에 보낼 본문으로 바꾼다.
 * 끄면 audience를 보내지 않는다(서버가 developers로 되돌린다). 켜는 쪽은 audience를 늘 함께 보낸다:
 * 보내지 않으면 서버가 저장된 값을 두므로, 전체에서 개발자 계정만으로 좁힐 때 값이 남아 있으면 안 된다
 */
export function audienceLevelRequest(level: AudienceLevel): {
  enabled: boolean
  audience?: FeatureAudience
} {
  return level === 'off' ? { enabled: false } : { enabled: true, audience: level }
}
export const analogyLevelRequest = audienceLevelRequest

/** 세 단계 컨트롤의 흐름. FeatureSwitchState와 같지만 값이 켜짐 여부가 아니라 단계다 */
export interface AudienceLevelState {
  /** 확인 창을 띄운 바꿀 단계. 확인 창이 없으면 null */
  confirming: AudienceLevel | null
  /** 저장 요청 중인 단계 */
  saving: AudienceLevel | null
  /** 마지막 저장 실패 문구 */
  error: string | null
}
export type AnalogyLevelState = AudienceLevelState

export type AudienceLevelAction =
  | { type: 'request'; level: AudienceLevel }
  | { type: 'cancel' }
  | { type: 'confirm' }
  | { type: 'saved' }
  | { type: 'failed'; message: string }

export const initialAudienceLevelState: AudienceLevelState = {
  confirming: null,
  saving: null,
  error: null,
}
export const initialAnalogyLevelState = initialAudienceLevelState

export function audienceLevelReducer(
  state: AudienceLevelState,
  action: AudienceLevelAction,
): AudienceLevelState {
  switch (action.type) {
    case 'request':
      // 저장 중에는 다시 묻지 않는다
      return state.saving !== null ? state : { ...state, confirming: action.level }
    case 'cancel':
      return state.saving !== null ? state : { ...state, confirming: null }
    case 'confirm':
      return state.confirming === null
        ? state
        : { confirming: null, saving: state.confirming, error: null }
    case 'saved':
      return initialAudienceLevelState
    case 'failed':
      return { confirming: null, saving: null, error: action.message }
  }
}
export const analogyLevelReducer = audienceLevelReducer

/** 확인 창의 제목과 실행 버튼 글 (제목은 "비슷한 개념 추천 끄기"처럼 기능 이름 뒤에 붙인다) */
export const AUDIENCE_CONFIRM_LABELS: Record<AudienceLevel, string> = {
  off: '끄기',
  developers: '개발자 계정만 켜기',
  all: '전체로 켜기',
}

/** 세 단계 줄이 다루는 플래그 key마다 다른 것: 화면 이름, 전체 단계 곁의 경고 */
export const AUDIENCE_FEATURES: Record<AudienceFeatureKey, { label: string; allWarning?: string }> =
  {
    analogy: { label: ANALOGY_FEATURE_LABEL, allWarning: ANALOGY_ALL_WARNING },
    reminder: { label: REMINDER_FEATURE_LABEL },
    connections_home: { label: CONNECTIONS_HOME_FEATURE_LABEL },
    folder_link: { label: FOLDER_LINK_FEATURE_LABEL },
    login_tutorial: { label: LOGIN_TUTORIAL_FEATURE_LABEL },
    in_note_find: { label: IN_NOTE_FIND_FEATURE_LABEL },
    convert_handwriting: {
      label: CONVERT_HANDWRITING_FEATURE_LABEL,
      allWarning: CONVERT_HANDWRITING_ALL_WARNING,
    },
    link_cards: { label: LINK_CARDS_FEATURE_LABEL, allWarning: LINK_CARDS_ALL_WARNING },
  }

/** 세 단계 줄의 순서 (서버 목록의 순서와 같다) */
export const AUDIENCE_FEATURE_KEYS = Object.keys(AUDIENCE_FEATURES) as AudienceFeatureKey[]

/** 단계를 바꿀 때의 확인 문구 */
export function analogyConfirmText(level: AudienceLevel): string {
  if (level === 'off') {
    return `모든 사용자에게서 ${ANALOGY_FEATURE_LABEL}과 그 연결이 사라집니다. 이미 노트에 넣은 인용 블록은 그대로 남습니다. 끌까요?`
  }
  if (level === 'developers') {
    return `개발자 계정에만 ${ANALOGY_FEATURE_LABEL}이 보입니다. 다른 사용자에게는 보이지 않습니다. 바꿀까요?`
  }
  return `모든 사용자에게 ${ANALOGY_FEATURE_LABEL}이 보입니다. ${ANALOGY_ALL_WARNING} 전체로 켤까요?`
}

export function reminderConfirmText(level: AudienceLevel): string {
  if (level === 'off') {
    return `모든 사용자에게서 ${REMINDER_FEATURE_LABEL}이 사라집니다. 저장된 그만 보기는 그대로 남습니다. 끌까요?`
  }
  if (level === 'developers') {
    return `개발자 계정에만 ${REMINDER_FEATURE_LABEL}이 보입니다. 다른 사용자에게는 보이지 않습니다. 바꿀까요?`
  }
  return `모든 사용자에게 ${REMINDER_FEATURE_LABEL}이 보입니다. 전체로 켤까요?`
}

/** 찾은 연결 첫 화면을 바꿀 때. 끄면 첫 화면이 편집기로 돌아가고 넣은 예시 노트는 남는다 */
export function connectionsHomeConfirmText(level: AudienceLevel): string {
  const label = CONNECTIONS_HOME_FEATURE_LABEL
  if (level === 'off') {
    return `모든 사용자에게서 ${label}이 사라지고 첫 화면이 편집기로 돌아갑니다. 이미 넣은 예시 노트는 그대로 남습니다. 끌까요?`
  }
  if (level === 'developers') {
    return `개발자 계정에만 ${label}이 보입니다. 다른 사용자에게는 보이지 않습니다. 바꿀까요?`
  }
  return `모든 사용자에게 ${label}이 보입니다. 전체로 켤까요?`
}

/** 폴더 연결을 바꿀 때. 끄면 새로 연결하거나 동기화할 수 없지만 이미 들어온 노트는 읽기 전용으로 남는다 */
export function folderLinkConfirmText(level: AudienceLevel): string {
  const label = FOLDER_LINK_FEATURE_LABEL
  if (level === 'off') {
    return `모든 사용자가 ${label}을 새로 만들거나 다시 읽을 수 없습니다. 이미 들어온 노트는 읽기 전용으로 남습니다. 끌까요?`
  }
  if (level === 'developers') {
    return `개발자 계정에만 ${label}이 보입니다. 다른 사용자에게는 보이지 않습니다. 바꿀까요?`
  }
  return `모든 사용자에게 ${label}이 보입니다. 전체로 켤까요?`
}

/** 로그인 튜토리얼을 바꿀 때. 끄면 로그인 직후 예시 작업 공간이 열리지 않고 계정 메뉴의 다시 보기도 사라진다 */
export function loginTutorialConfirmText(level: AudienceLevel): string {
  const label = LOGIN_TUTORIAL_FEATURE_LABEL
  if (level === 'off') {
    return `모든 사용자에게서 ${label}이 사라지고 계정 메뉴의 다시 보기도 없어집니다. 끌까요?`
  }
  if (level === 'developers') {
    return `개발자 계정에만 ${label}이 보입니다. 다른 사용자에게는 보이지 않습니다. 바꿀까요?`
  }
  return `모든 사용자에게 ${label}이 보입니다. 전체로 켤까요?`
}

/** 노트 안에서 찾기를 바꿀 때. 끄면 Ctrl+F(⌘F)가 브라우저의 찾기를 연다 */
export function inNoteFindConfirmText(level: AudienceLevel): string {
  const label = IN_NOTE_FIND_FEATURE_LABEL
  if (level === 'off') {
    return `모든 사용자에게서 편집기의 ${label}가 사라지고 Ctrl+F는 브라우저의 찾기를 엽니다. 끌까요?`
  }
  if (level === 'developers') {
    return `개발자 계정에만 ${label}가 보입니다. 다른 사용자에게는 보이지 않습니다. 바꿀까요?`
  }
  return `모든 사용자에게 ${label}가 보입니다. 전체로 켤까요?`
}

/** 필기 PDF 변환을 바꿀 때. 끄면 올리기 전 질문이 사라지지만 이미 시작한 변환은 끝까지 돌고 센 쪽 수는 그대로다 */
export function convertHandwritingConfirmText(level: AudienceLevel): string {
  const label = CONVERT_HANDWRITING_FEATURE_LABEL
  if (level === 'off') {
    return `모든 사용자에게서 ${label}이 사라집니다. 이미 시작한 변환은 끝까지 돌고, 센 쪽 수는 그대로 남습니다. 끌까요?`
  }
  if (level === 'developers') {
    return `개발자 계정에만 ${label}이 보입니다. 다른 사용자에게는 보이지 않습니다. 바꿀까요?`
  }
  return `모든 사용자에게 ${label}이 보입니다. ${CONVERT_HANDWRITING_ALL_WARNING} 전체로 켤까요?`
}

/** 연결형 카드를 바꿀 때. 끄면 답 대기 카드가 목록에서 빠지지만 이미 노트에 넣은 블록은 남는다 */
export function linkCardsConfirmText(level: AudienceLevel): string {
  const label = LINK_CARDS_FEATURE_LABEL
  if (level === 'off') {
    return `모든 사용자에게서 ${label}와 그 연결이 사라집니다. 이미 노트에 넣은 인용 블록은 그대로 남습니다. 끌까요?`
  }
  if (level === 'developers') {
    return `개발자 계정에만 ${label}가 보입니다. 다른 사용자에게는 보이지 않습니다. 바꿀까요?`
  }
  return `모든 사용자에게 ${label}가 보입니다. ${LINK_CARDS_ALL_WARNING} 전체로 켤까요?`
}

export function audienceConfirmText(key: AudienceFeatureKey, level: AudienceLevel): string {
  switch (key) {
    case 'analogy':
      return analogyConfirmText(level)
    case 'reminder':
      return reminderConfirmText(level)
    case 'connections_home':
      return connectionsHomeConfirmText(level)
    case 'folder_link':
      return folderLinkConfirmText(level)
    case 'login_tutorial':
      return loginTutorialConfirmText(level)
    case 'in_note_find':
      return inNoteFindConfirmText(level)
    case 'convert_handwriting':
      return convertHandwritingConfirmText(level)
    case 'link_cards':
      return linkCardsConfirmText(level)
  }
}

/** 세 단계 줄마다 따로 도는 흐름 */
export type AudienceLevelStates = Record<AudienceFeatureKey, AudienceLevelState>

export const initialAudienceLevelStates = Object.fromEntries(
  AUDIENCE_FEATURE_KEYS.map((key) => [key, initialAudienceLevelState]),
) as AudienceLevelStates

export function audienceLevelsReducer(
  states: AudienceLevelStates,
  { key, action }: { key: AudienceFeatureKey; action: AudienceLevelAction },
): AudienceLevelStates {
  const next = audienceLevelReducer(states[key], action)
  return next === states[key] ? states : { ...states, [key]: next }
}
