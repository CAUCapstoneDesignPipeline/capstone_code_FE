import { afterEach, describe, expect, it, vi } from 'vitest'
import { saveFile } from './saveFile'

function fakeDom() {
  const link = { href: '', download: '', hidden: false, click: vi.fn(), remove: vi.fn() }
  vi.stubGlobal('document', { createElement: () => link, body: { append: vi.fn() } })
  const createObjectURL = vi.fn(() => 'blob:fixture')
  const revokeObjectURL = vi.fn()
  vi.stubGlobal('URL', { createObjectURL, revokeObjectURL })
  return { link, createObjectURL, revokeObjectURL }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('saveFile', () => {
  it('서버가 준 파일 이름으로 내려받고, 잠시 뒤 주소를 놓는다', () => {
    vi.useFakeTimers()
    const dom = fakeDom()
    const name = saveFile({ blob: new Blob(['x']), filename: '노트.zip' }, 'fallback.zip')
    expect(name).toBe('노트.zip')
    expect(dom.link.download).toBe('노트.zip')
    expect(dom.link.href).toBe('blob:fixture')
    expect(dom.link.click).toHaveBeenCalledTimes(1)
    expect(dom.revokeObjectURL).not.toHaveBeenCalled()
    vi.runAllTimers()
    expect(dom.revokeObjectURL).toHaveBeenCalledWith('blob:fixture')
  })

  it('이름이 없거나 비어 있으면 기본 이름을 쓴다', () => {
    fakeDom()
    expect(saveFile({ blob: new Blob([]) }, 'capstone-notes.zip')).toBe('capstone-notes.zip')
    expect(saveFile({ blob: new Blob([]), filename: '  ' }, 'capstone-notes.zip')).toBe(
      'capstone-notes.zip',
    )
  })
})
