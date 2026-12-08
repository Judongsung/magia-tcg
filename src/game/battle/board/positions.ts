import { battleCards } from '../cardCatalog.ts'
import { FORMATION_TARGET } from '../../../constants/cards/effects.ts'
import type { FormationBonus } from '../../cards/definition.ts'
import type { BattleState, BattleUnit, PlayerIndex } from '../types.ts'

export function boardPosition(owner: PlayerIndex, slot: number, boardSize: number) {
  return owner === 0 ? slot + 1 : boardSize - slot
}

export function designatedSlot(state: BattleState, owner: PlayerIndex, cardId: string) {
  const number = battleCards(state).get(cardId)?.engineerHeartSlot

  if (number === undefined) return undefined

  return owner === 0 ? number - 1 : state.players[owner].board.length - number
}

export function inFormation(state: BattleState, owner: PlayerIndex, unit: BattleUnit) {
  return designatedSlot(state, owner, unit.cardId) === state.players[owner].board.indexOf(unit)
}

export const FORMATION_TARGET_MATCH = {
  [FORMATION_TARGET.AT_OR_AFTER_SOURCE](state, owner, unit, source) {
    const board = state.players[owner].board
    const sourcePosition = boardPosition(owner, board.indexOf(source), board.length)
    const targetPosition = boardPosition(owner, board.indexOf(unit), board.length)

    return targetPosition >= sourcePosition
  },
  [FORMATION_TARGET.IN_FORMATION]: inFormation,
} satisfies Record<FormationBonus['target'], (state: BattleState, owner: PlayerIndex, unit: BattleUnit, source: BattleUnit) => boolean>

export function activePositionBonuses(state: BattleState, owner: PlayerIndex, unit: BattleUnit) {
  const card = battleCards(state).get(unit.cardId)
  const board = state.players[owner].board

  if (!card?.positionBonuses) return []

  const position = boardPosition(owner, board.indexOf(unit), board.length)

  return card.positionBonuses.filter(bonus => (bonus.slot ?? card.engineerHeartSlot) === position)
}
