import { ADVENTURE_ACT_COUNT, ADVENTURE_HEALTH, ADVENTURE_REWARDS, OPENING_HAND_REWARD, REST_AFTER_VICTORIES, REST_REWARDS } from '../../constants/adventure.ts'
import { FACTION_ORDER } from '../../constants/factions.ts'
import { CARD_TYPES, DECK_CARD_TAGS } from '../../constants/cards.ts'
import { DECK_LIMITS } from '../../constants/decks.ts'
import { EFFECT } from '../../constants/effects.ts'
import { adventureStartingCards } from '../../data/adventure/starting-decks/index.ts'
import { cards, cardsById } from '../../data/cards/index.ts'
import { heroes } from '../../data/heroes/index.ts'
import { NONZERO_SEED, randomIndex, shuffle } from '../battle/random.ts'
import type { BattleState } from '../battle/types.ts'
import type { CardDefinition, CardEffect } from '../cards/definition.ts'
import type { DeckCardEntry } from '../decks/definition.ts'
import { canBuildWith, changeCardCount } from '../decks/rules.ts'

type RestReward = typeof REST_REWARDS[number]
type AfterCards = 'battle' | 'rest' | 'betweenActs' | 'ended'
type RewardStep =
  | { kind: 'lead'; options: string[] }
  | { kind: 'cards'; options: string[]; next: AfterCards }
  | { kind: 'remove' | 'unique'; options: string[] }
  | { kind: 'rest'; options: RestReward[] }
  | { kind: 'faction'; options: string[] }
  | { kind: 'battle' | 'betweenActs' | 'ended' }

export interface AdventureRewards {
  heroId: string
  faction: string
  act: number
  battlesWonThisAct: number
  maxHealth: number
  healthCap: number
  openingHandBonus: number
  cards: DeckCardEntry[]
  randomState: number
  step: RewardStep
}

function searchesForNamedUnique(effect: CardEffect): boolean {
  if (effect.type === EFFECT.SEARCH_CARD) {
    const namedTargets = [effect.cardId, effect.filter?.cardId, ...(effect.cardIds ?? [])]

    return namedTargets.some(id => id !== undefined && cardsById.get(id)?.tags.includes(DECK_CARD_TAGS.UNIQUE))
  }

  const branches = [...(effect.options ?? []), ...(effect.branches ?? [])]

  return branches.some(branch => branch.effects.some(searchesForNamedUnique))
}

export const adventureRewardCards: readonly CardDefinition[] = cards.filter(card =>
  card.collectible !== false && !card.effects.some(searchesForNamedUnique))

function drawCardOffer(shuffled: CardDefinition[], random: { randomState: number }, ownedProjects: number) {
  const unique = shuffled.filter(card => card.tags.includes(DECK_CARD_TAGS.UNIQUE))
  const ordinary = shuffled.filter(card => !card.tags.includes(DECK_CARD_TAGS.UNIQUE))
  const offered: CardDefinition[] = []
  let projects = ownedProjects

  function take(pool: CardDefinition[]) {
    while (pool.length) {
      const card = pool.pop()!

      if (card.type === CARD_TYPES.PROJECT) {
        if (projects >= DECK_LIMITS.project) continue
        projects++
      }
      offered.push(card)

      return true
    }

    return false
  }

  take(unique)
  while (offered.length < ADVENTURE_REWARDS.cards.offer) {
    const extraUnique = unique.length > 0 && randomIndex(random, 100) < ADVENTURE_REWARDS.cards.extraUniquePercent

    if (extraUnique && take(unique)) continue
    if (!take(ordinary) && !take(unique)) break
  }

  return offered
}

function rewardPool(state: AdventureRewards, kind: 'lead' | 'cards' | 'unique', faction?: string) {
  const counts = new Map(state.cards.map(row => [row.cardId, row.count]))
  const projectCount = state.cards.reduce((sum, row) =>
    sum + (cardsById.get(row.cardId)?.type === CARD_TYPES.PROJECT ? row.count : 0), 0)
  const pool = adventureRewardCards.filter(card => {
    if (!canBuildWith(card, faction ?? state.faction) || (faction !== undefined && card.faction !== faction)) return false
    if (card.tags.includes(DECK_CARD_TAGS.LEAD) !== (kind === 'lead')) return false
    if (kind === 'unique' && !card.tags.includes(DECK_CARD_TAGS.UNIQUE)) return false
    if (card.tags.includes(DECK_CARD_TAGS.UNIQUE) && (counts.get(card.id) ?? 0) >= DECK_LIMITS.unique) return false
    if (card.type === CARD_TYPES.PROJECT && projectCount >= DECK_LIMITS.project) return false

    return !card.conditions?.some(condition => condition.type === 'projectStarted' && condition.side === 'friendly'
      && condition.cardId && !counts.has(condition.cardId))
  })

  return { pool, projectCount }
}

function makeOffer(state: AdventureRewards, kind: 'lead' | 'cards' | 'unique', nextStep: AfterCards = 'battle', faction?: string): AdventureRewards {
  const { pool, projectCount } = rewardPool(state, kind, faction)
  const next = { ...state }
  const limit = ADVENTURE_REWARDS[kind].offer

  shuffle(next, pool)

  const offered = kind === 'cards' ? drawCardOffer(pool, next, projectCount) : pool.slice(0, limit)

  if (offered.length !== limit) throw new Error(`Need ${limit} eligible ${kind} rewards for ${state.heroId}, act ${state.act}; found ${offered.length}`)
  shuffle(next, offered)

  const options = offered.map(card => card.id)

  next.step = kind === 'cards' ? { kind, options, next: nextStep } : { kind, options }

  return next
}

export function startAdventureRewards(heroId: string, seed = crypto.getRandomValues(new Uint32Array(1))[0]): AdventureRewards {
  const hero = heroes.find(entry => entry.id === heroId)

  if (!hero) throw new Error(`Unknown adventure hero: ${heroId}`)
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new RangeError('Invalid adventure reward seed')

  return makeOffer({
    heroId, faction: hero.faction, cards: adventureStartingCards(heroId),
    maxHealth: ADVENTURE_HEALTH.starting, healthCap: ADVENTURE_HEALTH.cap, openingHandBonus: 0,
    act: 1, battlesWonThisAct: 0, randomState: seed || NONZERO_SEED, step: { kind: 'betweenActs' },
  }, 'lead')
}

export function chooseAdventureReward(state: AdventureRewards, selected: readonly string[]): AdventureRewards {
  const { step } = state

  if (step.kind !== 'lead' && step.kind !== 'cards' && step.kind !== 'remove' && step.kind !== 'unique') {
    throw new Error('No adventure card selection is pending')
  }
  if (selected.length !== ADVENTURE_REWARDS[step.kind].pick) throw new Error('Invalid adventure reward selection')

  const remaining = [...step.options]
  const delta = step.kind === 'remove' ? -1 : 1
  let cards = state.cards

  for (const id of selected) {
    const index = remaining.indexOf(id)

    if (index < 0) throw new Error('Invalid adventure reward selection')
    remaining.splice(index, 1)
    cards = changeCardCount(cards, id, delta)
  }

  if (step.kind === 'lead') return makeOffer({ ...state, cards }, 'cards')

  const next = step.kind === 'cards' ? step.next : 'battle'

  if (next === 'rest') {
    const hasUniqueOffer = rewardPool({ ...state, cards }, 'unique').pool.length >= ADVENTURE_REWARDS.unique.offer
    const options = REST_REWARDS.filter(option => option !== 'unique' || hasUniqueOffer)

    return { ...state, cards, step: { kind: 'rest', options } }
  }

  return { ...state, cards, step: { kind: next } }
}

export function chooseRestReward(state: AdventureRewards, reward: RestReward): AdventureRewards {
  if (state.step.kind !== 'rest' || !state.step.options.includes(reward)) throw new Error('Invalid adventure rest reward')

  if (reward === 'health') {
    const maxHealth = state.maxHealth + ADVENTURE_HEALTH.bonus
    const healthCap = state.healthCap + ADVENTURE_HEALTH.bonus

    return { ...state, maxHealth, healthCap, step: { kind: 'battle' } }
  }
  if (reward === 'foreign') {
    const options = FACTION_ORDER.filter(faction => faction !== state.faction)

    return { ...state, step: { kind: 'faction', options } }
  }
  if (reward === 'openingHand') {
    const openingHandBonus = state.openingHandBonus + OPENING_HAND_REWARD

    return { ...state, openingHandBonus, step: { kind: 'battle' } }
  }
  if (reward === 'remove') {
    const next = { ...state }
    const copies = state.cards.flatMap(row => Array<string>(row.count).fill(row.cardId))

    shuffle(next, copies)
    next.step = { kind: 'remove', options: copies.slice(0, ADVENTURE_REWARDS.remove.offer) }

    return next
  }

  return makeOffer(state, reward)
}

export function chooseRewardFaction(state: AdventureRewards, faction: string): AdventureRewards {
  if (state.step.kind !== 'faction' || !state.step.options.includes(faction)) throw new Error('Invalid adventure reward faction')

  return makeOffer(state, 'cards', 'battle', faction)
}

export function finishAdventureBattle(state: AdventureRewards, result: BattleState['result'], afterBoss = false): AdventureRewards {
  if (state.step.kind !== 'battle' || !result) throw new Error('Expected a completed adventure battle')
  if (result.winner !== 0) return { ...state, step: { kind: 'ended' } }

  const battlesWonThisAct = state.battlesWonThisAct + 1
  const maxHealth = Math.min(state.maxHealth + ADVENTURE_HEALTH.perVictory, state.healthCap)
  let next: AfterCards = 'battle'

  if (afterBoss) next = state.act === ADVENTURE_ACT_COUNT ? 'ended' : 'betweenActs'
  else if (battlesWonThisAct === REST_AFTER_VICTORIES) next = 'rest'

  return makeOffer({ ...state, battlesWonThisAct, maxHealth }, 'cards', next)
}

export function startNextAdventureAct(state: AdventureRewards): AdventureRewards {
  if (state.step.kind !== 'betweenActs') throw new Error('Finish the boss reward before starting the next act')

  return makeOffer({ ...state, act: state.act + 1, battlesWonThisAct: 0 }, 'lead')
}
