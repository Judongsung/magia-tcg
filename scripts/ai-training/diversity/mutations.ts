import { officialCardsById as catalog } from '../../../src/catalog/cards/index.ts'
import { officialHeroesById, playableOfficialHeroes } from '../../../src/catalog/heroes/index.ts'
import { randomIndex, shuffle } from '../../../src/game/battle/random.ts'
import type { CardDefinition } from '../../../src/game/cards/definition.ts'
import type { DeckDefinition } from '../../../src/game/decks/definition.ts'
import { changeCardCount, deckIssue, isCompleteDeck } from '../../../src/game/decks/rules.ts'
import { composition } from './pool.ts'

const PERCENT = 100
const PREFER = 70
const COST_DISTANCE = 1
type Random = { randomState: number }

export function deckKey(deck: DeckDefinition) {
  return deck.heroId + '/' + composition(deck)
}

export function heroChoices(base: DeckDefinition, change: boolean) {
  if (base.hellfireOpponent && officialHeroesById.get(base.heroId)?.opponentOnly) return []

  return playableOfficialHeroes.filter(h => h.faction === base.faction && (!change || h.id !== base.heroId))
}

export function variantHero(rng: Random, base: DeckDefinition, change: boolean) {
  const choices = heroChoices(base, change)

  return choices.length ? choices[randomIndex(rng, choices.length)].id : base.heroId
}

export function replaceCards(rng: Random, base: DeckDefinition, pool: CardDefinition[], count: number) {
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
