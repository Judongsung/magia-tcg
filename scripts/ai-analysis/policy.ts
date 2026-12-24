import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'
import { BATTLE_PHASE } from '../../src/constants/battle/rules.ts'
import type { BattleState } from '../../src/game/battle/types.ts'
import { checkpoint } from '../ai-training/selfplay/game.ts'
import { policyActions } from '../ai-training/policy/actions.ts'
import { policyScorer } from '../ai-training/policy/strategy.ts'
import { sampleAction } from '../ai-training/reinforcement/sampling.ts'
import type { Branch } from './compare.ts'

export const TEMPERATURE = .5

export function loadPolicy(file: string, hash: string) {
  const policy = checkpoint(file)
  assert.equal(policy.hash, hash, 'Wrong policy checkpoint ' + file)
  const score = policyScorer(policy.model)

  function evaluate(state: BattleState, branch: Branch, current: boolean) {
    if (state.phase !== BATTLE_PHASE.PLAYING) return null
    const { candidates, sampled } = policyActions(state, branch.owner, undefined, false, policy.model.featureVersion)
    assert.ok(candidates.length, 'No legal policy actions')
    if (candidates.length === 1) {
      assert.deepEqual(candidates[0].action, current ? branch.b : branch.a)

      return null
    }
    const { scores } = score(state, branch.owner, candidates)
    const { probabilities, greedy } = sampleAction(scores, TEMPERATURE, { randomState: 1 })
    const a = candidates.findIndex(c => isDeepStrictEqual(c.action, branch.a))
    const b = candidates.findIndex(c => isDeepStrictEqual(c.action, branch.b))
    assert.equal(current ? b : a, greedy, 'Model does not reproduce the logged action at step ' + branch.step)

    return { a: probabilities[a] ?? null, b: probabilities[b] ?? null, candidates: candidates.length, sampled }
  }

  return { ...policy, evaluate }
}
