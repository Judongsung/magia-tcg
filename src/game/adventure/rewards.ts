import { ADVENTURE_ACT_COUNT, ADVENTURE_REWARDS } from '../../constants/adventure.ts'
import { CARD_TYPES, DECK_CARD_TAGS } from '../../constants/cards.ts'
import { DECK_LIMITS } from '../../constants/decks.ts'
import { adventureStartingCards } from '../../data/adventure/starting-decks/index.ts'
import { cards, cardsById } from '../../data/cards/index.ts'
import { heroes } from '../../data/heroes/index.ts'
import { NONZERO_SEED, randomIndex, shuffle } from '../battle/random.ts'
import type { BattleState } from '../battle/types.ts'
import type { CardDefinition } from '../cards/definition.ts'
import type { DeckCardEntry } from '../decks/definition.ts'
import { canBuildWith, changeCardCount } from '../decks/rules.ts'

type RewardStep =
  | { kind: 'lead'; options: string[] }
  | { kind: 'cards'; options: string[]; afterBoss: boolean }
  | { kind: 'battle' | 'betweenActs' | 'ended' }

export interface AdventureRewards {
  heroId: string
  faction: string
  act: number
  cards: DeckCardEntry[]
  randomState: number
  step: RewardStep
}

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

function makeOffer(state: AdventureRewards, kind: 'lead' | 'cards', afterBoss = false): AdventureRewards {
  const counts = new Map(state.cards.map(row => [row.cardId, row.count]))
  const projectCount = state.cards.reduce((sum, row) =>
    sum + (cardsById.get(row.cardId)?.type === CARD_TYPES.PROJECT ? row.count : 0), 0)
  const pool = cards.filter(card => {
    if (!canBuildWith(card, state.faction) || card.tags.includes(DECK_CARD_TAGS.LEAD) !== (kind === 'lead')) return false
    if (card.tags.includes(DECK_CARD_TAGS.UNIQUE) && (counts.get(card.id) ?? 0) >= DECK_LIMITS.unique) return false
    if (card.type === CARD_TYPES.PROJECT && projectCount >= DECK_LIMITS.project) return false

    return !card.conditions?.some(condition => condition.type === 'projectStarted' && condition.side === 'friendly'
      && condition.cardId && !counts.has(condition.cardId))
  })
  const next = { ...state }
  const limit = ADVENTURE_REWARDS[kind].offer

  shuffle(next, pool)

  const offered = kind === 'lead' ? pool.slice(0, limit) : drawCardOffer(pool, next, projectCount)

  if (offered.length !== limit) throw new Error(`Need ${limit} eligible ${kind} rewards for ${state.heroId}, act ${state.act}; found ${offered.length}`)
  shuffle(next, offered)

  const options = offered.map(card => card.id)

  next.step = kind === 'lead' ? { kind, options } : { kind, options, afterBoss }

  return next
}

export function startAdventureRewards(heroId: string, seed = crypto.getRandomValues(new Uint32Array(1))[0]): AdventureRewards {
  const hero = heroes.find(entry => entry.id === heroId)

  if (!hero) throw new Error(`Unknown adventure hero: ${heroId}`)
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new RangeError('Invalid adventure reward seed')

  return makeOffer({
    heroId, faction: hero.faction, cards: adventureStartingCards(heroId),
    act: 1, randomState: seed || NONZERO_SEED, step: { kind: 'betweenActs' },
  }, 'lead')
}

export function chooseAdventureReward(state: AdventureRewards, selected: readonly string[]): AdventureRewards {
  const { step } = state

  if (step.kind !== 'lead' && step.kind !== 'cards') throw new Error('No adventure reward is pending')
  if (selected.length !== ADVENTURE_REWARDS[step.kind].pick || new Set(selected).size !== selected.length
    || !selected.every(id => step.options.includes(id))) throw new Error('Invalid adventure reward selection')

  const cards = selected.reduce((entries, id) => changeCardCount(entries, id, 1), state.cards)

  if (step.kind === 'lead') return makeOffer({ ...state, cards }, 'cards')

  if (!step.afterBoss) return { ...state, cards, step: { kind: 'battle' } }

  return { ...state, cards, step: { kind: state.act === ADVENTURE_ACT_COUNT ? 'ended' : 'betweenActs' } }
}

export function finishAdventureBattle(state: AdventureRewards, result: BattleState['result'], afterBoss = false): AdventureRewards {
  if (state.step.kind !== 'battle' || !result) throw new Error('Expected a completed adventure battle')
  if (result.winner !== 0) return { ...state, step: { kind: 'ended' } }

  return makeOffer(state, 'cards', afterBoss)
}

export function startNextAdventureAct(state: AdventureRewards): AdventureRewards {
  if (state.step.kind !== 'betweenActs') throw new Error('Finish the boss reward before starting the next act')

  return makeOffer({ ...state, act: state.act + 1 }, 'lead')
}
