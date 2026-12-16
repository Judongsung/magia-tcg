import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { BATTLE_PHASE, PLAYER_INDICES } from '../../../src/constants/battle/rules.ts'
import { TRAINING_SPLIT } from '../../../src/constants/ai/learning.ts'
import { applyBattleAction, type BattleState, type PlayerIndex } from '../../../src/game/battle/index.ts'
import { createSimulationBattle } from '../../../src/game/battle/setup/setup.ts'
import { decisionOwner } from '../../../src/game/ai/search.ts'
import { randomIndex, shuffle } from '../../../src/game/battle/random.ts'
import { MAX_ACTIONS } from '../../ai-simulation/matches/match.ts'
import { groupIndices, policyActions } from '../policy/actions.ts'
import { COUNT_VERSION } from '../policy/features.ts'
import { PAIRED_SEEDS } from '../policy/rollout.ts'
import { deriveSeed, rolloutSeeds } from '../policy/seeds.ts'
import { policyScorer, policyStrategy } from '../policy/strategy.ts'
import type { Model } from '../model.ts'
import { alternatives, decisionRandom, expandedOrder, reward, rollout, turnBoundary, valueEncoder, type Outcome } from './turn.ts'
import type { Member } from '../diversity/pool.ts'
import type { trainingSchedule } from '../diversity/schedule.ts'

export type Fixture = ReturnType<typeof trainingSchedule>[number]
type Checkpoint = ReturnType<typeof checkpoint>

export const SETTINGS = {
  positionsPerGame: 3, candidates: 4, worlds: PAIRED_SEEDS,
  explorePercent: 8, priorEvery: 4, progress: 20,
} as const
const PERCENT = 100
export const EXPANDED_WIDTH = 2 * SETTINGS.candidates
type RecordedBranch = {
  indices: number[]; seeds: number[]; outcomes: Outcome[][]; turn: number; owner: PlayerIndex
  groups: number[]; scores: number[]; rows: number[]; actions: unknown[]
}

export function checkpoint(path: string) {
  const bytes = readFileSync(path)
  const model: Model = JSON.parse(bytes.toString())

  return { model, policy: policyStrategy(model), hash: createHash('sha256').update(bytes).digest('hex') }
}

export function createCollector(pool: Member[], current: Checkpoint, prior?: Checkpoint) {
  const score = policyScorer(current.model)
  const value = valueEncoder(current.model)
  const decks = new Map(pool.map(({ deck }) => [deck.id, deck]))

  function play({ deckIds, seed, split }: Fixture, index: number, startingPlayer: PlayerIndex, consumed: Set<number>,
    recorded?: RecordedBranch[]) {
    const random = decisionRandom(seed, startingPlayer)
    const [left, right] = deckIds.map(id => decks.get(id))
    assert.ok(left && right)
    // Keep the older policy on the same seat across both opening orders.
    const frozenSide = prior && split === TRAINING_SPLIT.TRAIN && index % SETTINGS.priorEvery === 0
      ? PLAYER_INDICES[(index / SETTINGS.priorEvery) % PLAYER_INDICES.length] : null
    const follow = PLAYER_INDICES.map(side => prior && side === frozenSide ? prior.policy : current.policy)
    let state = createSimulationBattle([left, right], seed, startingPlayer)
    const turns: { turn: number; owner: PlayerIndex; features: number[] }[] = []
    const positions: BattleState[] = []
    let steps = 0
    let explored = 0

    while (!state.result) {
      if (++steps > MAX_ACTIONS) throw new Error('Self-play action limit at seed ' + seed)
      const owner = state.phase === BATTLE_PHASE.MULLIGAN ? (state.players[0].mulliganDone ? 1 : 0) : decisionOwner(state)
      const ordinary = state.phase === BATTLE_PHASE.PLAYING && turnBoundary(state)
      if (ordinary && turns.at(-1)?.turn !== state.turn) {
        turns.push({ turn: state.turn, owner, features: value.features(state) })
      }

      let action
      if (ordinary && owner !== frozenSide) {
        const { candidates } = policyActions(state, owner, undefined, false, current.model.featureVersion)
        if (candidates.length > 1) {
          positions.push(state)
          const { scores } = score(state, owner, candidates)
          let selected = scores.indexOf(Math.max(...scores))
          if (split === TRAINING_SPLIT.TRAIN && randomIndex(random, PERCENT) < SETTINGS.explorePercent) {
            const options = alternatives(scores, groupIndices(candidates), SETTINGS.candidates, random)
            selected = options[1 + randomIndex(random, options.length - 1)]
            explored++
          }
          action = candidates[selected].action
        } else action = candidates[0]?.action
      } else action = follow[owner](state, owner)
      if (!action) throw new Error('Missing self-play action at seed ' + seed)
      state = applyBattleAction(state, owner, action)
    }

    shuffle(random, positions)
    const branches = positions.slice(0, SETTINGS.positionsPerGame).map((position, n) => {
      const { candidates } = policyActions(position, position.active, undefined, false, current.model.featureVersion)
      const { rows, scores } = score(position, position.active, candidates)
      const groups = groupIndices(candidates)
      const saved = recorded?.[n]
      if (recorded) assert.ok(saved, 'Missing recorded branch')
      if (saved) {
        assert.equal(saved.indices.length, Math.min(SETTINGS.candidates, scores.length))
        assert.equal(position.turn, saved.turn)
        assert.equal(position.active, saved.owner)
        assert.deepEqual(groups, saved.groups)
        assert.deepEqual(scores, saved.scores)
        assert.deepEqual([...rows], saved.rows)
        assert.deepEqual(JSON.parse(JSON.stringify(saved.indices.map(i => candidates[i].action))), saved.actions)
      }
      const indices = saved
        ? expandedOrder(scores, groups, EXPANDED_WIDTH, decisionRandom(deriveSeed(seed, n), startingPlayer), saved.indices)
        : alternatives(scores, groups, SETTINGS.candidates, random, undefined,
          current.model.featureVersion >= COUNT_VERSION ? candidates : undefined)
      const actions = indices.map(i => candidates[i].action)
      const seeds = saved?.seeds ?? rolloutSeeds(random, SETTINGS.worlds, consumed)
      const extra = actions.slice(saved?.indices.length ?? 0)
      const fresh = extra.length ? rollout(position, extra, seeds, follow, value.features) : seeds.map(() => [])
      const outcomes = saved ? fresh.map((row, i) => [...saved.outcomes[i], ...row]) : fresh

      return { turn: position.turn, owner: position.active, groups, indices, actions, seeds, outcomes, scores, rows: [...rows] }
    })
    const winner = state.result.winner
    const samples = turns.map(row => ({ ...row, reward: reward(winner, row.owner) }))

    return { deckIds, seed, split, startingPlayer, frozenSide, steps, explored, winner, samples, branches }
  }

  return { play, columns: value.columns }
}
