import { cardsById } from '../../data/cards/index.ts'
import type { BattleCard, BattlePlayer, BattleState, PlayerIndex } from './types.ts'

export function emptySlots(player: BattlePlayer) {
  return player.board.flatMap((unit, slot) => unit === null ? [slot] : [])
}

export function placeUnit(state: BattleState, owner: PlayerIndex, slot: number, entry: BattleCard) {
  const card = cardsById.get(entry.cardId)
  const board = state.players[owner].board

  if (card?.attack === undefined || card.health === undefined) throw new Error(`Missing unit stats for ${entry.cardId}`)
  if (board[slot] !== null) throw new Error(`Unavailable board slot ${slot} for player ${owner}`)

  board[slot] = {
    ...entry,
    attack: card.attack,
    health: card.health,
    maxHealth: card.health,
    tags: [...card.tags],
    summonedTurn: state.turn,
    attacked: false,
  }
}
