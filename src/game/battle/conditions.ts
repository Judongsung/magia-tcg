import { STAT } from '../../constants/battleStats.ts'
import { cardsById } from '../../data/cards/index.ts'
import { heroes } from '../../data/heroes/index.ts'
import type { CardCondition, CardDefinition, CardFilter } from '../cards/definition.ts'
import { effectOwner } from './effects/targets.ts'
import type { BattlePlayer, BattleState, BattleUnit, PlayerIndex } from './types.ts'

export function addStat(player: BattlePlayer, stat: string, amount = 1) {
  player.stats[stat] = (player.stats[stat] ?? 0) + amount
}

export function statValue(player: BattlePlayer, stat: string, cardId?: string) {
  if (stat === STAT.REPAIRS) return player.repairsPerformed
  if (stat === STAT.SUMMONS && cardId) return player.summonedByCard[cardId] ?? 0

  return player.stats[stat] ?? 0
}

export function matchesCard(card: CardDefinition, filter: CardFilter = {}) {
  return (!filter.cardId || filter.cardId === card.id)
    && filter.excludeCardId !== card.id && (!filter.faction || filter.faction === card.faction)
    && (!filter.type || filter.type === card.type) && (!filter.tag || card.tags.includes(filter.tag))
    && (!filter.excludeTag || !card.tags.includes(filter.excludeTag))
    && (filter.collectible === undefined || filter.collectible === (card.collectible !== false))
    && (filter.maxCost === undefined || card.cost <= filter.maxCost)
}

export function matchesUnit(unit: BattleUnit, filter: CardFilter = {}) {
  const card = cardsById.get(unit.cardId)!

  return (!filter.cardId || filter.cardId === unit.cardId)
    && (!filter.tag || unit.tags.includes(filter.tag))
    && (filter.maxCost === undefined || card.cost <= filter.maxCost)
    && (filter.damaged === undefined || filter.damaged === (unit.health < unit.maxHealth))
    && (filter.equipped === undefined || filter.equipped === Boolean(unit.equipment?.length))
    && (filter.connected === undefined || filter.connected === Boolean(unit.links?.length))
    && (!filter.status || Boolean(unit.statuses?.[filter.status]?.stacks))
}

export function conditionsMet(state: BattleState, owner: PlayerIndex, conditions: CardCondition[] = []) {
  return conditions.every(condition => {
    const player = state.players[effectOwner(owner, condition.side)]
    let value: number

    switch (condition.type) {
      case 'unitCount':
        value = player.board.filter(unit => unit && matchesUnit(unit, condition.filter)).length
        break
      case 'handCard':
        value = player.hand.filter(entry => matchesCard(cardsById.get(entry.cardId)!, condition.filter)).length
        break
      case 'heroStatus':
        value = player.statuses[condition.status!]?.stacks ?? 0
        break
      case 'gameStat':
        value = statValue(player, condition.stat!, condition.cardId)
        break
      case 'projectStarted':
        value = Number(player.project?.cardId === condition.cardId)
        break
      case 'playerFaction':
        value = Number(heroes.find(hero => hero.id === player.heroId)?.faction === condition.faction)
        break
      default:
        throw new Error(`Unknown battle condition '${condition.type}'`)
    }

    const matches = value >= (condition.min ?? 1) && (condition.max === undefined || value <= condition.max)

    return condition.not ? !matches : matches
  })
}
