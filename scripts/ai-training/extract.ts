import { OUTCOME_VALUE, TRAINING_FOLDS, TRAINING_SPLIT } from '../../src/constants/ai/learning.ts'
import { BATTLE_PHASE, PLAYER_INDICES } from '../../src/constants/battle/rules.ts'
import { positionFeatures } from '../../src/game/ai/learning/features.ts'
import { isValidSeed, NONZERO_SEED } from '../../src/game/battle/random.ts'
import type { BattleResult, PlayerIndex } from '../../src/game/battle/types.ts'
import { replayMatch, type ActionRecord, type MatchRecord } from '../ai-simulation/matches/match.ts'
import type { readRun } from '../ai-simulation/results/logs.ts'

export function splitForSeed(seed: number) {
  if (!isValidSeed(seed)) throw new Error('Invalid training seed: ' + seed)
  const fold = (seed || NONZERO_SEED) % TRAINING_FOLDS.TOTAL

  if (fold === TRAINING_FOLDS.TEST) return TRAINING_SPLIT.TEST
  if (fold === TRAINING_FOLDS.VALIDATION) return TRAINING_SPLIT.VALIDATION

  return TRAINING_SPLIT.TRAIN
}

export function outcomeValue(winner: BattleResult['winner'], owner: PlayerIndex) {
  if (winner === null) return OUTCOME_VALUE.DRAW

  return winner === owner ? OUTCOME_VALUE.WIN : OUTCOME_VALUE.LOSS
}

interface Position {
  step: number
  turn: number
  owner: PlayerIndex
  features: number[]
  label: number
}

export function extractGame(run: ReturnType<typeof readRun>, match: MatchRecord, actions: ActionRecord[]) {
  const result = match.result
  if (match.error || !result || !match.stateHash) throw new Error(match.error ?? 'Missing result or final state hash')

  const [left, right] = match.deckIds.map(id => run.decks.find(deck => deck.id === id))
  if (!left || !right) throw new Error('Missing deck snapshot in run.json')

  const positions: Position[] = []

  // Nothing is written until replay has checked the final state hash, turn count and result.
  replayMatch([left, right], match, actions, false, (state, entry) => {
    if (state.phase !== BATTLE_PHASE.PLAYING || state.pendingChoice || state.pendingSummon || state.result) return

    for (const owner of PLAYER_INDICES) {
      positions.push({
        step: entry.step, turn: state.turn, owner,
        features: Array.from(positionFeatures(state, owner)), label: outcomeValue(result.winner, owner),
      })
    }
  }, run.catalog?.cards)

  if (!positions.length) throw new Error('No playable positions in match')

  return { positions, stateHash: match.stateHash }
}
