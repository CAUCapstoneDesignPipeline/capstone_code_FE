import { describe, expect, it } from 'vitest'
import type { TopicColorKey } from '../../lib/topicColors'
import { fromOklch, toOklch, type Rgb } from './bridgeSprites'
import { deltaE00, hueGap } from './sandColor'
import {
  DUNE_MIN_L,
  GRAIN_SIZES,
  REPOSE,
  SAND_BUDGET,
  SAND_KIND,
  SAND_PALETTE,
  buildSandfield,
  duneHeight,
  duneProfile,
  duneRadius,
  duneTone,
  type SandOptions,
} from './sandModel'
import type { StarfieldInput } from './starfieldModel'

// 밝은 테마의 주제 색은 index.css에서 읽는다 (Figma가 원본이라 값을 여기에 베끼지 않는다)
// vitest는 CSS를 빈 모듈로 바꾸므로 파일을 직접 읽는다 (@types/node 없이 쓰려고 타입을 좁혀 꺼낸다)
const fs = (
  globalThis as unknown as {
    process: {
      getBuiltinModule: (id: 'node:fs') => { readFileSync: (p: URL, e: 'utf8') => string }
    }
  }
).process.getBuiltinModule('node:fs')
const indexCss = fs.readFileSync(new URL('../../index.css', import.meta.url), 'utf8')
const lightCss = indexCss.split(':root[data-theme')[0]
function lightTopic(key: TopicColorKey): Rgb {
  const hex = lightCss.match(new RegExp(`--color-${key}: #([0-9a-f]{6})`))?.[1] ?? '6e6a63'
  return [
    parseInt(hex.slice(0, 2), 16),
    parseInt(hex.slice(2, 4), 16),
    parseInt(hex.slice(4, 6), 16),
  ]
}

const topicCount = 8
const input: StarfieldInput = {
  topics: Array.from({ length: topicCount }, (_, i) => ({
    id: `t${i}`,
    colorKey: `topic-${i + 1}` as TopicColorKey,
    noteCount: 2 + ((i * 5) % 9),
    connected: i !== 7,
  })),
  links: [
    { id: 'l0', sourceId: 't0', targetId: 't1', count: 4, confusedCount: 0 },
    { id: 'l1', sourceId: 't1', targetId: 't2', count: 2, confusedCount: 1 },
    { id: 'l2', sourceId: 't3', targetId: 't0', count: 7, confusedCount: 0 },
  ],
}

const options = (over: Partial<SandOptions> = {}): SandOptions => ({
  seed: 'user-1',
  tier: 'high',
  viewport: { width: 1280, height: 800 },
  color: lightTopic,
  ...over,
})

const minerals = new Set(Object.values(SAND_PALETTE).map((c) => c.join(',')))
function rgbAt(colors: Float32Array, i: number): Rgb {
  return [colors[i * 3] * 255, colors[i * 3 + 1] * 255, colors[i * 3 + 2] * 255]
}
function isMineral(c: Rgb) {
  return minerals.has(c.map(Math.round).join(','))
}

describe('duneProfile', () => {
  it('밑면 밖은 0이고, 가운데는 꼭대기 높이 가까이, 비탈은 안식각을 넘지 않는다', () => {
    const R = 150
    const H = 40
    expect(duneProfile(R, R, H)).toBe(0)
    expect(duneProfile(R + 10, R, H)).toBe(0)
    expect(duneProfile(0, R, H)).toBeGreaterThan(H * 0.95)
    expect(duneProfile(0, R, H)).toBeLessThanOrEqual(H)
    let previous = duneProfile(0, R, H)
    for (let r = 0; r <= R; r += 0.5) {
      const h = duneProfile(r, R, H)
      expect(h).toBeLessThanOrEqual(previous + 1e-9)
      expect(previous - h).toBeLessThanOrEqual(REPOSE * 0.5 + 1e-6)
      previous = h
    }
  })

  it('노트가 많을수록 둔덕이 높고 넓다. 이어지지 않은 주제는 낮다', () => {
    const small = { id: 'a', colorKey: 'topic-1' as const, noteCount: 1, connected: true }
    const big = { ...small, noteCount: 16 }
    expect(duneHeight(big, 16, false)).toBeGreaterThan(duneHeight(small, 16, false))
    expect(duneRadius(big, 16, false)).toBeGreaterThan(duneRadius(small, 16, false))
    expect(duneHeight({ ...big, connected: false }, 16, false)).toBeLessThan(
      duneHeight(big, 16, false) * 0.6,
    )
  })
})

describe('buildSandfield', () => {
  it('같은 씨앗이면 같은 목록이고, 씨앗이 다르면 다르다', () => {
    const a = buildSandfield(input, options())
    const b = buildSandfield(input, options())
    expect(a.count).toBe(b.count)
    for (const key of [
      'position',
      'ref',
      'look',
      'shape',
      'color',
      'color2',
      'motion',
      'slope',
    ] as const)
      expect(a[key]).toEqual(b[key])
    const c = buildSandfield(input, options({ seed: 'user-2' }))
    expect(c.position).not.toEqual(a.position)
  })

  it('성능 등급의 예산을 넘지 않고, 갈래가 그리는 순서대로 모여 있다', () => {
    for (const tier of ['high', 'mid', 'low'] as const) {
      const field = buildSandfield(input, options({ tier }))
      expect(field.count).toBeLessThanOrEqual(SAND_BUDGET[tier] + topicCount)
      expect(field.count).toBeGreaterThan(SAND_BUDGET[tier] * 0.9)
      const kinds = Array.from({ length: field.count }, (_, i) => field.ref[i * 4])
      expect(kinds.slice(0, field.farStart).every((k) => k === SAND_KIND.shade)).toBe(true)
      expect(
        kinds
          .slice(field.farStart, field.farStart + field.farCount)
          .every((k) => k === SAND_KIND.far),
      ).toBe(true)
      expect(
        kinds
          .slice(field.duneStart, field.duneStart + field.duneCount)
          .every((k) => k === SAND_KIND.dune),
      ).toBe(true)
      expect(kinds.slice(field.flowStart).every((k) => k === SAND_KIND.flow)).toBe(true)
      expect(field.flowStart).toBe(field.duneStart + field.duneCount)
    }
  })

  it('둔덕 알갱이는 낮은 것부터 놓인다 (높은 알갱이가 위에 덮인다)', () => {
    const field = buildSandfield(input, options())
    for (let i = field.duneStart + 1; i < field.duneStart + field.duneCount; i++)
      expect(field.position[i * 3 + 2]).toBeGreaterThanOrEqual(field.position[(i - 1) * 3 + 2])
  })

  it('알갱이 크기가 세 무리로 나뉜다 (무리 사이가 비어 있다)', () => {
    const field = buildSandfield(input, options())
    const groups = [0, 0, 0]
    for (let i = field.duneStart; i < field.duneStart + field.duneCount; i++) {
      const size = field.look[i * 4]
      const group = GRAIN_SIZES.findIndex((g) => size >= g.min - 1e-4 && size <= g.max + 1e-4)
      expect(group).toBeGreaterThanOrEqual(0)
      groups[group] += 1
    }
    const total = groups.reduce((a, b) => a + b, 0)
    GRAIN_SIZES.forEach((g, i) => expect(Math.abs(groups[i] / total - g.share)).toBeLessThan(0.05))
  })

  it('둔덕 알갱이는 밝게 남고(OKLab L ≥ 0.80) 자기 주제 색의 색상에서 15° 안이다', () => {
    const field = buildSandfield(input, options())
    const sums = new Map<number, [number, number, number, number]>()
    for (let i = field.duneStart; i < field.duneStart + field.duneCount; i++) {
      const c = rgbAt(field.color, i)
      if (isMineral(c)) continue
      expect(toOklch(c)[0]).toBeGreaterThanOrEqual(DUNE_MIN_L - 1e-3)
      const slot = field.ref[i * 4 + 1]
      const s = sums.get(slot) ?? [0, 0, 0, 0]
      sums.set(slot, [s[0] + c[0], s[1] + c[1], s[2] + c[2], s[3] + 1])
    }
    const means = input.topics.map((_, slot) => {
      const s = sums.get(slot)!
      return [s[0] / s[3], s[1] / s[3], s[2] / s[3]] as Rgb
    })
    input.topics.forEach((topic, slot) => {
      expect(hueGap(toOklch(means[slot])[2], toOklch(lightTopic(topic.colorKey))[2])).toBeLessThan(
        15,
      )
    })
    // 이웃한 색 칸 (주제는 이 순서로 색을 받는다)의 둔덕 평균색 차이
    for (let slot = 1; slot < means.length; slot++)
      expect(deltaE00(means[slot - 1], means[slot])).toBeGreaterThanOrEqual(10)
  })

  it('주제 1~8의 둔덕 색은 어느 두 쌍도 ΔE00 10 이상 떨어진다', () => {
    const tones = Array.from({ length: 8 }, (_, i) =>
      lightTopic(`topic-${i + 1}` as TopicColorKey),
    ).map((c) => duneTone(c))
    for (let a = 0; a < tones.length; a++)
      for (let b = a + 1; b < tones.length; b++) {
        expect(deltaE00(fromOklch(...tones[a]), fromOklch(...tones[b]))).toBeGreaterThanOrEqual(10)
      }
  })

  it('띠의 알갱이는 출발 주제에서 도착 주제 쪽 색을 갖는다', () => {
    const field = buildSandfield(input, options())
    expect(field.flowCount).toBeGreaterThan(0)
    const i = field.flowStart
    const a = field.ref[i * 4 + 1]
    const b = field.ref[i * 4 + 2]
    const from = toOklch(rgbAt(field.color, i))[2]
    const to = toOklch(rgbAt(field.color2, i))[2]
    expect(hueGap(from, toOklch(lightTopic(input.topics[a].colorKey))[2])).toBeLessThan(15)
    expect(hueGap(to, toOklch(lightTopic(input.topics[b].colorKey))[2])).toBeLessThan(15)
  })
})
