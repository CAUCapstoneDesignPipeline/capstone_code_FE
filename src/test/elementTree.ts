// DOM이 없는 테스트에서 함수 컴포넌트가 돌려준 React 요소를 훑는다.
// 훅을 쓰지 않는 보기(View) 컴포넌트를 직접 부른 결과에서 버튼·입력칸을 찾아 핸들러를 호출해 본다.
import { isValidElement, type ReactElement, type ReactNode } from 'react'

export type AnyElement = ReactElement<Record<string, unknown>>

/** props 안의 요소(children과 actions처럼 요소를 받는 props)를 깊이 우선으로 훑는다 */
export function findAll(node: ReactNode, match: (el: AnyElement) => boolean): AnyElement[] {
  const found: AnyElement[] = []
  const visit = (value: unknown) => {
    if (Array.isArray(value)) return value.forEach(visit)
    if (!isValidElement(value)) return
    const el = value as AnyElement
    if (match(el)) found.push(el)
    for (const prop of Object.values(el.props)) visit(prop)
  }
  visit(node)
  return found
}

/** 안쪽 글자를 이어 붙인다 */
export function textOf(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (isValidElement(node)) return textOf((node.props as { children?: ReactNode }).children)
  return ''
}

/** 이 글자를 안에 가진 버튼(Button·button) */
export function findButton(node: ReactNode, label: string): AnyElement {
  const [button] = findAll(
    node,
    (el) => (el.type === 'button' || typeof el.type === 'function') && textOf(el) === label,
  ).filter((el) => 'onClick' in el.props)
  if (!button) throw new Error(`버튼을 찾지 못했습니다: ${label}`)
  return button
}
