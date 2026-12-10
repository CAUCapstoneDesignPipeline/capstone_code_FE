import { useContext, useState } from 'react'
import { IconButton } from '../../components/Button'
import menuStyles from '../../components/ContextMenu.module.css'
import { Icon, type IconName } from '../../components/Icon'
import { useNoteLinks } from '../../data/queries'
import { withRo } from '../../lib/korean'
import { useAuth } from '../auth/authContext'
import { useTheme, type ThemePref } from '../../lib/theme'
import { usePopover } from '../../lib/usePopover'
import { DeleteAccountDialog } from '../account/DeleteAccountDialog'
import { ExportDialog } from '../account/ExportDialog'
import { LinkedFoldersDialog } from '../account/LinkedFoldersDialog'
import { MENU_DELETE_ACCOUNT, MENU_EXPORT, MENU_LINKS, MENU_TUTORIAL } from '../account/accountText'
import { TutorialReplayContext } from '../tutorial/tutorialGate'
import styles from './Sidebar.module.css'

const PROVIDER_NAMES: Record<string, string> = { google: 'Google', dev: '개발용 계정' }

const THEME_OPTIONS: { value: ThemePref; label: string; icon: IconName }[] = [
  { value: 'system', label: '시스템 설정 따르기', icon: 'monitor' },
  { value: 'light', label: '라이트 모드', icon: 'sun' },
  { value: 'dark', label: '다크 모드', icon: 'moon' },
]

type AccountDialog = 'export' | 'links' | 'delete'

/**
 * Figma W1-00d 계정 메뉴: 사이드바 머리의 계정 버튼 → 이메일, 연결된 로그인 제공자, "로그아웃".
 * 그 아래에서 테마(시스템·라이트·다크)를 고른다. 고른 값은 이 브라우저에만 저장한다.
 * 로그아웃은 이 기기의 refresh 토큰만 폐기한다. 다른 기기는 로그인 상태로 남는다.
 * 노트 내보내기, 연결한 폴더(연결 끊기), 탈퇴는 docs #63 제안이고 기능 플래그 없이 늘 있다.
 * 연결한 폴더는 연결이 하나라도 있을 때만 보인다. 확인 창은 메뉴를 닫은 뒤에도 남는다.
 * "튜토리얼 다시 보기"는 로그인 튜토리얼(login_tutorial, FE #168)이 켜진 계정에만 있다.
 */
export function AccountMenu() {
  const { user, logout } = useAuth()
  const { open, setOpen, rootRef, triggerRef } = usePopover<HTMLDivElement, HTMLButtonElement>()
  const [pending, setPending] = useState(false)
  const { pref, setPref } = useTheme()
  const [dialog, setDialog] = useState<AccountDialog | null>(null)
  // 메뉴를 연 동안만 연결 목록을 받는다 (연결이 없으면 항목을 내지 않는다)
  const hasLinks = (useNoteLinks(open).data?.length ?? 0) > 0
  // 플래그가 꺼진 계정은 App이 값을 주지 않는다
  const replayTutorial = useContext(TutorialReplayContext)

  function openDialog(next: AccountDialog) {
    setOpen(false)
    setDialog(next)
  }

  return (
    <div className={styles.account} ref={rootRef}>
      <IconButton
        ref={triggerRef}
        icon="user"
        label={`계정: ${user.displayName}`}
        selected={open}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      />
      {open && (
        <ul className={`${menuStyles.menu} ${styles.accountMenu}`} role="menu" aria-label="계정">
          <li className={styles.accountInfo} title={user.displayName}>
            <Icon name="user-outline" />
            <span className={styles.accountText}>{user.email ?? user.displayName}</span>
          </li>
          {user.providers.map((p) => (
            <li key={p} className={styles.accountInfo}>
              <Icon name="provider" />
              <span className={styles.accountText}>{withRo(PROVIDER_NAMES[p] ?? p)} 로그인됨</span>
            </li>
          ))}
          <li role="separator" className={menuStyles.divider} />
          <li role="none">
            <ul role="group" aria-label="테마" className={styles.themeGroup}>
              {THEME_OPTIONS.map((o) => (
                <li key={o.value} role="none">
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={pref === o.value}
                    className={menuStyles.item}
                    onClick={() => setPref(o.value)}
                  >
                    <Icon name={o.icon} />
                    <span className={menuStyles.itemLabel}>{o.label}</span>
                    {pref === o.value && <Icon name="check" />}
                  </button>
                </li>
              ))}
            </ul>
          </li>
          <li role="separator" className={menuStyles.divider} />
          <li role="none">
            <button
              type="button"
              role="menuitem"
              className={menuStyles.item}
              onClick={() => openDialog('export')}
            >
              <Icon name="arrow-down" />
              {MENU_EXPORT}
            </button>
          </li>
          {hasLinks && (
            <li role="none">
              <button
                type="button"
                role="menuitem"
                className={menuStyles.item}
                onClick={() => openDialog('links')}
              >
                <Icon name="topic" />
                {MENU_LINKS}
              </button>
            </li>
          )}
          {replayTutorial && (
            <li role="none">
              <button
                type="button"
                role="menuitem"
                className={menuStyles.item}
                onClick={() => {
                  setOpen(false)
                  replayTutorial()
                }}
              >
                <Icon name="compass" />
                {MENU_TUTORIAL}
              </button>
            </li>
          )}
          <li role="separator" className={menuStyles.divider} />
          <li role="none">
            <button
              type="button"
              role="menuitem"
              className={menuStyles.item}
              disabled={pending}
              onClick={() => {
                setPending(true)
                // 저장하지 못한 입력이 있으면 로그아웃하지 않고 확인 창을 띄운 채 끝난다 (QA Q-03)
                void logout().finally(() => setPending(false))
              }}
            >
              <Icon name="logout" />
              로그아웃
            </button>
          </li>
          <li role="none">
            <button
              type="button"
              role="menuitem"
              className={menuStyles.item}
              onClick={() => openDialog('delete')}
            >
              <Icon name="trash" />
              {MENU_DELETE_ACCOUNT}
            </button>
          </li>
        </ul>
      )}
      {dialog === 'export' && <ExportDialog onClose={() => setDialog(null)} />}
      {dialog === 'links' && <LinkedFoldersDialog onClose={() => setDialog(null)} />}
      {dialog === 'delete' && <DeleteAccountDialog onClose={() => setDialog(null)} />}
    </div>
  )
}
