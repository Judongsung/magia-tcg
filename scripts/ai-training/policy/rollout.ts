import { applyBattleAction } from '../../../src/game/battle/index.ts'
import { decisionOwner } from '../../../src/game/ai/search.ts'
import { cloneBattleState } from '../../../src/game/battle/copyPreviewState.ts'
import { NONZERO_SEED, shuffle } from '../../../src/game/battle/random.ts'
import { OUTCOME_VALUE } from '../../../src/constants/ai/learning.ts'
import type { BattleAction, BattleState } from '../../../src/game/battle/types.ts'
import { MAX_ACTIONS } from '../../ai-simulation/matches/match.ts'
import type { policyStrategy } from './strategy.ts'

export const PAIRED_SEEDS = 4
type Policy = ReturnType<typeof policyStrategy>

// Only the unresolved deck order and subsequent random rolls differ between replicates.
// Every action in one replicate starts with exactly the same hidden state.
export function sampleWorld(position: BattleState, seed: number) {
  const start = cloneBattleState({ ...position, history: [] })
  start.randomState = seed || NONZERO_SEED
  for (const player of start.players) shuffle(start, player.deck)

  return start
}

export function pairedOutcomes(position: BattleState, actions: BattleAction[], seeds: number[], choose: Policy) {
  const owner = decisionOwner(position)

  return seeds.map(seed => {
    const start = sampleWorld(position, seed)

    return actions.map(action => {
      let state = applyBattleAction(start, owner, action)
      let steps = 1

      while (!state.result) {
        if (++steps > MAX_ACTIONS) throw new Error('Rollout action limit exceeded')
        const side = decisionOwner(state)
        const next = choose(state, side)
        if (!next) throw new Error('Missing rollout action on turn ' + state.turn)
        state.history.length = 0
        state = applyBattleAction(state, side, next)
      }

      if (state.result.winner === null) return OUTCOME_VALUE.DRAW

      return state.result.winner === owner ? OUTCOME_VALUE.WIN : OUTCOME_VALUE.LOSS
    })
  })
}
