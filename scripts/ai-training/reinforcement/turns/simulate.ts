import assert from 'node:assert/strict'
import { applyBattleAction } from '../../../../src/game/battle/index.ts'
import type { BattleAction, BattleState, PlayerIndex } from '../../../../src/game/battle/types.ts'
import { decisionOwner } from '../../../../src/game/ai/search.ts'
import { MAX_ACTIONS } from '../../../ai-simulation/matches/match.ts'
import { policyActions } from '../../policy/actions.ts'
import { entityInputs, entityOptions } from '../../policy/entities.ts'
import { policyScorer } from '../../policy/strategy.ts'
import type { Model } from '../../model.ts'
import { positionKey, rootIndices, turnWorld, uniquePaths, WORLDS, type Move } from './branches.ts'
import type { Position } from './positions.ts'

type Choose = (state: BattleState, owner: PlayerIndex) => Promise<BattleAction>

export async function advance(state: BattleState, choose: Choose, root?: BattleAction) {
  const turn = state.turn
  const moves: Move[] = []
  while (!state.result && (!root || state.turn === turn)) {
    if (moves.length >= MAX_ACTIONS) throw new Error('Turn rollout exceeded action limit')
    const owner = decisionOwner(state)
    const action = root && !moves.length ? root : await choose(state, owner)
    moves.push({ owner, action })
    state = applyBattleAction(state, owner, action)
  }

  return { state, moves }
}

export function turnCollector(model: Model, choose: Choose) {
  const score = policyScorer(model)
  const options = entityOptions(model.context!.entities)

  return async (position: Position) => {
    const { state } = position
    const owner = state.active
    const { candidates } = policyActions(state, owner)
    const { scores, rows, entities } = score(state, owner, candidates)
    const indices = rootIndices(candidates, scores)
    const worlds = Array.from({ length: WORLDS }, (_, i) => turnWorld(position, i))

    // Reject hidden-world sampling that changes public inputs or legal choices.
    for (const world of worlds) {
      const other = policyActions(world, owner).candidates
      assert.deepEqual(other.map(c => c.action), candidates.map(c => c.action))
      const input = entityInputs(world, owner, other, ...options)
      assert.deepEqual(input.rows, rows)
      assert.deepEqual(input.entities, entities)
    }
    const plans = await Promise.all(indices.map(async index => {
      const root = candidates[index].action
      const turns = await Promise.all(worlds.map(world => advance(world, choose, root)))

      return { index, turns, ends: turns.map(t => positionKey(t.state)) }
    }))
    const distinct = uniquePaths(plans)
    const suffixes = new Map<string, Promise<Awaited<ReturnType<typeof advance>>>>()
    const paths = await Promise.all(distinct.map(async ({ index, turns, ends }) => {
      const runs = await Promise.all(turns.map(async ({ state: end, moves }, i) => {
        const key = ends[i]
        if (!suffixes.has(key)) suffixes.set(key, advance(end, choose))
        const finish = await suffixes.get(key)!

        return { moves, end: key, suffix: finish.moves, winner: finish.state.result!.winner,
          final: positionKey(finish.state) }
      }))

      return { index, runs }
    }))

    return { owner, turn: state.turn, candidates: candidates.length, proposed: indices,
      merged: plans.filter(p => !distinct.includes(p)).map(p => ({ index: p.index, ends: p.ends })),
      suffixes: suffixes.size, paths }
  }
}

export type TurnResult = Awaited<ReturnType<ReturnType<typeof turnCollector>>>
