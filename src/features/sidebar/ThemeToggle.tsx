import { IconButton } from '../../components/Button'
import { useTheme } from '../../lib/theme'
import styles from './ThemeToggle.module.css'

/**
 * 라이트 ↔ 다크 바로 바꾸기 (자리 임시: 사이드바 맨 아래 줄, 새 주제·새 노트 왼쪽).
 * 지금 그리는 테마의 반대로 고정한다. 시스템 설정 따르기로 되돌리는 것은 계정 메뉴에서 한다.
 */
export function ThemeToggle({ className }: { className?: string }) {
  const { theme, setPref } = useTheme()
  const dark = theme === 'dark'
  return (
    <IconButton
      icon={dark ? 'sun' : 'moon'}
      // 테마가 바뀌면 아이콘만 다시 그려 바뀌는 전환을 받는다 (버튼은 그대로라 초점이 남는다)
      iconKey={theme}
      label={dark ? '라이트 모드로 바꾸기' : '다크 모드로 바꾸기'}
      className={[styles.toggle, className].filter(Boolean).join(' ')}
      onClick={() => setPref(dark ? 'light' : 'dark')}
    />
  )
}
