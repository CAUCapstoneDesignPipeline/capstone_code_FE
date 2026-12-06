import { useEffect, useRef, useState } from 'react'
import { Icon, type IconName } from '../../components/Icon'
import { useToast } from '../../components/toastContext'
import { ImportDialog } from '../import/ImportDialog'
import { PdfImportDialog } from '../import/PdfImportDialog'
import { summarize, useImportRunner } from '../import/useImportRunner'
import styles from './StartPaths.module.css'

interface Props {
  /** 파일 가져오기 창을 연다 (사이드바의 "가져오기"와 같은 창) */
  onImport: () => void
  /** 새 노트를 만들고 연다 (빈 화면의 "새 노트"와 같다) */
  onCreateNote: () => void
  creatingNote?: boolean
}

/**
 * 노트가 없는 계정이 튜토리얼을 끝내거나 건너뛴 뒤의 빈 화면 (제안서 4.4 "내 노트로 시작하기").
 * 길마다 앱에 이미 있는 진입점을 연다. "AI 서비스 연결"은 앱 안에 여는 화면이 없어 두지 않았다
 */
export function StartPaths({ onImport, onCreateNote, creatingNote }: Props) {
  return (
    <div className={styles.paths}>
      <h1 className={styles.title}>내 노트로 시작하기</h1>
      <ul className={styles.list}>
        <Path
          icon="import"
          label="파일 가져오기"
          detail="가지고 있는 노트 파일을 올립니다"
          onClick={onImport}
        />
        <Path icon="plus" label="새 노트 쓰기" onClick={onCreateNote} disabled={creatingNote} />
      </ul>
    </div>
  )
}

function Path({
  icon,
  label,
  detail,
  onClick,
  disabled,
}: {
  icon: IconName
  label: string
  detail?: string
  onClick: () => void
  disabled?: boolean
}) {
  return (
    <li>
      <button type="button" className={styles.path} onClick={onClick} disabled={disabled}>
        <Icon name={icon} />
        <span className={styles.pathText}>
          <span className={styles.pathLabel}>{label}</span>
          {detail && <span className={styles.pathDetail}>{detail}</span>}
        </span>
      </button>
    </li>
  )
}

/**
 * "파일 가져오기" 길이 여는 가져오기 창. 사이드바의 가져오기와 같은 창·같은 실행이고, 넣을 곳 기본값은 미분류다.
 * 노트가 생기면 빈 화면이 사라지므로 App에 두어 창을 닫아도 가져오기가 이어지게 한다
 */
export function StartPathsImport({
  open,
  onOpenChange,
  onOpenNote,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onOpenNote: (noteId: string) => void
}) {
  const importer = useImportRunner()
  const toast = useToast()
  const [pdfOpen, setPdfOpen] = useState(false)
  // 가져오기가 끝났을 때 창이 열려 있는지 (닫혀 있으면 토스트로 알리고 결과를 지운다, 사이드바와 같다)
  const openRef = useRef(open)
  useEffect(() => {
    openRef.current = open
  }, [open])

  return (
    <>
      {open && (
        <ImportDialog
          run={importer.run}
          defaultTopicId={null}
          onStart={(files, topicId, topicName) =>
            void importer.start(files, topicId, topicName).then((run) => {
              if (openRef.current) return
              const { kind, message } = summarize(run)
              toast(kind, message)
              importer.clear()
            })
          }
          onOpenPdf={() => {
            onOpenChange(false)
            importer.clear()
            setPdfOpen(true)
          }}
          onClose={() => onOpenChange(false)}
          onDone={() => {
            importer.clear()
            onOpenChange(false)
          }}
        />
      )}
      {pdfOpen && (
        <PdfImportDialog
          defaultTopicId={null}
          onClose={() => setPdfOpen(false)}
          onOpenNote={onOpenNote}
        />
      )}
    </>
  )
}
