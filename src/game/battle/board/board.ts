import { inFormation } from './positions.ts'
import { CARD_TAG } from '../../../constants/cards/definition.ts'
import { initialConcealment } from './concealment.ts'
import { activateAbilities } from '../hooks.ts'
import { BATTLE_EVENT } from '../../../constants/battle/events.ts'
import { MECHANICS } from '../../../constants/battle/mechanics.ts'
import { gainTechnology } from './status.ts'
import { STAT } from '../../../constants/battle/stats.ts'
import { addStat } from '../resolution/conditions.ts'
import { battleCards } from '../cardCatalog.ts'
import { cardSubject, recordBattleEvent } from '../history.ts'
import { baseUnitStats, type CardDefinition, type SummonTransform } from '../../cards/definition.ts'
import type { BattleCard, BattlePlayer, BattleState, BattleUnit, PendingSummon, PlayerIndex } from '../types.ts'

const WHOLE_BOARD_ANCHOR = 0

export function usesWholeBoard(card: Pick<CardDefinition, 'tags'>) {
  return card.tags.includes(CARD_TAG.IRON_MOUNTAIN)
}

export function canLeaveBoardByEffect(unit: BattleUnit) {
  return !unit.tags.includes(CARD_TAG.IRON_MOUNTAIN)
}

export function unitAtSlot(board: BattlePlayer['board'], slot: number) {
  if (slot < 0 || slot >= board.length) return null

  const anchor = board[WHOLE_BOARD_ANCHOR]

  return anchor?.occupiesWholeBoard ? anchor : board[slot]
}

export function summonCapacity(state: BattleState, player: BattlePlayer) {
  if (player.board[WHOLE_BOARD_ANCHOR]?.occupiesWholeBoard) return 0

  const limit = player.project ? battleCards(state).get(player.project.cardId)?.project?.boardUnitLimit : undefined
  const used = player.board.filter(Boolean).length

  return Math.max(0, Math.min(player.board.length, limit ?? player.board.length) - used)
}

export function emptySlots(state: BattleState, player: BattlePlayer) {
  if (!summonCapacity(state, player)) return []

  return player.board.flatMap((unit, slot) => unit === null ? [slot] : [])
}

export function unitPlacementSlots(state: BattleState, player: BattlePlayer, card: Pick<CardDefinition, 'tags'>, open = emptySlots(state, player)) {
  if (!usesWholeBoard(card)) return open

  return open.length === player.board.length ? [WHOLE_BOARD_ANCHOR] : []
}

export function pendingSummonSlots(state: BattleState, player: BattlePlayer, pending: PendingSummon) {
  if (pending.replace) return player.board.flatMap((unit, slot) =>
    unit && unit.cardId !== pending.cardId && canLeaveBoardByEffect(unit) ? [slot] : [])

  return unitPlacementSlots(state, player, battleCards(state).get(pending.cardId)!)
}

export function enterBoard(state: BattleState, owner: PlayerIndex, slot: number, unit: BattleUnit) {
  const player = state.players[owner]
  const card = battleCards(state).get(unit.cardId)!

  if (!unitPlacementSlots(state, player, card).includes(slot)) throw new Error(`Unavailable board slot ${slot} for player ${owner}`)

  Object.assign(unit, initialConcealment(card))
  // Keep a single unit in the row so combat and effects enumerate it once.
  if (usesWholeBoard(card)) unit.occupiesWholeBoard = true
  player.board[slot] = unit
  activateAbilities(state, owner, slot, unit)
}

export function placeUnit(state: BattleState, owner: PlayerIndex, slot: number, entry: BattleCard, transform?: SummonTransform, count = true) {
  const card = battleCards(state).get(entry.cardId)

  if (!card) throw new Error(`Missing unit stats for ${entry.cardId}`)

  const player = state.players[owner]
  const { attack, health } = baseUnitStats(card, transform, entry.statBonus)
  const tags = [...new Set([...card.tags, ...(transform?.grantTags ?? [])])]

  const unit: BattleUnit = {
    cardId: entry.cardId,
    instanceId: entry.instanceId,
    attack, health, maxHealth: health, tags,
    intrinsicTags: [...tags],
    ...(transform?.suppressIntrinsicAuras ? { suppressIntrinsicAuras: true } : {}),
    summonedTurn: state.turn,
    attacked: false,
  }

  const project = player.project
  const reserve = player.stats[STAT.ARMOR_RESERVE] ?? 0

  enterBoard(state, owner, slot, unit)
  if (count) {
    const source = state.pendingSummon?.source
    const subject = cardSubject(owner, unit)
    const details = source ? { source, targets: [subject] } : {}

    recordBattleEvent(state, owner, { kind: BATTLE_EVENT.SUMMON, cardId: card.id }, {
      ...details, ...initialConcealment(card),
    })
    addStat(player, STAT.SUMMONS)
    player.summonedByCard[card.id] = (player.summonedByCard[card.id] ?? 0) + 1
  }
  if (count && reserve && card.cost >= MECHANICS.HEAVY_MACHINE_COST && card.tags.includes(CARD_TAG.MACHINE)) {
    unit.health += reserve
    unit.maxHealth += reserve
    player.stats[STAT.ARMOR_RESERVE] = 0
  }
  if (count && project && !project.completed && battleCards(state).get(project.cardId)?.project?.engineerHeartProject && inFormation(state, owner, unit)) {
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
