/** 받은 파일을 브라우저의 내려받기로 저장한다. 파일 이름이 없으면 fallback을 쓴다 */
export function saveFile(file: { blob: Blob; filename?: string }, fallback: string): string {
  const name = file.filename?.trim() || fallback
  const url = URL.createObjectURL(file.blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.hidden = true
  document.body.append(link)
  link.click()
  link.remove()
  // 내려받기가 시작할 시간을 주고 주소를 놓는다
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return name
}
