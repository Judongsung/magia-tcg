import { opponent } from '../battle/players.ts'
import { AI_SETTINGS } from '../../constants/battle/ai.ts'
import { CARD_TAG } from '../../constants/cards/definition.ts'
import { deactivateAbilities } from '../battle/hooks.ts'
import { shuffle } from '../battle/random.ts'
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

  // Estimate an unidentified unit from its public cost. Its real abilities must not run in previews.
  for (const [slot, unit] of enemy.board.entries()) {
    if (!unit || unit.concealedCost === undefined) continue

    const estimate = Math.max(1, unit.concealedCost)

    deactivateAbilities(view, unit.instanceId)
    enemy.board[slot] = {
      cardId: AI_SETTINGS.UNKNOWN_CARD, instanceId: unit.instanceId, attack: estimate, health: estimate, maxHealth: estimate,
      summonedTurn: unit.summonedTurn, attacked: unit.attacked, tags: [CARD_TAG.UNIDENTIFIED],
    }
  }

  const simulationSeed = view.randomState

  return { view, simulationSeed }
}
