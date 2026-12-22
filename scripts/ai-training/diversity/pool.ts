import assert from 'node:assert/strict'
import { officialCards, officialCardsById as catalog } from '../../../src/catalog/cards/index.ts'
import { decks } from '../../../src/catalog/decks/index.ts'
import { DECK_ISSUES, DECK_LIMITS } from '../../../src/constants/decks.ts'
import { randomIndex, shuffle } from '../../../src/game/battle/random.ts'
import type { CardCondition, CardDefinition, CardFilter } from '../../../src/game/cards/definition.ts'
import type { DeckDefinition } from '../../../src/game/decks/definition.ts'
import { canBuildWith, changeCardCount, deckIssue, isCompleteDeck } from '../../../src/game/decks/rules.ts'
import { teacherDeck } from '../teacher.ts'

export const ARM = { BASE: 'A', EXPANDED: 'B', VARIED: 'C', MIXED: 'D' } as const
export type Arm = typeof ARM[keyof typeof ARM]
export const GROUP = { OFFICIAL: 'official', VARIANT: 'variant', LINKED: 'linked', RANDOM: 'random' } as const
type Group = typeof GROUP[keyof typeof GROUP]
export interface Member { deck: DeckDefinition; group: Group; parent?: string }
type Random = { randomState: number }

export const BENCHMARK = ['npc-haran-duel', 'npc-principia-engineers']
export const RESERVED = ['deck-niels-detective', 'deck-principia-siege']
const EXCLUDED = new Set([...BENCHMARK, ...RESERVED, 'deck-haran-duel', 'deck-principia-engineers'])
const SIZE = DECK_LIMITS[DECK_ISSUES.SIZE]
const VARIED_SIZE = 64
const MIXED_SIZE = 128
const VARIANT_CHANGES = 6
export const MAX_ATTEMPTS = 100
const SEED = 75281049

export function composition(deck: DeckDefinition) {
  return deck.cards.flatMap(entry => Array<string>(entry.count).fill(entry.cardId)).sort().join('/')
}

export function links(card: CardDefinition, other: CardDefinition) {
  const matches = (filter?: CardFilter) => filter?.cardId === other.id || (filter?.tag && other.tags.includes(filter.tag))
  const requires = (condition: CardCondition) => !condition.not && (condition.cardId === other.id || matches(condition.filter))

  return card.conditions?.some(requires) || card.admissionConditions?.some(requires)
    || card.auras?.some(aura => matches(aura.filter))
    || card.effects.some(effect => matches(effect.filter) || matches(effect.amountPerFriendlyUnit)
      || effect.conditions?.some(requires) || effect.cardId === other.id || effect.cardIds?.includes(other.id))
}

// Replace cards with the same type, preferring the closest cost. Starting from a
// valid deck also preserves the number of units, spells, equipment and projects.
function vary(rng: Random, base: DeckDefinition, group: Group, allowed: CardDefinition[]) {
  const original = composition(base).split('/')
  shuffle(rng, original)
  const slots = original.splice(0, group === GROUP.VARIANT ? VARIANT_CHANGES : SIZE)
  let entries = original.reduce<DeckDefinition['cards']>((rows, id) => changeCardCount(rows, id, 1), [])
  const removed = new Set(slots)
  let paired = false

  for (const id of slots) {
    const old = catalog.get(id)!
    const options = allowed.filter(card => old.type === card.type && (group !== GROUP.VARIANT || !removed.has(card.id))
      && !deckIssue(changeCardCount(entries, card.id, 1), base.faction, catalog))
    if (!options.length) return

    const linked = group === GROUP.LINKED ? options.filter(card => entries.some(entry => {
      const other = catalog.get(entry.cardId)!

      return other.id !== card.id && (links(card, other) || links(other, card))
    })) : []
    if (linked.length) paired = true

    const choices = linked.length ? linked : options
    const distance = (card: CardDefinition) => Math.abs(card.cost - old.cost)
    const closest = Math.min(...choices.map(distance))
    const best = choices.filter(card => distance(card) === closest)

    entries = changeCardCount(entries, best[randomIndex(rng, best.length)].id, 1)
  }

  if (group === GROUP.LINKED && !paired) return
  assert.ok(isCompleteDeck(entries, base.faction, catalog))

  return entries
}

export function trainingPool(arm: Arm): Member[] {
  const base = decks.filter(deck => deck.aiOpponent && !EXCLUDED.has(deck.id))
  const pool: Member[] = []
  const used = new Set<string>()
  const rng = { randomState: SEED }

  for (const deck of arm === ARM.BASE ? base : [...base, ...decks.filter(d => d.official && !EXCLUDED.has(d.id))]) {
    const key = composition(deck)
    if (used.has(key)) continue
    assert.ok(isCompleteDeck(deck.cards, deck.faction, catalog), deck.id)
    used.add(key)
    pool.push({ deck: teacherDeck(deck), group: GROUP.OFFICIAL })
  }
  if (arm === ARM.BASE || arm === ARM.EXPANDED) return pool

  const add = variantBuilder(pool, rng)
  while (pool.length < VARIED_SIZE) add(GROUP.VARIANT)
  if (arm === ARM.MIXED) {
    while (pool.length < MIXED_SIZE) add(pool.length % 3 ? GROUP.LINKED : GROUP.RANDOM)
  }

  return pool
}

export function replacementPool(parents: DeckDefinition[]) {
  const known = new Set(parents.flatMap(deck => deck.cards.map(entry => entry.cardId)))
  const reserved = new Set(decks.filter(deck => EXCLUDED.has(deck.id)).flatMap(deck => deck.cards.map(entry => entry.cardId)))

  return officialCards.filter(card => known.has(card.id) || !reserved.has(card.id))
}

export function reservedCompositions() {
  return new Set(decks.filter(deck => EXCLUDED.has(deck.id)).map(composition))
}

function variantBuilder(pool: Member[], rng: Random) {
  const parents = pool.map(member => member.deck)
  const used = new Set(parents.map(composition))
  const candidates = replacementPool(parents)

  return (group: Group, source?: DeckDefinition) => {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const parent = source ?? parents[randomIndex(rng, parents.length)]
      const cards = vary(rng, parent, group, candidates.filter(card => canBuildWith(card, parent.faction)))
      if (!cards) continue

      const deck = { ...parent, cards, id: 'training-' + group + '-' + pool.length, strategyId: parent.strategyId ?? parent.id }
      const key = composition(deck)
      if (used.has(key)) continue

      used.add(key)
      pool.push({ deck, group, parent: parent.id })

      return
    }
    throw new Error('Could not generate a distinct training deck for ' + (source?.id ?? group))
  }
}

export function pairedPool() {
  const pool = trainingPool(ARM.BASE)
  const add = variantBuilder(pool, { randomState: SEED })
  for (const { deck } of pool.slice()) {
    add(GROUP.VARIANT, deck)
    add(GROUP.VARIANT, deck)
  }

  return pool
}
