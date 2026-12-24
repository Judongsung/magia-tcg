import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { TRAINING_SPLIT } from '../../../../../src/constants/ai/learning.ts'
import { catalogHash } from '../../../../../src/storage/battle/human.ts'
import type { BattleDecks } from '../../../../../src/game/decks/definition.ts'
import { replayMatch, type ReplayObserver } from '../../../../ai-simulation/matches/match.ts'
import { groupIndices, policyActions, type Candidate } from '../../../policy/actions.ts'
import { decisionRandom } from '../../../selfplay/turn.ts'
import { hash } from '../../planGeneration.ts'
import { sampleAction } from '../../sampling.ts'
import { VALUE_PHASE } from '../../valueSchedule.ts'
import { FILE } from '../dataset/format.ts'
import { trainingLogs } from '../restore.ts'
import { sources, type Source } from '../selection.ts'

type Game = ReturnType<ReturnType<typeof trainingLogs>['get']>
type Decision = Game['decisions'][number]
type Observe = (...args: [...Parameters<ReplayObserver>, Decision | undefined, Candidate[] | undefined, number[]?]) => void

// Whole-game fitting keeps both starts in the same split, including the original validation pairs.
export function bothStarts(source: Source) {
  const first = source.matchId - source.start

  return ([0, 1] as const).map(start => ({ ...source, start, matchId: first + start }))
}

export async function openSource(folder: string, wholeGame?: { featureVersion: number }) {
  const bytes = readFileSync(join(folder, FILE.SCHEDULE))
  const schedule = hash(bytes)
  const plan = JSON.parse(bytes.toString())
  assert.equal(plan.phase, VALUE_PHASE)
  assert.equal(plan.catalog, await catalogHash())
  assert.ok(!plan.compact && plan.temperature > 0)
  const logs = trainingLogs(folder, plan, schedule)
  const fixtures = sources(plan.fixtures, plan.extension?.start)
  const order = wholeGame ? fixtures.flatMap(bothStarts) : fixtures.filter(s => s.split === TRAINING_SPLIT.TRAIN)
  const identity = { schedule, policy: plan.policy, blocks: logs.blocks, count: order.length }

  function replay(spec: Source, observe: Observe) {
    const { fixture, start, matchId } = spec
    const game = logs.get(matchId)
    const { match, actions, decisions } = game
    assert.ok(match.matchId === matchId && match.seed === fixture.seed && match.startingPlayer === start)
    assert.ok(match.result && !match.error && (wholeGame || spec.split === TRAINING_SPLIT.TRAIN))
    const pair: BattleDecks = [plan.roster[fixture.a], plan.roster[fixture.b]]
    assert.deepEqual(match.deckIds, pair.map(d => d.id))
    const rng = decisionRandom(fixture.seed, match.startingPlayer)
    let index = 0
    replayMatch(pair, match, actions, false, (state, entry, next) => {
      const row = decisions[index]
      if (row?.step !== entry.step) return observe(state, entry, next, undefined, undefined)
      index++
      assert.equal(row.owner, entry.owner)
      assert.equal(row.turn, entry.turn)
      assert.equal(row.outOfTurn, state.active !== entry.owner)
      const draw = sampleAction(row.scores, plan.temperature, rng)
      assert.equal(draw.selected, row.selected)
      assert.equal(draw.oldLogProbability, row.oldLogProbability)
      if (!wholeGame && (row.sampled || row.outOfTurn)) return observe(state, entry, next, row, undefined)
      const { candidates, sampled } = policyActions(state, entry.owner, undefined, false, wholeGame?.featureVersion)
      assert.ok(sampled === row.sampled && candidates.length === row.scores.length && candidates.length >= 2)
      assert.deepEqual(groupIndices(candidates), row.groups)
      assert.deepEqual(JSON.parse(JSON.stringify(candidates[row.selected].action)), entry.action)
      observe(state, entry, next, row, candidates, draw.probabilities)
    })
    assert.equal(index, decisions.length)

    return game
  }

  return { identity, order, plan, replay }
}
