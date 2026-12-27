import assert from 'node:assert/strict'
import { TRAINING_SPLIT } from '../../../../src/constants/ai/learning.ts'
import { applyBattleAction, type BattleState } from '../../../../src/game/battle/index.ts'
import { createSimulationBattle } from '../../../../src/game/battle/setup/setup.ts'
import { policyActions } from '../../policy/actions.ts'
import { caseId, fingerprint, inputHash, type Outcome, type Position } from '../preference/dataset/format.ts'
import { inspectPosition } from '../preference/dataset/position.ts'
import { ROUNDS } from '../preference/multi/rollouts.ts'
import { difference, pairedStarts, repetitions, verifySuffix } from '../preference/replicates.ts'
import type { Branch } from '../preference/restore.ts'
import { followBranch } from '../preference/suffix.ts'
import { hash } from '../planGeneration.ts'
import { choose, followSeats, type Game } from './play.ts'
import type { Pool, Seats } from './pool.ts'
import type { Offer, Plan } from './schedule.ts'

export function vote(points: number[]) {
  if (!points.length) return 0
  assert.equal(points.length, ROUNDS)

  return points.reduce((sum, value) => sum + Math.sign(value), 0) / ROUNDS
}

function decision(plan: Plan, catalog: string, game: Game, offer: Offer) {
  const { seed, matchId, step, original, alternative } = offer
  const { a, b, seats, tier } = plan.fixtures[Math.floor((matchId - 1) / 2)]
  const { startingPlayer, deckIds } = game.match
  const { owner, turn, action } = game.actions[step - 1]
  const prefix = game.actions.slice(0, step - 1).map(({ owner, action }) => ({ owner, action }))
  let state = createSimulationBattle([plan.roster[a], plan.roster[b]], seed, startingPlayer)
  for (const entry of prefix) state = applyBattleAction(state, entry.owner, entry.action)
  assert.equal(state.active, owner)
  const actions = JSON.parse(JSON.stringify(policyActions(state, owner).candidates.map(c => c.action))) as Position['actions']
  assert.deepEqual(actions[original], JSON.parse(JSON.stringify(action)))
  const stateHash = fingerprint(state)
  const id = caseId(catalog, { stateHash, actions, original, alternative, owner })
  const fields = { id, seed, matchId, step, turn, owner, split: TRAINING_SPLIT.TRAIN, tier }
  const position: Position = { ...fields, startingPlayer, deckIds, stateHash, actions, original, alternative, prefix }

  return { ...inspectPosition(position, state, catalog), fields, position, seats }
}

async function path(pool: Pool, branch: Branch, seats: Seats, control?: Game['actions']) {
  const rng = { randomState: branch.evidence.randomState }
  const unknown = new Set<string>()
  const next = (state: BattleState, owner: 0 | 1) => choose(pool, seats[owner], state, owner, rng, unknown).action
  const result = { ...await followBranch(branch, next, control), unknown: [...unknown] }
  if (!control) verifySuffix(branch, result)

  return result
}

export async function compare(pool: Pool, plan: Plan, catalog: string, game: Game, offer: Offer, rotate: boolean, check = true) {
  const { state, candidates, fields, position, index, seats } = decision(plan, catalog, game, offer)
  const { original, alternative, randomState, probabilities, proposer, cell } = offer
  const { id, seed, step, owner } = fields
  const { actions } = position
  // Only the frozen teacher encodes the observation. Behaviour scores must never become KL targets.
  const { shared, scores, arms, group } = pool.teacher.extract(state, owner, candidates)
  const evidence = { ...fields, actions, original, alternative, randomState, probabilities, group, scores, shared, arms, error: 0 }
  const root = { state, evidence }
  const policies = rotate ? followSeats(pool.entries, seats, seed, step, ROUNDS) : Array<Seats>(ROUNDS + 1).fill(seats)
  const draws = repetitions(root, ROUNDS)
  const result = game.match.result!
  if (check) {
    const control = await path(pool, root, seats, game.actions)
    assert.deepEqual(control.result, result)
    assert.equal(control.turns, game.match.turns)
  }
  const replay = await path(pool, root, seats)
  const points = difference(owner, result, replay.result)
  const originalSuffix = game.actions.slice(step).map(entry => entry.action)
  const outcome: Outcome = { id, result, points, replay, randomState, probabilities, originalSuffix,
    finalHash: game.match.stateHash, inputHash: inputHash(evidence), check }
  const repeats = []

  // The initial comparison only decides whether to spend two new pairs.
  if (points) {
    for (const [round, seeds] of draws.entries()) {
      const pair = policies[round + 1]
      const paths = []
      for (const branch of pairedStarts(root, seeds)) {
        const played = await path(pool, branch, pair)
        paths.push({ ...played, steps: played.suffix.length, actionsHash: hash(JSON.stringify(played.suffix)) })
      }
      const delta = difference(owner, paths[0].result, paths[1].result)
      const label = Math.sign(points)
      repeats.push({ ...fields, round, seeds, seats: pair, sameSource: group[original] === group[alternative],
        actions: [actions[original], actions[alternative]], label, paths, points: delta, aligned: label * delta })
    }
  }
  const signed = vote(repeats.map(r => r.points))
  const info = { ...fields, cell, seats, proposer, original, alternative, initial: points,
    repeats: repeats.map(r => r.points), vote: signed, direction: Math.sign(signed), weight: Math.abs(signed) }

  return { position, index, outcome, repeats, info }
}

export type Comparison = Awaited<ReturnType<typeof compare>>
