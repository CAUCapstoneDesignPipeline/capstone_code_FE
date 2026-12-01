import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Button } from '../../components/Button'
import { Icon } from '../../components/Icon'
import { decideConsent, getConsentRequest, isApiError, MCP_SCOPE_WRITE } from '../../api'
import { useAuth } from '../auth/authContext'
import loginStyles from '../auth/Login.module.css'
import styles from './Consent.module.css'

interface Props {
  /** 주소의 request 값 (없으면 null) */
  requestId: string | null
}

/**
 * 원격 MCP 연결 동의 (FE #54, BE #163). Figma에 없는 화면이라 로그인 카드의 틀과 말투를 따른다.
 * Claude 같은 MCP 클라이언트가 연결을 시작하면 BE가 이 화면으로 보낸다.
 * 로그인은 AuthGate가 기존 흐름으로 처리하고, 이 화면은 요청을 보여 주고 허용·거부만 보낸다.
 */
export function ConsentScreen({ requestId }: Props) {
  const { user } = useAuth()
  const consent = useQuery({
    queryKey: ['oauth-consent', requestId],
    queryFn: ({ signal }) => getConsentRequest(requestId!, signal),
    enabled: requestId !== null,
    retry: false,
    staleTime: Infinity,
  })
  const [allowWrite, setAllowWrite] = useState(true)
  const decide = useMutation({
    mutationFn: (approve: boolean) => decideConsent(requestId!, { approve, allowWrite }),
    // 허용이든 거부든 BE가 준 주소(Claude)로 돌아간다
    onSuccess: ({ redirectUrl }) => window.location.assign(redirectUrl),
  })

  const closed = isApiError(consent.error, 'NOT_FOUND') || isApiError(decide.error, 'NOT_FOUND')
  const failure =
    requestId === null
      ? '연결 요청 주소가 올바르지 않습니다. Claude에서 다시 연결하세요.'
      : closed
        ? '연결 요청이 만료되었거나 이미 처리되었습니다. Claude에서 다시 연결하세요.'
        : (consent.error?.message ?? decide.error?.message ?? null)
  const data = closed ? undefined : consent.data
  const writeRequested = data?.scopes.includes(MCP_SCOPE_WRITE) ?? false
  const busy = decide.isPending || decide.isSuccess

  return (
    <main className={loginStyles.screen}>
      <section className={loginStyles.card} aria-labelledby="consent-title">
        <header className={loginStyles.header}>
          <p className={loginStyles.eyebrow}>CAPSTONE</p>
          <h1 id="consent-title" className={loginStyles.title}>
            노트 연결 요청
          </h1>
          {data && (
            <p className={loginStyles.description}>
              {data.clientName}에서 내 CAPSTONE 노트에 연결하려고 합니다.
            </p>
          )}
        </header>

        {failure && (
          <div className={loginStyles.error} role="alert">
            <Icon name="alert" className={loginStyles.errorIcon} />
            <p className={loginStyles.errorText}>{failure}</p>
          </div>
        )}

        {consent.isPending && requestId !== null && (
          <p className={loginStyles.caption}>불러오는 중…</p>
        )}

        {data && (
          <>
            <ul className={styles.facts}>
              <li>
                <span className={styles.factLabel}>로그인 계정 </span>
                {user.email}
              </li>
              <li>
                <span className={styles.factLabel}>돌아갈 곳 </span>
                {data.localClient
                  ? `이 컴퓨터에서 실행 중인 프로그램 (${data.redirectHost})`
                  : data.redirectHost}
              </li>
            </ul>

            <div className={styles.permissions}>
              <p className={styles.permissionTitle}>허용할 권한</p>
              <p className={styles.permission}>
                <Icon name="check" />
                주제와 노트를 찾고 읽기, 추천 결과 보기
              </p>
              {writeRequested && (
                <label className={styles.permission}>
                  <input
                    type="checkbox"
                    checked={allowWrite}
                    disabled={busy}
                    onChange={(e) => setAllowWrite(e.target.checked)}
                  />
                  노트 만들기·고치기·제목 바꾸기·옮기기, 주제 만들기, 추천 요청
                </label>
              )}
              <p className={loginStyles.caption}>
                노트·주제 삭제와 추천 응답은 연결에서 할 수 없습니다.
              </p>
            </div>

            <p className={loginStyles.caption}>
              Claude에서 직접 연결을 시작한 경우에만 허용하세요. 노트 내용이 Claude 대화에
              전달됩니다.
            </p>

            <div className={styles.actions}>
              <Button variant="ghost" disabled={busy} onClick={() => decide.mutate(false)}>
                거부
              </Button>
              <Button disabled={busy} onClick={() => decide.mutate(true)}>
                허용
              </Button>
            </div>
            {decide.isSuccess && <p className={loginStyles.caption}>Claude로 돌아가는 중…</p>}
          </>
        )}
      </section>
    </main>
  )
}
