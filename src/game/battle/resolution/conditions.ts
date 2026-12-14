import { inFormation } from '../board/positions.ts'
import { effectOwner } from '../players.ts'
import { CONDITION, DEFAULT_CONDITION_MINIMUM } from '../../../constants/cards/effects.ts'
import { STAT } from '../../../constants/battle/stats.ts'
import { battleCards } from '../cards/cardCatalog.ts'
import { findHero } from '../../heroes/registry.ts'
import type { CardCondition, CardDefinition, CardFilter } from '../../cards/definition.ts'
import type { BattlePlayer, BattleState, BattleUnit, PlayerIndex } from '../types.ts'

export function addStat(player: BattlePlayer, stat: string, amount = 1) {
  player.stats[stat] = (player.stats[stat] ?? 0) + amount
}

export function statValue(player: BattlePlayer, stat: string, cardId?: string) {
  if (stat === STAT.ARMOR_RESERVE) return player.armorReserve?.reduce((sum, entry) => sum + entry.health, 0) ?? 0
  if (stat === STAT.HERO_MISSING_HEALTH) return player.maxHealth - player.health
  if (stat === STAT.REPAIRS) return player.repairsPerformed
  if (stat === STAT.SUMMONS && cardId) return player.summonedByCard[cardId] ?? 0

  return player.stats[stat] ?? 0
}

function matchesCost(cost: number, { minCost, maxCost }: CardFilter) {
  return (minCost === undefined || cost >= minCost) && (maxCost === undefined || cost <= maxCost)
}

export function matchesCard(card: CardDefinition, filter: CardFilter = {}, cost = card.cost) {
  return (!filter.cardId || filter.cardId === card.id)
    && filter.excludeCardId !== card.id && (!filter.faction || filter.faction === card.faction)
    && (!filter.type || filter.type === card.type) && (!filter.tag || card.tags.includes(filter.tag))
    && (!filter.excludeTag || !card.tags.includes(filter.excludeTag))
    && (filter.collectible === undefined || filter.collectible === (card.collectible !== false))
    && matchesCost(cost, filter)
}

export function matchesUnit(state: BattleState, unit: BattleUnit, filter: CardFilter = {}) {
  if (filter.inFormation !== undefined) {
    const owner = state.players[0].board.includes(unit) ? 0 : 1

    if (inFormation(state, owner, unit) !== filter.inFormation) return false
  }
  return (!filter.cardId || filter.cardId === unit.cardId)
    && (!filter.tag || unit.tags.includes(filter.tag))
    && ((filter.minCost === undefined && filter.maxCost === undefined) || matchesCost(battleCards(state).get(unit.cardId)!.cost, filter))
    && (filter.damaged === undefined || filter.damaged === (unit.health < unit.maxHealth))
    && (filter.equipped === undefined || filter.equipped === Boolean(unit.equipment?.length))
    && (filter.connected === undefined || filter.connected === Boolean(unit.links?.length))
    && (!filter.status || Boolean(unit.statuses?.[filter.status]?.stacks))
}

type ConditionReader = (player: BattlePlayer, condition: CardCondition, state: BattleState) => number

const CONDITION_READERS = {
  [CONDITION.UNIT_COUNT]: (player, condition, state) => player.board.filter(unit => unit && matchesUnit(state, unit, condition.filter)).length,
  [CONDITION.HAND_CARD]: (player, condition, state) => player.hand.filter(entry => matchesCard(battleCards(state).get(entry.cardId)!, condition.filter)).length,
  [CONDITION.HERO_STATUS]: (player, condition) => player.statuses[condition.status!]?.stacks ?? 0,
  [CONDITION.GAME_STAT]: (player, condition) => statValue(player, condition.stat!, condition.cardId),
  [CONDITION.PROJECT_STARTED]: (player, condition) => Number(player.project?.cardId === condition.cardId),
  [CONDITION.PLAYER_FACTION]: (player, condition) => Number(findHero(player.heroId)?.faction === condition.faction),
} satisfies Record<(typeof CONDITION)[keyof typeof CONDITION], ConditionReader>

export function conditionValue(state: BattleState, player: BattlePlayer, condition: CardCondition) {
  if (!Object.hasOwn(CONDITION_READERS, condition.type)) throw new Error(`Unknown battle condition '${condition.type}'`)

  const read = CONDITION_READERS[condition.type as keyof typeof CONDITION_READERS]

  return read(player, condition, state)
}

export function conditionsMet(state: BattleState, owner: PlayerIndex, conditions: CardCondition[] = []) {
  return conditions.every(condition => {
    const player = state.players[effectOwner(owner, condition.side)]
    const value = conditionValue(state, player, condition)
    const matches = value >= (condition.min ?? DEFAULT_CONDITION_MINIMUM) && (condition.max === undefined || value <= condition.max)

    return condition.not ? !matches : matches
  })
}
