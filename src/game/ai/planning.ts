import { opponent } from '../battle/players.ts'
import { AI_SETTINGS } from '../../constants/battleAi.ts'
import { shuffle } from '../battle/setup.ts'
import type { BattleCard, BattleState, PlayerIndex } from '../battle/types.ts'

export function planningPosition(state: BattleState, owner: PlayerIndex) {
  // History is presentation data. Copy the position without cloning the growing log for every candidate.
  const view = structuredClone({ ...state, history: [] })
  const own = view.players[owner]
  const enemy = view.players[opponent(owner)]
  function mask(entries: BattleCard[]) {
    return entries.map(entry => entry.instanceId === view.pendingSummon?.entry?.instanceId
      ? entry
      : { cardId: AI_SETTINGS.UNKNOWN_CARD, instanceId: view.nextInstanceId++ })
  }

  // The AI knows its deck composition, but neither deck's order nor an unrevealed enemy hand.
  own.deck.sort((left, right) => left.cardId.localeCompare(right.cardId) || left.instanceId - right.instanceId)
  view.randomState = 1 + state.turn
  shuffle(view, own.deck)
  enemy.deck = mask(enemy.deck)
  if (!own.opponentHandRevealed) enemy.hand = mask(enemy.hand)

  const simulationSeed = view.randomState

  return { view, simulationSeed }
}
