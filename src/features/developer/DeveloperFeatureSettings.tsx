import { useReducer } from 'react'
import { isApiError } from '../../api'
import type { AudienceFeatureKey, DeveloperFeature, FeatureKey } from '../../api/features'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { useDeveloperFeatures, useSetDeveloperFeature } from '../../data/queries'
import {
  AUDIENCE_CONFIRM_LABELS,
  AUDIENCE_FEATURE_KEYS,
  AUDIENCE_FEATURES,
  AUDIENCE_LEVELS,
  DEVELOPER_FEATURE_KEYS,
  DEVELOPER_FEATURE_LABELS,
  audienceConfirmText,
  audienceLevelOf,
  audienceLevelRequest,
  audienceLevelsReducer,
  featureConfirmText,
  featureSwitchesReducer,
  initialAudienceLevelStates,
  initialFeatureSwitches,
  objectParticle,
  type AudienceLevel,
  type AudienceLevelState,
  type FeatureSwitchState,
  type FeatureSwitchStates,
} from './developerFeatures'
import { timeText } from './developerLogs'
import styles from './DeveloperDashboard.module.css'

/** "기능 설정" 카드 (설계서 5.4). 통계 줄 위에 둔다. 플래그마다 스위치가 하나씩 있다 */
export function DeveloperFeaturesCard({ userId }: { userId: string }) {
  const list = useDeveloperFeatures(userId)
  const setFeature = useSetDeveloperFeature(userId)
  const [states, dispatch] = useReducer(featureSwitchesReducer, initialFeatureSwitches)
  const [audienceStates, audienceDispatch] = useReducer(
    audienceLevelsReducer,
    initialAudienceLevelStates,
  )

  function confirm(key: FeatureKey) {
    const enabled = states[key].confirming
    if (enabled === null) return
    dispatch({ key, action: { type: 'confirm' } })
    setFeature.mutate(
      { key, enabled },
      {
        onSuccess: () => dispatch({ key, action: { type: 'saved' } }),
        onError: (e) => dispatch({ key, action: { type: 'failed', message: e.message } }),
      },
    )
  }

  function confirmAudience(key: AudienceFeatureKey) {
    const level = audienceStates[key].confirming
    if (level === null) return
    audienceDispatch({ key, action: { type: 'confirm' } })
    setFeature.mutate(
      { key, ...audienceLevelRequest(level) },
      {
        onSuccess: () => audienceDispatch({ key, action: { type: 'saved' } }),
        onError: (e) => audienceDispatch({ key, action: { type: 'failed', message: e.message } }),
      },
    )
  }

  /** 세 단계 줄 하나의 흐름 */
  const controlsFor = (key: AudienceFeatureKey): AudienceControls => ({
    state: audienceStates[key],
    onRequest: (level) => audienceDispatch({ key, action: { type: 'request', level } }),
    onConfirm: () => confirmAudience(key),
    onCancel: () => audienceDispatch({ key, action: { type: 'cancel' } }),
  })

  return (
    <DeveloperFeaturesView
      features={list.data?.features}
      loading={list.isPending}
      loadError={list.error}
      states={states}
      onRequest={(key, enabled) => dispatch({ key, action: { type: 'request', enabled } })}
      onConfirm={confirm}
      onCancel={(key) => dispatch({ key, action: { type: 'cancel' } })}
      analogy={controlsFor('analogy')}
      reminder={controlsFor('reminder')}
      connectionsHome={controlsFor('connections_home')}
      folderLink={controlsFor('folder_link')}
      loginTutorial={controlsFor('login_tutorial')}
      inNoteFind={controlsFor('in_note_find')}
      convertHandwriting={controlsFor('convert_handwriting')}
      linkCards={controlsFor('link_cards')}
    />
  )
}

/** 세 단계 줄(비슷한 개념 추천·전에 배운 내용 알림·찾은 연결 첫 화면·폴더 연결·로그인 튜토리얼·노트 안에서 찾기·필기 PDF 변환·연결형 카드)의 흐름. 서버 목록에 그 행이 없으면(옛 서버) 줄을 그리지 않는다 */
export interface AudienceControls {
  state: AudienceLevelState
  onRequest: (level: AudienceLevel) => void
  onConfirm: () => void
  onCancel: () => void
}
export type AnalogyControls = AudienceControls

/** 마지막으로 바꾼 계정과 시각. 모든 줄이 같은 문구를 쓴다 */
function changedText(feature: DeveloperFeature) {
  return feature.updatedBy
    ? `마지막 변경 ${feature.updatedBy.email ?? '지워진 계정'} · ${timeText(feature.updatedAt)}`
    : `마지막 변경 없음 · ${timeText(feature.updatedAt)}`
}

export function DeveloperFeaturesView({
  features,
  loading,
  loadError,
  states,
  onRequest,
  onConfirm,
  onCancel,
  analogy,
  reminder,
  connectionsHome,
  folderLink,
  loginTutorial,
  inNoteFind,
  convertHandwriting,
  linkCards,
}: {
  features: DeveloperFeature[] | undefined
  loading: boolean
  loadError: Error | null
  states: FeatureSwitchStates
  onRequest: (key: FeatureKey, enabled: boolean) => void
  onConfirm: (key: FeatureKey) => void
  onCancel: (key: FeatureKey) => void
  /** 없으면 비슷한 개념 추천 줄을 그리지 않는다 */
  analogy?: AudienceControls
  /** 없으면 전에 배운 내용 알림 줄을 그리지 않는다 */
  reminder?: AudienceControls
  /** 없으면 찾은 연결 첫 화면 줄을 그리지 않는다 */
  connectionsHome?: AudienceControls
  /** 없으면 폴더 연결 줄을 그리지 않는다 */
  folderLink?: AudienceControls
  /** 없으면 로그인 튜토리얼 줄을 그리지 않는다 */
  loginTutorial?: AudienceControls
  /** 없으면 노트 안에서 찾기 줄을 그리지 않는다 */
  inNoteFind?: AudienceControls
  /** 없으면 필기 PDF 변환 줄을 그리지 않는다 */
  convertHandwriting?: AudienceControls
  /** 없으면 연결형 카드 줄을 그리지 않는다 */
  linkCards?: AudienceControls
}) {
  const asking = DEVELOPER_FEATURE_KEYS.find((key) => states[key].confirming !== null)
  const audienceControls: Record<AudienceFeatureKey, AudienceControls | undefined> = {
    analogy,
    reminder,
    connections_home: connectionsHome,
    folder_link: folderLink,
    login_tutorial: loginTutorial,
    in_note_find: inNoteFind,
    convert_handwriting: convertHandwriting,
    link_cards: linkCards,
  }
  return (
    <section className={`${styles.card} ${styles.features}`} aria-labelledby="developer-features">
      <h2 id="developer-features" className={styles.featuresTitle}>
        기능 설정
      </h2>
      {loading ? (
        <p className={styles.caption} role="status">
          불러오는 중…
        </p>
      ) : loadError ? (
        <p className={styles.danger} role="alert">
          {isApiError(loadError, 'FORBIDDEN')
            ? '개발자 계정만 기능 설정을 볼 수 있습니다.'
            : `기능 설정을 불러오지 못했습니다. ${loadError.message}`}
        </p>
      ) : (
        DEVELOPER_FEATURE_KEYS.map((key) => (
          <FeatureRow
            key={key}
            featureKey={key}
            feature={features?.find((f) => f.key === key)}
            state={states[key]}
            onRequest={(enabled) => onRequest(key, enabled)}
          />
        ))
      )}
      {!loading &&
        !loadError &&
        AUDIENCE_FEATURE_KEYS.map((key) => {
          const controls = audienceControls[key]
          const feature = features?.find((f) => f.key === key)
          return controls && feature ? (
            <AudienceRow key={key} featureKey={key} feature={feature} controls={controls} />
          ) : null
        })}
      {asking && (
        <ConfirmDialog
          title={`${DEVELOPER_FEATURE_LABELS[asking]} ${states[asking].confirming ? '켜기' : '끄기'}`}
          description={featureConfirmText(asking, states[asking].confirming === true)}
          confirmLabel={states[asking].confirming ? '켜기' : '끄기'}
          onConfirm={() => onConfirm(asking)}
          onCancel={() => onCancel(asking)}
        />
      )}
      {AUDIENCE_FEATURE_KEYS.map((key) => (
        <AudienceDialog key={key} featureKey={key} controls={audienceControls[key]} />
      ))}
    </section>
  )
}

function FeatureRow({
  featureKey,
  feature,
  state,
  onRequest,
}: {
  featureKey: FeatureKey
  feature: DeveloperFeature | undefined
  state: FeatureSwitchState
  onRequest: (enabled: boolean) => void
}) {
  const label = DEVELOPER_FEATURE_LABELS[featureKey]
  const saving = state.saving !== null
  const nameId = `developer-feature-${featureKey.replaceAll('_', '-')}`
  return (
    <>
      {!feature ? (
        <p className={styles.caption}>서버에 {label} 기능 플래그가 없습니다.</p>
      ) : (
        <div className={styles.featureRow}>
          <div className={styles.featureText}>
            <span className={styles.featureName} id={nameId}>
              {label}
            </span>
            <span className={styles.caption}>
              {saving
                ? state.saving
                  ? '켜는 중…'
                  : '끄는 중…'
                : feature.enabled
                  ? '켜짐 · 모든 사용자에게 보입니다'
                  : '꺼짐 · 사용자에게 보이지 않습니다'}
            </span>
            <span className={styles.caption}>{changedText(feature)}</span>
          </div>
          <button
            type="button"
            role="switch"
            className={styles.switch}
            aria-checked={feature.enabled}
            aria-labelledby={nameId}
            disabled={saving}
            onClick={() => onRequest(!feature.enabled)}
          >
            <span className={styles.switchThumb} aria-hidden />
          </button>
        </div>
      )}
      {state.error && (
        <p className={styles.danger} role="alert">
          {`${label}${objectParticle(label)} 바꾸지 못했습니다. ${state.error}`}
        </p>
      )}
    </>
  )
}

/** 세 단계 줄의 확인 창. 고른 단계가 있을 때만 그린다 */
function AudienceDialog({
  featureKey,
  controls,
}: {
  featureKey: AudienceFeatureKey
  controls: AudienceControls | undefined
}) {
  const asking = controls?.state.confirming ?? null
  if (!controls || asking === null) return null
  return (
    <ConfirmDialog
      title={`${AUDIENCE_FEATURES[featureKey].label} ${AUDIENCE_CONFIRM_LABELS[asking]}`}
      description={audienceConfirmText(featureKey, asking)}
      confirmLabel={AUDIENCE_CONFIRM_LABELS[asking]}
      onConfirm={controls.onConfirm}
      onCancel={controls.onCancel}
    />
  )
}

/**
 * 비슷한 개념 추천(analogy)과 전에 배운 내용 알림(reminder): 꺼짐 · 개발자 계정만 · 전체 가운데 하나를 고른다.
 * 고르면 확인 창을 거쳐 저장하고, 서버가 준 단계가 늘 눌린 채로 보인다.
 * 비슷한 개념 추천은 전체로 켜면 다른 사용자의 노트에 되돌릴 수 없는 블록이 남을 수 있어 그 설명을 늘 보인다.
 */
function AudienceRow({
  featureKey,
  feature,
  controls: { state, onRequest },
}: {
  featureKey: AudienceFeatureKey
  feature: DeveloperFeature
  controls: AudienceControls
}) {
  const { label: featureLabel, allWarning } = AUDIENCE_FEATURES[featureKey]
  const current = audienceLevelOf(feature)
  const saving = state.saving !== null
  const nameId = `developer-feature-${featureKey.replaceAll('_', '-')}`
  const warningId = `${nameId}-warning`
  return (
    <>
      <div className={styles.featureRow}>
        <div className={styles.featureText}>
          <span className={styles.featureName} id={nameId}>
            {featureLabel}
          </span>
          <span className={styles.caption}>
            {saving
              ? state.saving === 'off'
                ? '끄는 중…'
                : '켜는 중…'
              : current === 'all'
                ? '켜짐 · 모든 사용자에게 보입니다'
                : current === 'developers'
                  ? '켜짐 · 개발자 계정에만 보입니다'
                  : '꺼짐 · 사용자에게 보이지 않습니다'}
          </span>
          <span className={styles.caption}>{changedText(feature)}</span>
        </div>
        {/* 고르면 확인 창을 거치므로 화살표로 옮겨 다니는 radio가 아니라 눌림 상태를 가진 버튼 묶음이다 */}
        <div className={styles.levels} role="group" aria-labelledby={nameId}>
          {AUDIENCE_LEVELS.map(({ level, label }) => (
            <button
              key={level}
              type="button"
              className={styles.level}
              aria-pressed={current === level}
              aria-describedby={level === 'all' && allWarning ? warningId : undefined}
              disabled={saving}
              onClick={() => {
                if (current !== level) onRequest(level)
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {allWarning && (
        <span className={styles.caption} id={warningId}>
          {allWarning}
        </span>
      )}
      {state.error && (
        <p className={styles.danger} role="alert">
          {`${featureLabel}${objectParticle(featureLabel)} 바꾸지 못했습니다. ${state.error}`}
        </p>
      )}
    </>
  )
}
