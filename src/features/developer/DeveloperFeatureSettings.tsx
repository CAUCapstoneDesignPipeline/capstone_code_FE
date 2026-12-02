import { useReducer } from 'react'
import { isApiError } from '../../api'
import type { DeveloperFeature, FeatureKey } from '../../api/features'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { useDeveloperFeatures, useSetDeveloperFeature } from '../../data/queries'
import {
  DEVELOPER_FEATURE_KEYS,
  DEVELOPER_FEATURE_LABELS,
  featureConfirmText,
  featureSwitchesReducer,
  initialFeatureSwitches,
  objectParticle,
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

  return (
    <DeveloperFeaturesView
      features={list.data?.features}
      loading={list.isPending}
      loadError={list.error}
      states={states}
      onRequest={(key, enabled) => dispatch({ key, action: { type: 'request', enabled } })}
      onConfirm={confirm}
      onCancel={(key) => dispatch({ key, action: { type: 'cancel' } })}
    />
  )
}

export function DeveloperFeaturesView({
  features,
  loading,
  loadError,
  states,
  onRequest,
  onConfirm,
  onCancel,
}: {
  features: DeveloperFeature[] | undefined
  loading: boolean
  loadError: Error | null
  states: FeatureSwitchStates
  onRequest: (key: FeatureKey, enabled: boolean) => void
  onConfirm: (key: FeatureKey) => void
  onCancel: (key: FeatureKey) => void
}) {
  const asking = DEVELOPER_FEATURE_KEYS.find((key) => states[key].confirming !== null)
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
      {asking && (
        <ConfirmDialog
          title={`${DEVELOPER_FEATURE_LABELS[asking]} ${states[asking].confirming ? '켜기' : '끄기'}`}
          description={featureConfirmText(asking, states[asking].confirming === true)}
          confirmLabel={states[asking].confirming ? '켜기' : '끄기'}
          onConfirm={() => onConfirm(asking)}
          onCancel={() => onCancel(asking)}
        />
      )}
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
            <span className={styles.caption}>
              {feature.updatedBy
                ? `마지막 변경 ${feature.updatedBy.email ?? '지워진 계정'} · ${timeText(feature.updatedAt)}`
                : `마지막 변경 없음 · ${timeText(feature.updatedAt)}`}
            </span>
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
