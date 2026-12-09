import { expect, it } from 'vitest'
import {
  canUseAnalysisBatch,
  isAnalogyEnabled,
  isConnectionsHomeEnabled,
  isConversionEnabled,
  isFolderLinkEnabled,
  isInNoteFindEnabled,
  isLinkCardsEnabled,
  isReminderEnabled,
  type Features,
} from './features'

const base: Features = {
  graphV2Enabled: true,
  graphV2StarfieldEnabled: false,
  graphV2SandEnabled: false,
}

it('analogyEnabled가 true일 때만 켜진 것으로 본다 (받지 못했거나 필드가 없으면 꺼짐)', () => {
  expect(isAnalogyEnabled(undefined)).toBe(false)
  expect(isAnalogyEnabled(base)).toBe(false)
  expect(isAnalogyEnabled({ ...base, analogyEnabled: false })).toBe(false)
  expect(isAnalogyEnabled({ ...base, analogyEnabled: true })).toBe(true)
})

it('reminderEnabled가 true일 때만 켜진 것으로 본다 (analogyEnabled와 따로)', () => {
  expect(isReminderEnabled(undefined)).toBe(false)
  expect(isReminderEnabled(base)).toBe(false)
  expect(isReminderEnabled({ ...base, reminderEnabled: false })).toBe(false)
  expect(isReminderEnabled({ ...base, analogyEnabled: true })).toBe(false)
  expect(isReminderEnabled({ ...base, reminderEnabled: true })).toBe(true)
})

it('connectionsHomeEnabled·folderLinkEnabled·conversionEnabled는 true일 때만 켜진 것으로 보고 서로 따로다', () => {
  for (const [is, key] of [
    [isConnectionsHomeEnabled, 'connectionsHomeEnabled'],
    [isFolderLinkEnabled, 'folderLinkEnabled'],
    [isConversionEnabled, 'conversionEnabled'],
  ] as const) {
    expect(is(undefined)).toBe(false)
    expect(is(base)).toBe(false)
    expect(is({ ...base, [key]: false })).toBe(false)
    expect(is({ ...base, [key]: true })).toBe(true)
  }
  expect(isConnectionsHomeEnabled({ ...base, folderLinkEnabled: true })).toBe(false)
  expect(isFolderLinkEnabled({ ...base, connectionsHomeEnabled: true })).toBe(false)
})

it('분석 진행 현황·일괄 접수는 두 플래그 가운데 하나라도 켜져 있을 때 쓴다', () => {
  expect(canUseAnalysisBatch(undefined)).toBe(false)
  expect(canUseAnalysisBatch(base)).toBe(false)
  expect(canUseAnalysisBatch({ ...base, conversionEnabled: true })).toBe(false)
  expect(canUseAnalysisBatch({ ...base, connectionsHomeEnabled: true })).toBe(true)
  expect(canUseAnalysisBatch({ ...base, folderLinkEnabled: true })).toBe(true)
})

it('inNoteFindEnabled가 true일 때만 노트 안에서 찾기를 켠다 (받지 못했거나 필드가 없으면 꺼짐)', () => {
  expect(isInNoteFindEnabled(undefined)).toBe(false)
  expect(isInNoteFindEnabled(base)).toBe(false)
  expect(isInNoteFindEnabled({ ...base, inNoteFindEnabled: false })).toBe(false)
  expect(isInNoteFindEnabled({ ...base, conversionEnabled: true })).toBe(false)
  expect(isInNoteFindEnabled({ ...base, inNoteFindEnabled: true })).toBe(true)
})

it('linkCardsEnabled가 true일 때만 연결형 카드가 켜진 것으로 본다 (다른 플래그와 따로)', () => {
  expect(isLinkCardsEnabled(undefined)).toBe(false)
  expect(isLinkCardsEnabled(base)).toBe(false)
  expect(isLinkCardsEnabled({ ...base, linkCardsEnabled: false })).toBe(false)
  expect(isLinkCardsEnabled({ ...base, analogyEnabled: true })).toBe(false)
  expect(isLinkCardsEnabled({ ...base, linkCardsEnabled: true })).toBe(true)
})
