import { expect, it } from 'vitest'
import { isAnalogyEnabled, isReminderEnabled, type Features } from './features'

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
