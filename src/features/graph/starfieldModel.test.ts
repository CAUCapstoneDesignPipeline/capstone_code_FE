import { describe, expect, it } from 'vitest'
import type { TopicColorKey } from '../../lib/topicColors'
import {
  MAX_TOPICS,
  STAR_KIND,
  STAR_SIZES,
  TIER_BUDGET,
  buildStarfield,
  clusterWant,
  flowWant,
  type StarfieldInput,
  type StarfieldOptions,
  type StarTopic,
} from './starfieldModel'

const options: StarfieldOptions = {
  seed: 'user-1',
  tier: 'high',
  viewport: { width: 1280, height: 800 },
  color: () => [120, 160, 200],
  ink: [247, 241, 232],
}

function topic(id: string, linkCount: number, connected = true): StarTopic {
  return { id, colorKey: 'topic-1' as TopicColorKey, noteCount: 5, linkCount, connected }
}

const input: StarfieldInput = {
  topics: [topic('a', 30), topic('b', 4), topic('c', 0, false)],
  links: [
    { id: 'a~b', sourceId: 'a', targetId: 'b', count: 6, confusedCount: 0 },
    { id: 'x~y', sourceId: 'x', targetId: 'y', count: 2, confusedCount: 0 },
  ],
}

function countBy(field: ReturnType<typeof buildStarfield>, kind: number, slot?: number) {
  let n = 0
  for (let i = 0; i < field.count; i++) {
    if (field.ref[i * 4] !== kind) continue
    if (slot !== undefined && field.ref[i * 4 + (kind === STAR_KIND.flow ? 3 : 1)] !== slot)
      continue
    n += 1
  }
  return n
}

describe('별 무리 모델', () => {
  it('같은 사용자·주제면 열 때마다 같은 하늘이고, 사용자가 다르면 다르다', () => {
    const a = buildStarfield(input, options)
    const b = buildStarfield(input, options)
    expect(Array.from(a.position)).toEqual(Array.from(b.position))
    expect(Array.from(a.look)).toEqual(Array.from(b.look))
    const other = buildStarfield(input, { ...options, seed: 'user-2' })
    expect(Array.from(other.position.slice(0, 30))).not.toEqual(Array.from(a.position.slice(0, 30)))
  })

  it('한 주제의 별 배치는 다른 주제가 늘거나 줄어도 그대로다', () => {
    const a = buildStarfield(input, options)
    const more = buildStarfield({ ...input, topics: [...input.topics, topic('d', 9)] }, options)
    const first = (f: typeof a) => {
      for (let i = 0; i < f.count; i++) if (f.ref[i * 4] === STAR_KIND.cluster) return i
      return -1
    }
    const i = first(a)
    const j = first(more)
    expect(Array.from(more.position.slice(j * 3, j * 3 + 3))).toEqual(
      Array.from(a.position.slice(i * 3, i * 3 + 3)),
    )
  })

  it('별의 수는 성능 등급의 몫을 넘지 않는다', () => {
    const many: StarfieldInput = {
      topics: Array.from({ length: 60 }, (_, i) => topic(`t${i}`, 200)),
      links: Array.from({ length: 59 }, (_, i) => ({
        id: `t${i}~t${i + 1}`,
        sourceId: `t${i}`,
        targetId: `t${i + 1}`,
        count: 40,
        confusedCount: 3,
      })),
    }
    for (const tier of ['high', 'mid', 'low'] as const) {
      const field = buildStarfield(many, { ...options, tier })
      expect(field.count).toBeLessThanOrEqual(TIER_BUDGET[tier] * 1.03)
      expect(field.count).toBeGreaterThan(TIER_BUDGET[tier] * 0.9)
    }
    // 셰이더 자리보다 많은 주제는 성단이 없다
    expect(buildStarfield(many, options).topicSlots.size).toBe(MAX_TOPICS)
  })

  it('연결이 많은 주제의 성단이 짙고, 연결 없는 주제의 성단은 작다', () => {
    const field = buildStarfield(input, options)
    const a = countBy(field, STAR_KIND.cluster, 0)
    const b = countBy(field, STAR_KIND.cluster, 1)
    const c = countBy(field, STAR_KIND.cluster, 2)
    expect(a).toBeGreaterThan(b)
    expect(b).toBeGreaterThan(c)
    expect(c).toBeGreaterThan(0)
  })

  it('이어진 쌍마다 흐름이 생기고, 연결 수를 따르며, 이해 안 됨이 많으면 드문드문하다', () => {
    const field = buildStarfield(input, options)
    // 노드에 없는 주제의 선은 버린다
    expect(field.linkSlots.size).toBe(1)
    expect(countBy(field, STAR_KIND.flow, 0)).toBe(
      flowWant({ id: 'a~b', sourceId: 'a', targetId: 'b', count: 6, confusedCount: 0 }),
    )
    const base = { id: 'l', sourceId: 'a', targetId: 'b' }
    expect(flowWant({ ...base, count: 8, confusedCount: 0 })).toBeGreaterThan(
      flowWant({ ...base, count: 2, confusedCount: 0 }),
    )
    expect(flowWant({ ...base, count: 8, confusedCount: 8 })).toBeLessThan(
      flowWant({ ...base, count: 8, confusedCount: 0 }),
    )
  })

  it('연결이 없는 계정도 먼 별과 주제 성단이 있다', () => {
    const field = buildStarfield({ topics: [topic('a', 3, false)], links: [] }, options)
    expect(countBy(field, STAR_KIND.far)).toBeGreaterThan(TIER_BUDGET.high * 0.38 - 1)
    expect(countBy(field, STAR_KIND.cluster)).toBe(clusterWant(topic('a', 3, false)))
    expect(countBy(field, STAR_KIND.flow)).toBe(0)
  })

  it('작은 별이 대부분이고, 중간·큰 별이 정해진 비율로 섞인다', () => {
    const field = buildStarfield(input, options)
    let small = 0
    let medium = 0
    let large = 0
    let far = 0
    for (let i = 0; i < field.count; i++) {
      if (field.ref[i * 4] !== STAR_KIND.far) continue
      far += 1
      const size = field.look[i * 4]
      if (size >= STAR_SIZES.large.min) large += 1
      else if (size >= STAR_SIZES.medium.min) medium += 1
      else small += 1
    }
    expect(small / far).toBeGreaterThan(0.65)
    expect(Math.abs(medium / far - STAR_SIZES.medium.share)).toBeLessThan(0.03)
    expect(Math.abs(large / far - STAR_SIZES.large.share)).toBeLessThan(0.02)
  })

  it('포인터 중력을 받는 구간은 먼 별과 성단까지이고 흐름은 그 뒤에 있다', () => {
    const field = buildStarfield(input, options)
    for (let i = 0; i < field.count; i++) {
      const kind = field.ref[i * 4]
      if (i < field.farCount) expect(kind).toBe(STAR_KIND.far)
      else if (i < field.pullCount) expect([STAR_KIND.cluster, STAR_KIND.haze]).toContain(kind)
      else expect(kind).toBe(STAR_KIND.flow)
    }
    expect(field.pullCount).toBeGreaterThan(field.farCount)
  })
})
