import { useReducer } from 'react'
import { isApiError } from '../../api'
import type { DeveloperFeature, FeatureKey } from '../../api/features'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { useDeveloperFeatures, useSetDeveloperFeature } from '../../data/queries'
import {
  DEVELOPER_FEATURE_LABELS,
  featureConfirmText,
  featureSwitchReducer,
  initialFeatureSwitch,
  type FeatureSwitchState,
} from './developerFeatures'
import { timeText } from './developerLogs'
import styles from './DeveloperDashboard.module.css'

const KEY: FeatureKey = 'graph_v2'

/** "기능 설정" 카드 (설계서 5.4). 통계 줄 위에 둔다. 대시보드의 첫 쓰기 동작이다 */
export function DeveloperFeaturesCard({ userId }: { userId: string }) {
  const list = useDeveloperFeatures(userId)
  const setFeature = useSetDeveloperFeature(userId)
  const [state, dispatch] = useReducer(featureSwitchReducer, initialFeatureSwitch)
  const feature = list.data?.features.find((f) => f.key === KEY)

  function confirm() {
    if (state.confirming === null) return
    const enabled = state.confirming
    dispatch({ type: 'confirm' })
    setFeature.mutate(
      { key: KEY, enabled },
      {
        onSuccess: () => dispatch({ type: 'saved' }),
        onError: (e) => dispatch({ type: 'failed', message: e.message }),
      },
    )
  }

  return (
    <DeveloperFeaturesView
      feature={feature}
      loading={list.isPending}
      loadError={list.error}
      state={state}
      onRequest={(enabled) => dispatch({ type: 'request', enabled })}
      onConfirm={confirm}
      onCancel={() => dispatch({ type: 'cancel' })}
    />
  )
}

export function DeveloperFeaturesView({
  feature,
  loading,
  loadError,
  state,
  onRequest,
  onConfirm,
  onCancel,
}: {
  feature: DeveloperFeature | undefined
  loading: boolean
  loadError: Error | null
  state: FeatureSwitchState
  onRequest: (enabled: boolean) => void
  onConfirm: () => void
  onCancel: () => void
}) {
  const label = DEVELOPER_FEATURE_LABELS[KEY]
  const saving = state.saving !== null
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
      ) : !feature ? (
        <p className={styles.caption}>서버에 {label} 기능 플래그가 없습니다.</p>
      ) : (
        <div className={styles.featureRow}>
          <div className={styles.featureText}>
            <span className={styles.featureName} id="developer-feature-graph-v2">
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
            aria-labelledby="developer-feature-graph-v2"
            disabled={saving}
            onClick={() => onRequest(!feature.enabled)}
          >
            <span className={styles.switchThumb} aria-hidden />
          </button>
        </div>
      )}
      {state.error && (
        <p className={styles.danger} role="alert">
          {label}를 바꾸지 못했습니다. {state.error}
        </p>
      )}
      {state.confirming !== null && (
        <ConfirmDialog
          title={state.confirming ? `${label} 켜기` : `${label} 끄기`}
          description={featureConfirmText(label, state.confirming)}
          confirmLabel={state.confirming ? '켜기' : '끄기'}
          onConfirm={onConfirm}
          onCancel={onCancel}
        />
      )}
    </section>
  )
}
