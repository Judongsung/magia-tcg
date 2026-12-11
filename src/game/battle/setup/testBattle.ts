import { CARD_TYPES } from '../../../constants/cards/definition.ts'
import { PRESET_DECK_ID } from '../../../constants/decks.ts'
import { BATTLE_EVENT } from '../../../constants/battle/events.ts'
import { PLAYER_INDEX, PLAYER_INDICES, BATTLE_ACTION } from '../../../constants/battle/rules.ts'
import { battleCards } from '../cards/cardCatalog.ts'
import { decks } from '../../../catalog/decks/index.ts'
import { applyBattleAction, createBattle } from '../index.ts'
import { placeUnit } from '../board/board.ts'
import { refreshAuras } from '../board/auras.ts'
import type { BattleState } from '../types.ts'
import type { BattleDecks } from '../../decks/definition.ts'
import type { CardDefinition } from '../../cards/definition.ts'

export const TEST_BATTLE_DECKS: BattleDecks = [decks.find(deck => deck.id === PRESET_DECK_ID.EMPIRE)!, decks.find(deck => deck.id === PRESET_DECK_ID.SUWUME)!]

export const TEST_BATTLE_SEED = 44

export function openTestBattle(pair: BattleDecks, customCards?: readonly CardDefinition[]) {
  return finishTestMulligan(createBattle(pair, { customCards, seed: TEST_BATTLE_SEED, startingPlayer: PLAYER_INDEX.PLAYER, deferOpponentChoices: true }))
}

export function finishTestMulligan(initial: BattleState) {
  let state = initial

  for (const owner of PLAYER_INDICES) state = applyBattleAction(state, owner, { type: BATTLE_ACTION.MULLIGAN, replace: [] })

  return state
}

export function createTestBattle(pair: BattleDecks, customCards?: readonly CardDefinition[]) {
  const state = openTestBattle(pair, customCards)

  state.turn = 9
  for (const owner of PLAYER_INDICES) {
    const player = state.players[owner]
    const slots = owner === 0 ? [1, 2, 3] : [2, 3]
    const placed = new Set<string>()

    player.mana = player.maxMana = owner === 0 ? 5 : 4
    player.health = player.maxHealth - (owner === 0 ? 3 : 6)
    for (const slot of slots) {
      const index = player.deck.findIndex(entry => battleCards(state).get(entry.cardId)?.type === CARD_TYPES.UNIT && !placed.has(entry.cardId))

      if (index < 0) break

      const [entry] = player.deck.splice(index, 1)

      placeUnit(state, owner, slot, entry)
      player.board[slot]!.summonedTurn = state.turn - 2
      placed.add(entry.cardId)
    }
    player.graveyard.push(...player.deck.splice(0, owner === 0 ? 2 : 3))
    player.exile.push(...player.deck.splice(0, 1))
  }

  return finishTestBattle(state)
}

export function finishTestBattle(state: BattleState) {
  refreshAuras(state)
  state.history = [{ kind: BATTLE_EVENT.SAMPLE, turn: state.turn, owner: state.active }]

  return state
}
