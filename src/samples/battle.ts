import { CARD_TYPES } from '../constants/cards.ts'
import { PRESET_DECK_ID } from '../constants/decks.ts'
import { BATTLE_EVENT } from '../constants/battleEvents.ts'
import { PLAYER_INDICES, BATTLE_ACTION } from '../constants/battle.ts'
import { cardsById } from '../data/cards/index.ts'
import { decks } from '../data/decks/index.ts'
import { applyBattleAction, createBattle } from '../game/battle/index.ts'
import { placeUnit } from '../game/battle/board.ts'
import { refreshAuras } from '../game/battle/auras.ts'
import type { BattleDecks } from '../game/decks/definition.ts'

export const SAMPLE_DECKS: BattleDecks = [decks.find(deck => deck.id === PRESET_DECK_ID.EMPIRE)!, decks.find(deck => deck.id === PRESET_DECK_ID.SUWUME)!]

export function createBattleSample(pair: BattleDecks) {
  let state = createBattle(pair, { seed: 44, startingPlayer: 0, deferOpponentChoices: true })

  for (const owner of PLAYER_INDICES) state = applyBattleAction(state, owner, { type: BATTLE_ACTION.MULLIGAN, replace: [] })

  state.turn = 9
  for (const owner of PLAYER_INDICES) {
    const player = state.players[owner]
    const slots = owner === 0 ? [1, 2, 3] : [2, 3]
    const placed = new Set<string>()

    player.mana = player.maxMana = owner === 0 ? 5 : 4
    player.health = player.maxHealth - (owner === 0 ? 3 : 6)
    for (const slot of slots) {
      const index = player.deck.findIndex(entry => cardsById.get(entry.cardId)?.type === CARD_TYPES.UNIT && !placed.has(entry.cardId))

      if (index < 0) break

      const [entry] = player.deck.splice(index, 1)

      placeUnit(state, owner, slot, entry)
      player.board[slot]!.summonedTurn = state.turn - 2
      placed.add(entry.cardId)
    }
    player.graveyard.push(...player.deck.splice(0, owner === 0 ? 2 : 3))
    player.exile.push(...player.deck.splice(0, 1))
  }
  refreshAuras(state)
  state.history = [{ kind: BATTLE_EVENT.SAMPLE, turn: state.turn, owner: state.active }]

  return state
}
