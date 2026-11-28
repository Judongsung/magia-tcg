import { cardsById } from '../data/cards/index.ts'
import { decks } from '../data/decks/index.ts'
import { applyBattleAction, createBattle } from '../game/battle/index.ts'
import { placeUnit } from '../game/battle/board.ts'
import { refreshAuras } from '../game/battle/auras.ts'
import type { BattleDecks } from '../game/decks/definition.ts'

export const sampleDecks: BattleDecks = [decks.find(deck => deck.id === 'deck-empire')!, decks.find(deck => deck.id === 'deck-suwume')!]

export function createBattleSample(pair: BattleDecks) {
  let state = createBattle(pair, { seed: 44, startingPlayer: 0, deferOpponentChoices: true })

  for (const owner of [0, 1] as const) state = applyBattleAction(state, owner, { type: 'mulligan', replace: [] })

  state.turn = 9
  for (const owner of [0, 1] as const) {
    const player = state.players[owner]
    const slots = owner === 0 ? [1, 2, 3] : [2, 3]
    const placed = new Set<string>()

    player.mana = player.maxMana = owner === 0 ? 5 : 4
    player.health = player.maxHealth - (owner === 0 ? 3 : 6)
    for (const slot of slots) {
      const index = player.deck.findIndex(entry => cardsById.get(entry.cardId)?.type === 'unit' && !placed.has(entry.cardId))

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
  state.history = [{ kind: 'sample', turn: state.turn, owner: state.active }]

  return state
}
