import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { BATTLE_PHASE } from '../../src/constants/battle/rules.ts'
import { OUTCOME_VALUE } from '../../src/constants/ai/learning.ts'
import { decisionOwner } from '../../src/game/ai/search.ts'
import { applyBattleAction, type BattleState, type PlayerIndex } from '../../src/game/battle/index.ts'
import { contextEncoder, POOL } from '../ai-training/policy/pool.ts'
import { groupIndices, policyActions } from '../ai-training/policy/actions.ts'
import { entityInputs, entityOptions } from '../ai-training/policy/entities.ts'
import { MAX_ACTIONS } from '../ai-simulation/matches/match.ts'
import type { Branch } from './compare.ts'
import type { checkpoint } from '../ai-training/selfplay/game.ts'

interface Estimate {
  probability: number | null
  terminal: boolean
  forcedSteps: number
  perspectiveChanged: boolean
}

// The critic was trained only at decisions with multiple candidates.
export function valueBoundary(start: BattleState, version: number) {
  let state = start
  for (let forcedSteps = 0; forcedSteps <= MAX_ACTIONS; forcedSteps++) {
    if (state.result) return { state, forcedSteps, result: state.result }
    const side = decisionOwner(state)
    const { candidates } = policyActions(state, side, undefined, false, version)
    assert.ok(candidates.length, 'No legal policy action before terminal state')
    if (candidates.length > 1) return { state, forcedSteps, side, candidates }
    state = applyBattleAction(state, side, candidates[0].action)
  }
  throw new Error('Forced action limit exceeded')
}

export function createCritic(reference: ReturnType<typeof checkpoint>, directory: string, python: string) {
  const { model, hash } = reference
  const report = JSON.parse(readFileSync(join(directory, 'report.json'), 'utf8'))
  assert.ok(report.passed && report.actor === hash, 'Critic needs its original reference policy')
  assert.ok(model.context?.method === POOL.MEAN && model.context.entities && !model.context.entities.actions)
  const options = entityOptions(model.context.entities)
  const { encode } = contextEncoder(model)
  const inputs: Buffer[] = []
  const requests: Estimate[] = []

  function estimate(start: BattleState, owner: PlayerIndex): Estimate {
    const boundary = valueBoundary(start, model.featureVersion)
    const { forcedSteps } = boundary
    if (boundary.result) {
      const { winner } = boundary.result

      return { probability: winner === null ? OUTCOME_VALUE.DRAW : Number(winner === owner),
        terminal: true, forcedSteps, perspectiveChanged: false }
    }
    const { state, side, candidates } = boundary
    const { rows, entities } = entityInputs(state, side, candidates, ...options)
    const { context, zones } = encode(rows, groupIndices(candidates), undefined, entities)
    assert.ok(zones)
    const result: Estimate = { probability: null, terminal: false, forcedSteps, perspectiveChanged: owner !== side }
    inputs.push(Buffer.from(context.buffer, context.byteOffset, context.byteLength),
      Buffer.from(zones.buffer, zones.byteOffset, zones.byteLength))
    requests.push(result)

    return result
  }

  function branchValues(state: BattleState, branch: Branch) {
    if (state.phase !== BATTLE_PHASE.PLAYING) return null
    const { a, b, owner } = branch

    return { before: estimate(state, owner), a: estimate(applyBattleAction(state, owner, a), owner),
      b: estimate(applyBattleAction(state, owner, b), owner) }
  }

  function finish() {
    const output = execFileSync(python, ['-B', join(import.meta.dirname, 'critic.py'), directory, hash, String(requests.length)],
      { input: Buffer.concat(inputs), windowsHide: true, maxBuffer: Math.max(1024 * 1024, requests.length * 32) })
    const predictions = JSON.parse(output.toString())
    assert.equal(predictions.length, requests.length)
    requests.forEach((result, i) => {
      const p = predictions[i]
      assert.ok(Number.isFinite(p) && p >= 0 && p <= 1)
      result.probability = result.perspectiveChanged ? 1 - p : p
    })
  }

  return { branchValues, finish, hash: report.critic }
}
