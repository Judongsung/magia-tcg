import { battleCards } from '../cards/cardCatalog.ts'
import { EFFECT_TARGET } from '../../../constants/cards/effects.ts'
import { PLAYER_INDEX } from '../../../constants/battle/rules.ts'
import type { BattleCard, BattlePlayer, BattleState, BattleUnit, PlayerIndex } from '../types.ts'

export const WHOLE_BOARD_ANCHOR = 0

export function unitAtSlot(board: BattlePlayer['board'], slot: number) {
  if (slot < 0 || slot >= board.length) return null

  const anchor = board[WHOLE_BOARD_ANCHOR]

  return anchor?.occupiesWholeBoard ? anchor : board[slot]
}

export function boardUnit(state: BattleState, id: string | number | undefined) {
  for (const player of state.players) {
    const unit = player.board.find(entry => entry && entry.instanceId === id)

    if (unit) return unit
  }
}

export function boardPosition(owner: PlayerIndex, slot: number, boardSize: number) {
  return owner === 0 ? slot + 1 : boardSize - slot
}

export function offsetBoardSlot(owner: PlayerIndex, slot: number, offset: number) {
  return owner === PLAYER_INDEX.PLAYER ? slot + offset : slot - offset
}

const ADJACENT_OFFSETS: Record<string, readonly number[]> = {
  [EFFECT_TARGET.LEFT_FRIENDLY_UNIT]: [-1],
  [EFFECT_TARGET.RIGHT_FRIENDLY_UNIT]: [1],
  [EFFECT_TARGET.ADJACENT_ALLIES]: [-1, 1],
}

export function adjacentAllies(state: BattleState, owner: PlayerIndex, sourceId: number, target: string) {
  const board = state.players[owner].board
  const slot = board.findIndex(unit => unit?.instanceId === sourceId)

  if (slot < 0) return []

  return ADJACENT_OFFSETS[target].flatMap(offset => {
    const unit = board[offsetBoardSlot(owner, slot, offset)]

    return unit ? [unit] : []
  })
}

export function isAdjacentTarget(target: string) {
  return Object.hasOwn(ADJACENT_OFFSETS, target)
}

export function designatedSlot(state: BattleState, owner: PlayerIndex, cardId: string) {
  const number = battleCards(state).get(cardId)?.designatedSlot

  if (number === undefined) return undefined

  return owner === 0 ? number - 1 : state.players[owner].board.length - number
}

// Resolve fixed slots first so a freely placed unit cannot take another selection's only slot.
export function summonTargetGroups(state: BattleState, owner: PlayerIndex, cards: BattleCard[]) {
  const fixed = new Map<number, number[]>()
  const flexible: number[][] = []

  for (const card of cards) {
    const slot = designatedSlot(state, owner, card.cardId)

    if (slot === undefined) flexible.push([card.instanceId])
    else {
      const ids = fixed.get(slot) ?? []
      ids.push(card.instanceId)
      fixed.set(slot, ids)
    }
  }

  return [...fixed.values(), ...flexible]
}

export function inFormation(state: BattleState, owner: PlayerIndex, unit: BattleUnit) {
  return designatedSlot(state, owner, unit.cardId) === state.players[owner].board.indexOf(unit)
}

export function activePositionBonuses(state: BattleState, owner: PlayerIndex, unit: BattleUnit) {
  const card = battleCards(state).get(unit.cardId)
  const board = state.players[owner].board

  if (!card?.positionBonuses) return []

  const position = boardPosition(owner, board.indexOf(unit), board.length)

  return card.positionBonuses.filter(bonus => (bonus.slot ?? card.designatedSlot) === position)
}
