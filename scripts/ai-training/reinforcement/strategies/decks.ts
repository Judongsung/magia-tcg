import { officialCardsById as catalog } from '../../../../src/catalog/cards/index.ts'
import { officialHeroesById, playableOfficialHeroes } from '../../../../src/catalog/heroes/index.ts'
import { randomIndex, shuffle } from '../../../../src/game/battle/random.ts'
import type { CardDefinition } from '../../../../src/game/cards/definition.ts'
import type { DeckDefinition } from '../../../../src/game/decks/definition.ts'
import { canBuildWith, changeCardCount, deckIssue, isCompleteDeck } from '../../../../src/game/decks/rules.ts'
import { composition, MAX_ATTEMPTS, replacementPool, reservedCompositions } from '../../diversity/pool.ts'
import { deriveSeed } from '../../policy/seeds.ts'
import type { PolicyFixture } from '../policySchedule.ts'

export const DECK_MODE = { ORIGINAL: 'original', VARIED: 'varied' } as const
export type DeckMode = typeof DECK_MODE[keyof typeof DECK_MODE]
const SEED = 804293
const PERCENT = 100
const PREFER = 70
const COST_DISTANCE = 1
const TIERS = [
  { share: 30, min: 0, max: 0, heroOnly: false },
  { share: 15, min: 0, max: 0, heroOnly: true },
  { share: 30, min: 1, max: 4, heroOnly: false },
  { share: 15, min: 5, max: 7, heroOnly: false },
  { share: 10, min: 8, max: 10, heroOnly: false },
] as const
type Random = { randomState: number }
type Tier = typeof TIERS[number]

export function deckKey(deck: DeckDefinition) {
  return deck.heroId + '/' + composition(deck)
}

function hero(rng: Random, base: DeckDefinition, change: boolean) {
  if (base.hellfireOpponent && officialHeroesById.get(base.heroId)?.opponentOnly) return base.heroId
  const choices = playableOfficialHeroes.filter(h => h.faction === base.faction && (!change || h.id !== base.heroId))

  return choices.length ? choices[randomIndex(rng, choices.length)].id : base.heroId
}

function replace(rng: Random, base: DeckDefinition, pool: CardDefinition[], count: number) {
  const cards = composition(base).split('/')
  shuffle(rng, cards)
  const removed = cards.splice(0, count)
  let entries = cards.reduce<DeckDefinition['cards']>((list, id) => changeCardCount(list, id, 1), [])

  for (const id of removed) {
    const old = catalog.get(id)!
    const type = randomIndex(rng, PERCENT) < PREFER
    const cost = randomIndex(rng, PERCENT) < PREFER
    const legal = pool.filter(c => !removed.includes(c.id) && !deckIssue(changeCardCount(entries, c.id, 1), base.faction, catalog))
    if (!legal.length) return
    const preferred = legal.filter(c => (!type || c.type === old.type) && (!cost || Math.abs(c.cost - old.cost) <= COST_DISTANCE))
    const choices = preferred.length ? preferred : legal

    entries = changeCardCount(entries, choices[randomIndex(rng, choices.length)].id, 1)
  }

  if (isCompleteDeck(entries, base.faction, catalog)) return entries
}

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
    const heroId = hero(rng, base, tier.heroOnly)
    if (!tier.max && heroId === base.heroId) return index
    const pool = allowed.filter(c => canBuildWith(c, base.faction))
    const count = tier.min + randomIndex(rng, tier.max - tier.min + 1)
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const cards = count ? replace(rng, base, pool, count) : base.cards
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
