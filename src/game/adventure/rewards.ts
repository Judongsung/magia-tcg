import {
  ADVENTURE_ACT_COUNT,
  ADVENTURE_FIRST_ACT,
  ADVENTURE_HEALTH,
  ADVENTURE_REWARDS,
  ENCOUNTER_STAGE,
  OPENING_HAND_REWARD,
  REST_AFTER_VICTORIES,
  REST_REWARDS,
  ADVENTURE_STEP as STEP,
  REST_REWARD,
} from '../../constants/adventure.ts'
import { FACTION_ORDER } from '../../constants/factions.ts'
import { CARD_TYPES, DECK_CARD_TAGS } from '../../constants/cards/definition.ts'
import { DECK_LIMITS, DECK_ISSUES } from '../../constants/decks.ts'
import { EFFECT, EFFECT_SIDE, CONDITION } from '../../constants/cards/effects.ts'
import { adventureStartingCards } from '../../catalog/adventure/starting-decks/index.ts'
import { officialCards } from '../../catalog/cards/index.ts'
import { cardsById } from '../cards/registry.ts'
import { findHero } from '../heroes/registry.ts'
import { NONZERO_SEED, randomIndex, shuffle, randomSeed, isValidSeed } from '../battle/random.ts'
import type { BattleResult } from '../battle/types.ts'
import type { CardDefinition, CardEffect } from '../cards/definition.ts'
import type { DeckCardEntry } from '../decks/definition.ts'
import type { EncounterStage } from '../decks/opponentRoles.ts'
import { canBuildWith, changeCardCount } from '../decks/rules.ts'
import { limitRestOffer } from './restOffer.ts'

export type RestReward = typeof REST_REWARDS[number]
type OfferedReward = typeof STEP.LEAD | typeof STEP.CARDS | typeof STEP.UNIQUE
type AfterCards = typeof STEP.BATTLE | typeof STEP.REST | typeof STEP.BETWEEN_ACTS | typeof STEP.ENDED
type OfferOptions = { nextStep?: AfterCards; faction?: string; stage?: EncounterStage }
type RewardStep =
  | { kind: typeof STEP.LEAD; options: string[] }
  | { kind: typeof STEP.CARDS; options: string[]; next: AfterCards }
  | { kind: typeof STEP.REMOVE | typeof STEP.UNIQUE; options: string[] }
  | { kind: typeof STEP.REST; options: RestReward[] }
  | { kind: typeof STEP.BATTLE | typeof STEP.BETWEEN_ACTS | typeof STEP.ENDED }

export interface AdventureRewards {
  heroId: string
  faction: string
  act: number
  battlesWonThisAct: number
  maxHealth: number
  healthCap: number
  openingHandBonus: number
  cards: DeckCardEntry[]
  seed: number
  randomState: number
  step: RewardStep
}

export function isCardRewardStep(step: RewardStep): step is Extract<RewardStep, { kind: keyof typeof ADVENTURE_REWARDS }> {
  return Object.hasOwn(ADVENTURE_REWARDS, step.kind)
}

function searchesForNamedUnique(effect: CardEffect): boolean {
  if (effect.type === EFFECT.SEARCH_CARD) {
    const namedTargets = [effect.cardId, effect.filter?.cardId, ...(effect.cardIds ?? [])]

    return namedTargets.some(id => id !== undefined && cardsById.get(id)?.tags.includes(DECK_CARD_TAGS.UNIQUE))
  }

  const branches = [...(effect.options ?? []), ...(effect.branches ?? [])]

  return Boolean(effect.effects?.some(searchesForNamedUnique)) || branches.some(branch => branch.effects.some(searchesForNamedUnique))
}

export const adventureRewardCards: readonly CardDefinition[] = officialCards.filter(card =>
  card.collectible !== false && !card.effects.some(searchesForNamedUnique))

function drawCardOffer(shuffled: CardDefinition[], random: { randomState: number }, ownedProjects: number, stage?: EncounterStage) {
  const settings = ADVENTURE_REWARDS[STEP.CARDS]
  const extraUniquePercent = stage === ENCOUNTER_STAGE.ELITE ? settings.ELITE_EXTRA_UNIQUE_PERCENT : settings.EXTRA_UNIQUE_PERCENT
  const unique = shuffled.filter(card => card.tags.includes(DECK_CARD_TAGS.UNIQUE))
  const ordinary = shuffled.filter(card => !card.tags.includes(DECK_CARD_TAGS.UNIQUE))
  const offered: CardDefinition[] = []
  let projects = ownedProjects

  function take(pool: CardDefinition[]) {
    while (pool.length) {
      const card = pool.pop()!

      if (card.type === CARD_TYPES.PROJECT) {
        if (projects >= DECK_LIMITS[DECK_ISSUES.PROJECT]) continue
        projects++
      }
      offered.push(card)

      return true
    }

    return false
  }

  take(unique)
  while (offered.length < settings.OFFER) {
    const extraUnique = unique.length > 0 && randomIndex(random, 100) < extraUniquePercent

    if (extraUnique && take(unique)) continue
    if (!take(ordinary) && !take(unique)) break
  }

  return offered
}

function rewardPool(state: AdventureRewards, kind: OfferedReward, faction?: string) {
  const counts = new Map(state.cards.map(row => [row.cardId, row.count]))
  const projectCount = state.cards.reduce((sum, row) =>
    sum + (cardsById.get(row.cardId)?.type === CARD_TYPES.PROJECT ? row.count : 0), 0)
  const pool = adventureRewardCards.filter(card => {
    if (!canBuildWith(card, faction ?? state.faction) || (faction !== undefined && card.faction !== faction)) return false
    if (card.tags.includes(DECK_CARD_TAGS.LEAD) !== (kind === STEP.LEAD)) return false
    if (kind === STEP.UNIQUE && !card.tags.includes(DECK_CARD_TAGS.UNIQUE)) return false
    if (card.tags.includes(DECK_CARD_TAGS.UNIQUE) && (counts.get(card.id) ?? 0) >= DECK_LIMITS[DECK_ISSUES.UNIQUE]) return false
    if (card.type === CARD_TYPES.PROJECT && projectCount >= DECK_LIMITS[DECK_ISSUES.PROJECT]) return false

    return !card.conditions?.some(condition => condition.type === CONDITION.PROJECT_STARTED && condition.side === EFFECT_SIDE.FRIENDLY
      && condition.cardId && !counts.has(condition.cardId))
  })

  return { pool, projectCount }
}

function makeOffer(state: AdventureRewards, kind: OfferedReward,
  { nextStep = STEP.BATTLE, faction, stage }: OfferOptions = {},
): AdventureRewards {
  const { pool, projectCount } = rewardPool(state, kind, faction)
  const next = { ...state }
  const limit = ADVENTURE_REWARDS[kind].OFFER

  shuffle(next, pool)

  const offered = kind === STEP.CARDS ? drawCardOffer(pool, next, projectCount, stage) : pool.slice(0, limit)

  if (offered.length !== limit) throw new Error(`Need ${limit} eligible ${kind} rewards for ${state.heroId}, act ${state.act}; found ${offered.length}`)
  shuffle(next, offered)

  const options = offered.map(card => card.id)

  next.step = kind === STEP.CARDS ? { kind, options, next: nextStep } : { kind, options }

  return next
}

export function startAdventureRewards(heroId: string, seed = randomSeed()): AdventureRewards {
  const hero = findHero(heroId)

  if (!hero || hero.opponentOnly) throw new Error(`Unavailable adventure hero: ${heroId}`)
  if (!isValidSeed(seed)) throw new RangeError('Invalid adventure reward seed')

  return makeOffer({
    heroId, faction: hero.faction, cards: adventureStartingCards(heroId),
    maxHealth: ADVENTURE_HEALTH.STARTING, healthCap: ADVENTURE_HEALTH.CAP, openingHandBonus: 0,
    act: ADVENTURE_FIRST_ACT, battlesWonThisAct: 0, seed, randomState: seed || NONZERO_SEED, step: { kind: STEP.BETWEEN_ACTS },
  }, STEP.LEAD)
}

export function chooseAdventureReward(state: AdventureRewards, selected: readonly string[]): AdventureRewards {
  const { step } = state

  if (!isCardRewardStep(step)) {
    throw new Error('No adventure card selection is pending')
  }
  if (selected.length > ADVENTURE_REWARDS[step.kind].MAX_PICKS) throw new Error('Invalid adventure reward selection')

  const remaining = [...step.options]
  const delta = step.kind === STEP.REMOVE ? -1 : 1
  let cards = state.cards

  for (const id of selected) {
    const index = remaining.indexOf(id)

    if (index < 0) throw new Error('Invalid adventure reward selection')
    remaining.splice(index, 1)
    cards = changeCardCount(cards, id, delta)
  }

  if (step.kind === STEP.LEAD) return makeOffer({ ...state, cards }, STEP.CARDS)

  const next = step.kind === STEP.CARDS ? step.next : STEP.BATTLE

  if (next === STEP.REST) {
    const hasUniqueOffer = rewardPool({ ...state, cards }, STEP.UNIQUE).pool.length >= ADVENTURE_REWARDS[STEP.UNIQUE].OFFER
    const options = REST_REWARDS.filter(option => option !== REST_REWARD.UNIQUE || hasUniqueOffer)

    return limitRestOffer({ ...state, cards, step: { kind: STEP.REST, options } })
  }

  return { ...state, cards, step: { kind: next } }
}

const REST_REWARD_HANDLERS: Record<RestReward, (state: AdventureRewards) => AdventureRewards> = {
  [REST_REWARD.HEALTH](state) {
    const maxHealth = state.maxHealth + ADVENTURE_HEALTH.BONUS
    const healthCap = state.healthCap + ADVENTURE_HEALTH.BONUS

    return { ...state, maxHealth, healthCap, step: { kind: STEP.BATTLE } }
  },
  [REST_REWARD.FOREIGN](state) {
    const factions = FACTION_ORDER.filter(faction => faction !== state.faction)
    const next = { ...state }
    const faction = factions[randomIndex(next, factions.length)]

    return makeOffer(next, STEP.CARDS, { faction })
  },
  [REST_REWARD.OPENING_HAND](state) {
    const openingHandBonus = state.openingHandBonus + OPENING_HAND_REWARD

    return { ...state, openingHandBonus, step: { kind: STEP.BATTLE } }
  },
  [REST_REWARD.REMOVE](state) {
    const next = { ...state }
    const copies = state.cards.flatMap(row => Array<string>(row.count).fill(row.cardId))

    shuffle(next, copies)
    next.step = { kind: STEP.REMOVE, options: copies.slice(0, ADVENTURE_REWARDS[STEP.REMOVE].OFFER) }

    return next
  },
  [REST_REWARD.CARDS]: state => makeOffer(state, STEP.CARDS),
  [REST_REWARD.UNIQUE]: state => makeOffer(state, STEP.UNIQUE),
}

export function chooseRestReward(state: AdventureRewards, reward: RestReward): AdventureRewards {
  if (state.step.kind !== STEP.REST || !state.step.options.includes(reward)) throw new Error('Invalid adventure rest reward')

  return REST_REWARD_HANDLERS[reward](state)
}

export function finishAdventureBattle(state: AdventureRewards, result: BattleResult | null, stage: EncounterStage): AdventureRewards {
  if (state.step.kind !== STEP.BATTLE || !result) throw new Error('Expected a completed adventure battle')
  if (result.winner !== 0) return { ...state, step: { kind: STEP.ENDED } }

  const battlesWonThisAct = state.battlesWonThisAct + 1
  const maxHealth = Math.min(state.maxHealth + ADVENTURE_HEALTH.PER_VICTORY, state.healthCap)
  let next: AfterCards = STEP.BATTLE

  if (stage === ENCOUNTER_STAGE.BOSS) next = state.act === ADVENTURE_ACT_COUNT ? STEP.ENDED : STEP.BETWEEN_ACTS
  else if (battlesWonThisAct === REST_AFTER_VICTORIES) next = STEP.REST

  return makeOffer({ ...state, battlesWonThisAct, maxHealth }, STEP.CARDS, { nextStep: next, stage })
}

export function startNextAdventureAct(state: AdventureRewards): AdventureRewards {
  if (state.step.kind !== STEP.BETWEEN_ACTS) throw new Error('Finish the boss reward before starting the next act')

  return makeOffer({ ...state, act: state.act + 1, battlesWonThisAct: 0 }, STEP.LEAD)
}
