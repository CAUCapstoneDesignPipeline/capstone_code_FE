import { useState } from 'react'
import type { NoteLink } from '../../api'
import { Button } from '../../components/Button'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { FieldError } from '../../components/FieldError'
import { Icon } from '../../components/Icon'
import { useNoteLinks } from '../../data/queries'
import { linkMeta } from '../folderLink/folderLinkText'
import styles from './AccountDialogs.module.css'
import { DisconnectLinkDialog } from './DisconnectLinkDialog'

/**
 * 계정 메뉴의 "연결한 폴더". 연결 목록을 보고 연결을 끊는다 (folder_link 플래그와 무관하게 열린다).
 * 끊기를 누르면 목록 대신 확인 창을 보이고, 닫으면 목록으로 돌아온다
 */
export function LinkedFoldersDialog({ onClose }: { onClose: () => void }) {
  const links = useNoteLinks(true)
  const [leaving, setLeaving] = useState<NoteLink | null>(null)

  if (leaving) return <DisconnectLinkDialog link={leaving} onClose={() => setLeaving(null)} />

  const list = links.data ?? []
  return (
    <ConfirmDialog
      className="keep-all"
      title="연결한 폴더"
      description="연결을 끊으면 그 연결에서 온 노트와 분석 결과를 남길지 지울지 고를 수 있습니다."
      onCancel={onClose}
    >
      {links.isPending && <p className={styles.detail}>불러오는 중입니다.</p>}
      {links.isError && <FieldError message="연결 목록을 불러오지 못했습니다." />}
      {links.data && list.length === 0 && <p className={styles.detail}>연결한 폴더가 없습니다.</p>}
      {list.length > 0 && (
        <ul className={styles.linkList}>
          {list.map((link) => (
            <li key={link.id} className={styles.linkRow}>
              <Icon name="topic" />
              <div className={styles.linkText}>
                <span className={styles.linkName}>{link.name}</span>
                <span className={styles.linkMeta}>{linkMeta(link)}</span>
              </div>
              <Button variant="ghost" onClick={() => setLeaving(link)}>
                연결 끊기
              </Button>
            </li>
          ))}
        </ul>
      )}
    </ConfirmDialog>
  )
}
