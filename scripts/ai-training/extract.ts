import { FEATURE_VERSION, OUTCOME_VALUE, TRAINING_FOLDS, TRAINING_SPLIT, TURN_FEATURE_VERSION } from '../../src/constants/ai/learning.ts'
import { BATTLE_PHASE, PLAYER_INDICES } from '../../src/constants/battle/rules.ts'
import { evaluatePosition } from '../../src/game/ai/evaluate.ts'
import { FEATURE_NAMES, positionFeatures } from '../../src/game/ai/learning/features.ts'
import { TURN_FEATURE_NAMES, turnFeaturesFromView } from '../../src/game/ai/learning/turnFeatures.ts'
import { planningPosition } from '../../src/game/ai/planning.ts'
import { strategyFor } from '../../src/game/ai/strategy.ts'
import { opponent } from '../../src/game/battle/players.ts'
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
  heuristic?: number
}

export const DATASETS = {
  ALL: { featureVersion: FEATURE_VERSION, columns: FEATURE_NAMES },
  TURN: { featureVersion: TURN_FEATURE_VERSION, columns: TURN_FEATURE_NAMES },
}
export type Dataset = typeof DATASETS[keyof typeof DATASETS]

export function extractGame(run: ReturnType<typeof readRun>, match: MatchRecord, actions: ActionRecord[], dataset: Dataset = DATASETS.ALL) {
  const result = match.result
  if (match.error || !result || !match.stateHash) throw new Error(match.error ?? 'Missing result or final state hash')

  const [left, right] = match.deckIds.map(id => run.decks.find(deck => deck.id === id))
  if (!left || !right) throw new Error('Missing deck snapshot in run.json')

  const positions: Position[] = []

  // Nothing is written until replay has checked the final state hash, turn count and result.
  replayMatch([left, right], match, actions, false, (state, entry, next) => {
    if (dataset.featureVersion === TURN_FEATURE_VERSION) {
      if (state.phase !== BATTLE_PHASE.PLAYING || next.phase !== BATTLE_PHASE.PLAYING || next.result
        || next.turn === state.turn || next.active === state.active || next.pendingChoice || next.pendingSummon) return

      const owner = opponent(next.active)
      const { view } = planningPosition(next, owner)
      const player = view.players[owner]
      const profile = strategyFor(player.strategyId ?? player.deckId)

      positions.push({
        step: entry.step, turn: next.turn, owner, label: outcomeValue(result.winner, owner),
        features: Array.from(turnFeaturesFromView(view, owner, profile)),
        heuristic: evaluatePosition(view, owner, profile),
      })
      return
    }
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
