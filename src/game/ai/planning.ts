import { opponent } from '../battle/players.ts'
import { AI_SETTINGS } from '../../constants/battle/ai.ts'
import { CARD_TAG } from '../../constants/cards/definition.ts'
import { deactivateAbilities } from '../battle/hooks.ts'
import { cloneBattleState } from '../battle/copyPreviewState.ts'
import { NONZERO_SEED, shuffle } from '../battle/random.ts'
import type { BattleCard, BattleState, PlayerIndex } from '../battle/types.ts'

// Spread sequential public turn numbers over the 32-bit xorshift seed space.
const SEED_MULTIPLIER = 0x9e3779b1

export function planningPosition(state: BattleState, owner: PlayerIndex) {
  // History is presentation data. Copy the position without cloning the growing log for every candidate.
  const view = cloneBattleState({ ...state, history: [] })
  const own = view.players[owner]
  const enemy = view.players[opponent(owner)]
  function mask(entries: BattleCard[]) {
    return entries.map(entry => entry.instanceId === view.pendingSummon?.entry?.instanceId
      ? entry
      : { cardId: AI_SETTINGS.UNKNOWN_CARD, instanceId: view.nextInstanceId++ })
  }

  // The AI knows its deck composition, but neither deck's order nor an unrevealed enemy hand.
  own.deck.sort((left, right) => left.cardId.localeCompare(right.cardId) || left.instanceId - right.instanceId)
  view.randomState = (Math.imul(1 + state.turn, SEED_MULTIPLIER) >>> 0) || NONZERO_SEED
  shuffle(view, own.deck)
  enemy.deck = mask(enemy.deck)
  if (!own.opponentHandRevealed) enemy.hand = mask(enemy.hand)

  // Estimate an unidentified unit from its public cost. Its real abilities must not run in previews.
  const concealedIds = new Set(enemy.board.flatMap(unit => unit?.concealedCost === undefined ? [] : [unit.instanceId]))
  for (const [slot, unit] of enemy.board.entries()) {
    if (!unit) continue
    if (unit.attackProtectorId !== undefined && concealedIds.has(unit.attackProtectorId)) delete unit.attackProtectorId
    if (unit.concealedCost === undefined) continue

    const estimate = Math.max(1, unit.concealedCost)

    deactivateAbilities(view, unit.instanceId)
    enemy.board[slot] = {
      cardId: AI_SETTINGS.UNKNOWN_CARD, instanceId: unit.instanceId, attack: estimate, health: estimate, maxHealth: estimate,
      summonedTurn: unit.summonedTurn, attacked: unit.attacked, tags: [CARD_TAG.UNIDENTIFIED],
      concealedCost: unit.concealedCost, links: unit.links,
      ...(unit.attackProtectorId !== undefined && { attackProtectorId: unit.attackProtectorId }),
      ...(unit.occupiesWholeBoard && { occupiesWholeBoard: unit.occupiesWholeBoard }),
    }
  }

  const simulationSeed = view.randomState

  return { view, simulationSeed }
}
