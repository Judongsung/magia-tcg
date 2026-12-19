import { BATTLE_FIELD } from '../../../src/constants/battle/rules.ts'
import { decisionOwner } from '../../../src/game/ai/search.ts'
import { planningPosition } from '../../../src/game/ai/planning.ts'
import { strategyFor } from '../../../src/game/ai/strategy.ts'
import { TURN_FEATURE_NAMES, turnFeaturesFromView } from '../../../src/game/ai/learning/turnFeatures.ts'
import { applyBattleAction, type BattleAction, type BattleState, type PlayerIndex } from '../../../src/game/battle/index.ts'
import { randomIndex } from '../../../src/game/battle/random.ts'
import { MAX_ACTIONS } from '../../ai-simulation/matches/match.ts'
import type { Model } from '../model.ts'
import { selectionCount } from '../policy/selectionCounts.ts'
import { groupIndices, policyActions, type Candidate } from '../policy/actions.ts'
import { encodeView } from '../policy/features.ts'
import { entitiesFromView, entityOptions } from '../policy/entities.ts'
import { cardSelections } from '../policy/selectedCards.ts'
import { contextEncoder } from '../policy/pool.ts'
import { sampleWorld } from '../policy/rollout.ts'
import type { policyStrategy } from '../policy/strategy.ts'

export type Policy = ReturnType<typeof policyStrategy>
export type Random = { randomState: number }
export type Outcome = number | number[]
export const REWARD = { WIN: 1, LOSS: -1, DRAW: 0 } as const
const RNG_SALT = 0xb1ac723d

export function decisionRandom(seed: number, startingPlayer: PlayerIndex) {
  return { randomState: ((seed ^ RNG_SALT ^ startingPlayer) >>> 0) || RNG_SALT }
}

export function reward(winner: PlayerIndex | null, owner: PlayerIndex) {
  if (winner === null) return REWARD.DRAW

  return winner === owner ? REWARD.WIN : REWARD.LOSS
}

export function turnBoundary(state: BattleState) {
  return !state.pendingChoice && !state.pendingSummon && !state.result
}

// Both heads use the same first layer. The extra public turn features and the
// value head are used only while making training targets.
export function valueEncoder(model: Model) {
  const { encode, width } = contextEncoder(model)
  const columns = [...TURN_FEATURE_NAMES, ...Array.from({ length: width }, (_, i) => 'context.' + i)]

  function features(state: BattleState) {
    if (!turnBoundary(state)) throw new Error('Value requested before turn-start effects settled')
    const owner = state.active
    const player = state.players[owner]
    const profile = strategyFor(player.strategyId ?? player.deckId)
    const { view } = planningPosition(state, owner)
    const { candidates } = policyActions(state, owner, undefined, false, model.featureVersion)
    const selected = model.context?.cards && cardSelections()
    const spec = model.context?.entities
    const objects = spec && entitiesFromView(view, owner, candidates, ...entityOptions(spec))
    const inputs = objects?.rows ?? encodeView(view, owner, candidates, model.featureVersion, selected)
    const { context } = encode(inputs, groupIndices(candidates), selected, objects?.entities)

    return [...turnFeaturesFromView(view, owner, profile), ...context]
  }

  return { columns, features }
}

export function nextOwnTurn(start: BattleState, action: BattleAction, follow: readonly Policy[], features: (state: BattleState) => number[]): Outcome {
  const owner = start.active
  if (!turnBoundary(start)) throw new Error('Expected an ordinary turn decision')
  let state = applyBattleAction(start, owner, action)

  for (let step = 1; step <= MAX_ACTIONS; step++) {
    if (state.result) return reward(state.result.winner, owner)
    if (state.turn > start.turn && state.active === owner && turnBoundary(state)) return features(state)

    const side = decisionOwner(state)
    const next = follow[side](state, side)
    if (!next) throw new Error('Missing follow-up action at turn ' + state.turn)
    state.history.length = 0
    state = applyBattleAction(state, side, next)
  }
  throw new Error('Next-turn rollout exceeded action limit')
}

// For training only, vary the number selected without changing the card or its slot.
// Use the best-ranked representative of each count, so large buckets do not dominate.
function countPair(candidates: Candidate[], groups: number[], ranked: number[], rng: Random) {
  const byPlacement = new Map<string, Map<number, number>>()

  for (const i of ranked) {
    const count = selectionCount(candidates[i])
    if (count === undefined) continue
    const { action } = candidates[i]
    const key = [groups[i], BATTLE_FIELD.SLOT in action ? action.slot : undefined].join('/')
    const picks = byPlacement.get(key) ?? new Map<number, number>()
    if (!picks.has(count)) picks.set(count, i)
    byPlacement.set(key, picks)
  }

  for (const picks of byPlacement.values()) {
    if (picks.size < 2) continue
    const [first, ...others] = picks.values()

    return [first, others[randomIndex(rng, others.length)]]
  }
}

export function alternatives(scores: number[], groups: number[], count: number, rng: Random, prefix?: number[],
  candidates?: Candidate[]) {
  const ranked = scores.map((_, i) => i).sort((a, b) => scores[b] - scores[a])
  const selected = prefix ? [...prefix] : [ranked[0]]
  for (const index of ranked) {
    if (selected.length >= count - 1) break
    if (!selected.some(i => groups[i] === groups[index])) selected.push(index)
  }
  if (candidates && !prefix && count >= 3) {
    const pair = countPair(candidates, groups, ranked, rng)
    if (pair) {
      const keep = selected.includes(pair[0]) ? selected : selected.slice(0, count - pair.length)

      return [...new Set([...keep, ...pair, ...ranked])].slice(0, count)
    }
  }
  // Leave one exploration slot for a low-ranked move or another target.
  const others = ranked.filter(i => !selected.includes(i))
  if (others.length) selected.push(others.splice(randomIndex(rng, others.length), 1)[0])

  return [...selected, ...others].slice(0, count)
}

// The first prefix is recorded, the second is sampled, the suffix covers every remaining action.
export function expandedOrder(scores: number[], groups: number[], count: number, rng: Random, prefix: number[]) {
  const selected = new Set(prefix)
  if (selected.size !== prefix.length || prefix.length > count ||
      prefix.some(i => !Number.isInteger(i) || i < 0 || i >= scores.length)) {
    throw new Error('Invalid candidate prefix')
  }
  const indices = alternatives(scores, groups, count, rng, prefix)
  const included = new Set(indices)
  for (const i of scores.keys()) if (!included.has(i)) indices.push(i)

  return indices
}

export function rollout(state: BattleState, actions: BattleAction[], seeds: number[], follow: readonly Policy[],
  features: (state: BattleState) => number[]) {
  return seeds.map(seed => {
    const world = sampleWorld(state, seed)

    return actions.map(action => nextOwnTurn(world, action, follow, features))
  })
}
