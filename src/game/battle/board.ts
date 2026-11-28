import { inFormation } from './auras.ts'
import { MECHANICS } from '../../constants/battleMechanics.ts'
import { gainTechnology } from './status.ts'
import { STAT } from '../../constants/battleStats.ts'
import { addStat } from './conditions.ts'
import { cardsById } from '../../data/cards/index.ts'
import { cardSubject, recordBattleEvent } from './history.ts'
import type { CardEffect } from '../cards/definition.ts'
import type { BattleCard, BattlePlayer, BattleState, PlayerIndex } from './types.ts'

export function summonCapacity(player: BattlePlayer) {
  const limit = player.project ? cardsById.get(player.project.cardId)?.project?.boardUnitLimit : undefined
  const used = player.board.filter(Boolean).length

  return Math.max(0, Math.min(player.board.length, limit ?? player.board.length) - used)
}

export function emptySlots(player: BattlePlayer) {
  if (!summonCapacity(player)) return []

  return player.board.flatMap((unit, slot) => unit === null ? [slot] : [])
}

export function placeUnit(state: BattleState, owner: PlayerIndex, slot: number, entry: BattleCard, transform?: CardEffect['summonTransform'], count = true) {
  const card = cardsById.get(entry.cardId)
  const board = state.players[owner].board

  if (card?.attack === undefined || card.health === undefined) throw new Error(`Missing unit stats for ${entry.cardId}`)
  if (board[slot] !== null) throw new Error(`Unavailable board slot ${slot} for player ${owner}`)

  const player = state.players[owner]
  const attack = transform?.baseAttack ?? card.attack
  const health = transform?.baseHealth ?? card.health
  const tags = [...new Set([...card.tags, ...(transform?.grantTags ?? [])])]

  if (count) {
    const source = state.pendingSummon?.source
    const details = source ? { source, targets: [cardSubject(owner, entry)] } : {}

    recordBattleEvent(state, owner, { kind: 'summon', cardId: card.id }, details)
    addStat(player, STAT.SUMMONS)
    player.summonedByCard[card.id] = (player.summonedByCard[card.id] ?? 0) + 1
  }
  board[slot] = {
    cardId: entry.cardId,
    instanceId: entry.instanceId,
    attack, health, maxHealth: health, tags,
    intrinsicTags: [...tags],
    ...(transform?.suppressIntrinsicAuras ? { suppressIntrinsicAuras: true } : {}),
    summonedTurn: state.turn,
    attacked: false,
  }

  const unit = board[slot]!
  const project = player.project
  const reserve = player.stats.heavyMachineArmorReserve ?? 0

  if (count && reserve && card.cost >= MECHANICS.heavyMachineCost && card.tags.includes('machine')) {
    unit.health += reserve
    unit.maxHealth += reserve
    player.stats.heavyMachineArmorReserve = 0
  }
  if (count && project && !project.completed && cardsById.get(project.cardId)?.project?.engineerHeartProject && inFormation(state, owner, unit)) {
    project.members ??= []
    if (!project.members.includes(card.id)) {
      project.members.push(card.id)
      if (project.techTurn !== state.turn) {
        gainTechnology(state, owner, project.instanceId)
        project.techTurn = state.turn
      }
    }
  }
}
