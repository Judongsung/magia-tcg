import assert from 'node:assert/strict'
import { BATTLE_ACTION } from '../../../../src/constants/battle/rules.ts'
import type { BattleDecks } from '../../../../src/game/decks/definition.ts'
import type { BattleAction, BattleState, PlayerIndex } from '../../../../src/game/battle/types.ts'
import { policyActions, type Candidate } from '../../policy/actions.ts'
import { hash } from '../planGeneration.ts'
import { fingerprint } from '../preference/dataset/format.ts'
import { runBranch } from './rollout.ts'

export const DATASET = 'turn-difference-v1'
export const SKIP = { LIMITED: 'limit', NO_PAIR: 'no-pair', SAMPLED: 'sampled' } as const

type Teacher = {
  choose(state: BattleState, owner: PlayerIndex): BattleAction | undefined
  score(state: BattleState, owner: PlayerIndex, candidates: Candidate[]): { scores: ArrayLike<number> }
}

type Root = {
  id: string
  batch: string
  seed: number
  step: number
  owner: PlayerIndex
  t: number
  h: number
  count: number
  candidateHash: string
  stateHash: string
}

export function evaluatePair(state: BattleState, root: Root, teacher: Teacher, decks?: BattleDecks,
  offered?: [number, number], expectedScores?: number[]) {
  const owner = state.active
  assert.equal(root.stateHash, fingerprint(state))
  assert.deepEqual([owner, state.turn, state.players[owner].health], [root.owner, root.t, root.h])
  const { candidates, sampled } = policyActions(state, owner)
  const actions = candidates.map(c => c.action)
  if (sampled || actions.length < 2) {
    assert.ok(!offered, 'A training pair must have two fully enumerated candidates')

    return { ...root, skipped: sampled ? SKIP.SAMPLED : SKIP.NO_PAIR }
  }
  assert.equal(root.count, actions.length)
  assert.equal(root.candidateHash, hash(JSON.stringify(actions)))
  const ready = new Set(actions.flatMap(a => a.type === BATTLE_ACTION.ATTACK ? [a.attackerId] : []))
  const mana = state.players[owner].mana
  const scores = Array.from(teacher.score(state, owner, candidates).scores)
  assert.ok(scores.length === actions.length && scores.every(Number.isFinite))
  if (expectedScores) assert.deepEqual(scores, expectedScores, 'Fixed teacher does not reproduce E31 scores')
  // A stable sort preserves the policy's first maximum, including exact ties.
  const pair = offered ?? actions.map((_, i) => i).sort((a, b) => scores[b] - scores[a]).slice(0, 2)
  assert.ok(pair.length === 2 && pair[0] !== pair[1] && pair.every(i => Number.isInteger(i) && actions[i]))
  const branches = pair.map(i => runBranch(state, actions[i], teacher.choose, decks))
  assert.equal(fingerprint(state), root.stateHash, 'Rollout mutated its shared starting position')
  const skipped = branches.some(branch => 'incomplete' in branch) ? SKIP.LIMITED : undefined

  return { ...root, mana, ready: ready.size, pair, branches, skipped }
}
