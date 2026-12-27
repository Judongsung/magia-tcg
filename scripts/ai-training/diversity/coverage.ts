import assert from 'node:assert/strict'
import { officialCards, officialCardsById } from '../../../src/catalog/cards/index.ts'
import { decks } from '../../../src/catalog/decks/index.ts'
import { TRAINING_SPLIT } from '../../../src/constants/ai/learning.ts'
import { PLAYER_INDICES } from '../../../src/constants/battle/rules.ts'
import { NONZERO_SEED, randomIndex, shuffle } from '../../../src/game/battle/random.ts'
import type { DeckDefinition } from '../../../src/game/decks/definition.ts'
import { canBuildWith, isCompleteDeck } from '../../../src/game/decks/rules.ts'
import { splitForSeed } from '../extract.ts'
import { deriveSeed } from '../policy/seeds.ts'
import { teacherDeck } from '../teacher.ts'
import { deckKey, heroChoices, replaceCards, variantHero } from './mutations.ts'
import { composition, GROUP, MAX_ATTEMPTS, type Member } from './pool.ts'

const SEED = 20261223
export const COVERAGE_TIER = {
  ORIGINAL: 'original', HERO: 'hero', SMALL: 'small', MEDIUM: 'medium', LARGE: 'large',
} as const
const T = COVERAGE_TIER
export const COVERAGE_GAMES = {
  [T.ORIGINAL]: 560, [T.HERO]: 280, [T.SMALL]: 980, [T.MEDIUM]: 700, [T.LARGE]: 280,
}
export const COVERAGE_RANGES = {
  [T.SMALL]: [1, 4], [T.MEDIUM]: [5, 7], [T.LARGE]: [8, 10],
} as const
export const HOLDOUT_GAMES = { [TRAINING_SPLIT.VALIDATION]: 384, [TRAINING_SPLIT.TEST]: 576 }
type Tier = typeof T[keyof typeof T]
type Split = typeof TRAINING_SPLIT[keyof typeof TRAINING_SPLIT]
type Budget = Record<Tier, number>
type HeldOut = { validation: number; test: number }
type Random = { randomState: number }
type TrainingRules = {
  rejectSeed: (seed: number) => boolean
  rejectComposition: (signature: string) => boolean
  opponents: typeof opponents
}
export type CoveragePair = { seed: number; split: Split; tier: Tier; deckIds: [string, string] }
export type CoveragePlan = { pool: Member[]; schedule: CoveragePair[] }

export function coverageParents() {
  const unique = new Set<string>()
  const parents = decks.filter(deck => {
    if (!deck.aiOpponent || !isCompleteDeck(deck.cards, deck.faction, officialCardsById)) return false
    const key = deckKey(deck)
    if (unique.has(key)) return false
    unique.add(key)

    return true
  })

  return parents.map(teacherDeck)
}

// Cycle through all eligible parents before repeating one. If the number is odd,
// the next pass completes the pending pairing with a different deck.
function opponents(rng: Random, parents: DeckDefinition[], games: number) {
  assert.ok(parents.length > 1 && Number.isSafeInteger(games) && games >= 0 && games % PLAYER_INDICES.length === 0)
  const slots: DeckDefinition[] = []
  while (slots.length < games) {
    const round = parents.slice()
    shuffle(rng, round)
    if (slots.length % 2 && round[0] === slots.at(-1)) round.push(round.shift()!)
    slots.push(...round)
  }

  return slots.slice(0, games)
}

// Round cumulative pair counts so even a short run preserves both starts.
export function coverageBudget(pairs: number): Budget {
  assert.ok(Number.isSafeInteger(pairs) && pairs >= 0)
  const total = Object.values(COVERAGE_GAMES).reduce((sum, n) => sum + n, 0)
  let weight = 0
  let used = 0

  return Object.fromEntries(Object.entries(COVERAGE_GAMES).map(([tier, n]) => {
    weight += n
    const end = Math.round(pairs * weight / total)
    const count = end - used
    used = end

    return [tier, PLAYER_INDICES.length * count]
  })) as Budget
}

export function coveragePlan(exclusions: number[], budget: Budget = COVERAGE_GAMES, holdout: HeldOut = HOLDOUT_GAMES,
  blocked: string[] = [], planSeed = SEED, rules?: TrainingRules) {
  const parents = coverageParents()
  const swappable = parents.filter(deck => heroChoices(deck, true).length)
  const seeds = new Set(exclusions)
  const used = new Set([...blocked, ...parents.map(composition)])
  const factions = new Set(parents.map(deck => deck.faction))
  const eligible = new Map([...factions].map(faction => [faction, officialCards.filter(c => canBuildWith(c, faction))]))
  let nonce = 0

  function nextSeed(split: Split) {
    let seed: number
    do {
      seed = deriveSeed(planSeed, nonce++)
    } while (!seed || seeds.has(seed) || splitForSeed(seed) !== split || rules?.rejectSeed(seed))
    seeds.add(seed)

    return seed
  }

  function build(split: Split, tiers: Partial<Budget>): CoveragePlan {
    const rng = { randomState: deriveSeed(planSeed, nonce) || NONZERO_SEED }
    const pool = new Map<string, Member>()
    const schedule: CoveragePair[] = []

    function choose(base: DeckDefinition, tier: Tier) {
      if (tier === T.ORIGINAL) {
        pool.set(deckKey(base), { deck: base, group: GROUP.OFFICIAL })
        return base.id
      }
      const heroId = variantHero(rng, base, tier === T.HERO)
      if (tier === T.HERO) assert.notEqual(heroId, base.heroId)
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        let cards = base.cards
        if (tier !== T.HERO) {
          const [min, max] = COVERAGE_RANGES[tier]
          const changed = replaceCards(rng, base, eligible.get(base.faction)!, min + randomIndex(rng, max - min + 1))
          if (!changed) continue
          cards = changed
        }
        const deck = { ...base, cards, heroId, strategyId: base.strategyId ?? base.id, id: 'coverage-' + split + '-' + pool.size }
        const key = deckKey(deck)
        if (tier === T.HERO) {
          const existing = pool.get(key)
          if (existing) return existing.deck.id
        } else {
          const signature = composition(deck)
          if (used.has(signature) || rules?.rejectComposition(signature)) continue
          used.add(signature)
        }
        pool.set(key, { deck, group: GROUP.VARIANT, parent: base.id })

        return deck.id
      }
      throw new Error('Could not create a unique variant of ' + base.id)
    }

    const select = split === TRAINING_SPLIT.TRAIN && rules ? rules.opponents : opponents
    for (const tier of Object.values(T)) {
      const slots = select(rng, tier === T.HERO ? swappable : parents, tiers[tier] ?? 0)
      for (let i = 0; i < slots.length; i += PLAYER_INDICES.length) {
        const deckIds: [string, string] = [choose(slots[i], tier), choose(slots[i + 1], tier)]
        assert.notEqual(...deckIds)
        schedule.push({ seed: nextSeed(split), split, deckIds, tier })
      }
    }
    shuffle(rng, schedule)

    return { pool: [...pool.values()], schedule }
  }

  function evaluation(split: keyof typeof holdout) {
    const pairs = holdout[split] / PLAYER_INDICES.length
    assert.ok(Number.isSafeInteger(pairs) && pairs >= 0)
    const tiers = Object.keys(COVERAGE_RANGES)
    const end = (i: number) => Math.round(i * pairs / tiers.length)

    return build(split, Object.fromEntries(tiers.map((t, i) => [t, (end(i + 1) - end(i)) * PLAYER_INDICES.length])))
  }

  // Reserve both new composition sets before drawing training variants.
  const validation = evaluation(TRAINING_SPLIT.VALIDATION)
  const test = evaluation(TRAINING_SPLIT.TEST)
  const train = build(TRAINING_SPLIT.TRAIN, budget)

  return { train, validation, test }
}
