import { FIRST, SIMULATION_OUTCOME } from '../../src/constants/aiSimulation.ts'
import type { SimulationGame, SimulationSchedule } from '../../src/game/ai/simulationRun.ts'
import type { PlayerIndex } from '../../src/game/battle/types.ts'
import type { DeckDefinition } from '../../src/game/decks/definition.ts'
import { simulateMatch, type MatchRecord } from './match.ts'
import { targetSlot } from './seating.ts'

export function summarizeMatch(match: MatchRecord, slot: PlayerIndex): SimulationGame {
  const { matchId, seed, startingPlayer, turns, result, error, deckIds } = match
  const outcome = !result ? SIMULATION_OUTCOME.FAILURE : result.winner === null ? SIMULATION_OUTCOME.DRAW
    : result.winner === slot ? SIMULATION_OUTCOME.WIN : SIMULATION_OUTCOME.LOSS

  return { matchId, seed, turns, outcome, opponent: deckIds[slot === 0 ? 1 : 0],
    targetStarts: startingPlayer === slot, reason: result?.reason, error }
}

export function* simulateSeries(target: DeckDefinition, opponents: DeckDefinition[], schedule: SimulationSchedule) {
  let matchId = 0

  for (const opponent of opponents) {
    const slot = targetSlot(target, opponent)
    const pair = slot === 0 ? [target, opponent] as const : [opponent, target] as const
    const otherSlot = slot === 0 ? 1 : 0
    const starters: PlayerIndex[] = schedule.first === FIRST.BOTH ? [slot, otherSlot]
      : [schedule.first === FIRST.TARGET ? slot : otherSlot]

    for (const seed of schedule.seeds) {
      for (const startingPlayer of starters) {
        const completed = simulateMatch(pair, { matchId: ++matchId, deckIds: [pair[0].id, pair[1].id], seed, startingPlayer })

        yield { ...completed, opponent: opponent.id, targetSlot: slot }
      }
    }
  }
}
