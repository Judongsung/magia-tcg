import { cardsById } from '../../../data/cards/index.ts'
import type { BattleState, BattleUnit, PlayerIndex } from '../types.ts'

export function boardPosition(owner: PlayerIndex, slot: number, boardSize: number) {
  return owner === 0 ? slot + 1 : boardSize - slot
}

export function designatedSlot(state: BattleState, owner: PlayerIndex, cardId: string) {
  const number = cardsById.get(cardId)?.engineerHeartSlot

  if (number === undefined) return undefined

  return owner === 0 ? number - 1 : state.players[owner].board.length - number
}

export function inFormation(state: BattleState, owner: PlayerIndex, unit: BattleUnit) {
  return designatedSlot(state, owner, unit.cardId) === state.players[owner].board.indexOf(unit)
}
