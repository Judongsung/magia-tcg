import assert from 'node:assert/strict'
import { TRAINING_SPLIT } from '../../../../src/constants/ai/learning.ts'
import { applyBattleAction } from '../../../../src/game/battle/index.ts'
import { decisionOwner } from '../../../../src/game/ai/search.ts'
import { deriveSeed, rolloutSeeds } from '../../policy/seeds.ts'
import { reward } from '../../selfplay/turn.ts'
import type { Branch } from './restore.ts'
import type { finish } from './suffix.ts'

const REPEAT_SEED = 62033
const STREAMS = 2
type Replay = Awaited<ReturnType<typeof finish>>
type Result = Replay['result']
type Evidence = Branch['evidence']

export interface Comparison extends Evidence {
  result: Result
  replay: Replay
  points: number
  check: boolean
}

export function difference(owner: Evidence['owner'], original: Result, alternative: Result) {
  return (reward(alternative.winner, owner) - reward(original.winner, owner)) / 2
}

export function informative(row: Comparison) {
  assert.equal(row.points, difference(row.owner, row.result, row.replay.result))

  return row.split === TRAINING_SPLIT.TRAIN && row.points !== 0
}

// Regenerate both streams independently of which action won the original pair.
// Never permute the already dealt cards or the remaining deck.
export function repetitions(root: Branch, count: number) {
  assert.ok(Number.isSafeInteger(count) && count > 0)
  const { seed, matchId, step, randomState } = root.evidence
  const rng = { randomState: deriveSeed(REPEAT_SEED, seed, matchId, step) }
  const draws = rolloutSeeds(rng, count * STREAMS, new Set([root.state.randomState, randomState]))

  return Array.from({ length: count }, (_, i) => ({ battle: draws[STREAMS * i], policy: draws[STREAMS * i + 1] }))
}

export function pairedStarts(root: Branch, seeds: { battle: number; policy: number }) {
  const { state, evidence } = root
  const position = { ...state, randomState: seeds.battle }

  // finish() executes the supplied alternative and starts sampling after it.
  return [evidence.original, evidence.alternative].map(index => ({
    state: position, evidence: { ...evidence, alternative: index, randomState: seeds.policy },
  }))
}

export function verifySuffix(root: Branch, replay: Replay) {
  const { state, evidence } = root
  let current = applyBattleAction(state, evidence.owner, evidence.actions[evidence.alternative])
  for (const action of replay.suffix) {
    current = applyBattleAction(current, decisionOwner(current), action)
  }
  assert.deepEqual(current.result, replay.result)
  assert.equal(current.turn, replay.turns)
}
