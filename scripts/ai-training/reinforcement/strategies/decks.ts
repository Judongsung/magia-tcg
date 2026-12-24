import { randomIndex, shuffle } from '../../../../src/game/battle/random.ts'
import type { DeckDefinition } from '../../../../src/game/decks/definition.ts'
import { canBuildWith } from '../../../../src/game/decks/rules.ts'
import { composition, MAX_ATTEMPTS, replacementPool, reservedCompositions } from '../../diversity/pool.ts'
import { deckKey, replaceCards, variantHero } from '../../diversity/mutations.ts'
import { deriveSeed } from '../../policy/seeds.ts'
import type { PolicyFixture } from '../policySchedule.ts'

export { deckKey }

export const DECK_MODE = { ORIGINAL: 'original', VARIED: 'varied', COVERAGE: 'coverage' } as const
export type DeckMode = typeof DECK_MODE[keyof typeof DECK_MODE]
const SEED = 804293
const PERCENT = 100
const TIERS = [
  { share: 30, min: 0, max: 0, heroOnly: false },
  { share: 15, min: 0, max: 0, heroOnly: true },
  { share: 30, min: 1, max: 4, heroOnly: false },
  { share: 15, min: 5, max: 7, heroOnly: false },
  { share: 10, min: 8, max: 10, heroOnly: false },
] as const
type Tier = typeof TIERS[number]

// Assign the same mutation tier to both seats. The fixture is shared by all
// replicas and both starting sides, and only the training roster is expanded.
function varied(parents: DeckDefinition[], fixtures: PolicyFixture[], generation: number) {
  const rng = { randomState: deriveSeed(SEED, generation) || SEED }
  const roster = parents.slice()
  const known = new Map(parents.map((deck, i) => [deckKey(deck), i]))
  const allowed = replacementPool(parents)
  const reserved = reservedCompositions()
  const tiers: Tier[] = []
  let share = 0
  for (const tier of TIERS) {
    share += tier.share
    while (tiers.length < Math.round(fixtures.length * share / PERCENT)) tiers.push(tier)
  }
  shuffle(rng, tiers)

  function variant(index: number, tier: Tier) {
    if (!tier.max && !tier.heroOnly) return index
    const base = parents[index]
    const heroId = variantHero(rng, base, tier.heroOnly)
    if (!tier.max && heroId === base.heroId) return index
    const pool = allowed.filter(c => canBuildWith(c, base.faction))
    const count = tier.min + randomIndex(rng, tier.max - tier.min + 1)
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const cards = count ? replaceCards(rng, base, pool, count) : base.cards
      if (!cards) continue
      const deck = { ...base, heroId, cards, id: 'training-' + generation + '-' + roster.length,
        strategyId: base.strategyId ?? base.id }
      if (reserved.has(composition(deck))) continue
      const key = deckKey(deck)
      const previous = known.get(key)
      if (previous !== undefined) {
        if (!count) return previous
        continue
      }
      known.set(key, roster.length)
      roster.push(deck)

      return roster.length - 1
    }
    throw new Error('Could not vary training deck ' + base.id)
  }

  const games = fixtures.map((f, i) => ({
    ...f, a: variant(f.a, tiers[i]), b: variant(f.b, tiers[i]), parents: [f.a, f.b],
  }))

  return { roster, fixtures: games }
}

export const DECK_STRATEGIES = {
  [DECK_MODE.ORIGINAL]: (roster: DeckDefinition[], fixtures: PolicyFixture[]) => ({ roster, fixtures }),
  [DECK_MODE.VARIED]: varied,
}
