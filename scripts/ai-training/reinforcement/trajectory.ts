import { BATTLE_PHASE } from '../../../src/constants/battle/rules.ts'
import type { BattleState, PlayerIndex } from '../../../src/game/battle/types.ts'
import type { Model } from '../model.ts'
import { groupIndices, policyActions } from '../policy/actions.ts'
import { policyScorer, policyStrategy } from '../policy/strategy.ts'
import { entityInputs, entityOptions, type Entities } from '../policy/entities.ts'
import { reward, type Random } from '../selfplay/turn.ts'
import { checkBatchScores, needsCpuScore, sampleAction, scoreError, SCORE_TOLERANCE, trainedEntities } from './sampling.ts'

export const VARIANT = { CONTROL: 'greedy', SAMPLE: 'sample' } as const
export type InferenceInput = { rows: number[]; entities: Entities }
export type BatchScore = (input: InferenceInput, step: number, owner: PlayerIndex) => Promise<number[]>
const ONGOING = 0

interface Outcome {
  owner: PlayerIndex
  terminal: boolean
  reward: number
}

export function creditResult(decisions: Outcome[], winner: PlayerIndex | null) {
  const credited = new Set<PlayerIndex>()
  for (let i = decisions.length - 1; i >= 0; i--) {
    const decision = decisions[i]
    if (credited.has(decision.owner)) continue
    decision.terminal = true
    decision.reward = reward(winner, decision.owner)
    credited.add(decision.owner)
  }
}

export function episodeSampler(model: Model, temperature: number, boundary?: { checks: number; changed: number; maxError: number }) {
  const width = model.context?.entities?.observation?.columns.length
  if (!width) throw new Error('Expected a policy with E9 state observations')
  const score = policyScorer(model)
  const fallback = policyStrategy(model)

  return (rng: Random, recordedScores?: number[][]) => {
    const unknown = new Set<string>()
    const decisions: ReturnType<typeof record>[] = []
    let forced = 0

    function record(state: BattleState, owner: PlayerIndex, step: number,
      candidates: ReturnType<typeof policyActions>['candidates'], sampled: boolean, input: InferenceInput, scores: number[]) {
      const { greedy, selected, probabilities, entropy, oldLogProbability } = sampleAction(scores, temperature, rng)
      const groups = groupIndices(candidates)
      const sourceMass = probabilities.reduce((v, p, i) => groups[i] === groups[greedy] ? v + p : v, 0)

      return {
        step, turn: state.turn, owner, outOfTurn: state.active !== owner, sampled, groups, selected, greedy,
        oldLogProbability, entropy, topProbability: probabilities[greedy], sourceMass,
        scores, ...input, reward: ONGOING, terminal: false,
      }
    }

    function options(state: BattleState, owner: PlayerIndex, step: number) {
      if (state.phase === BATTLE_PHASE.MULLIGAN) return { action: fallback(state, owner) }
      const { candidates, sampled } = policyActions(state, owner, undefined, false, model.featureVersion)
      if (!candidates.length) throw new Error('Missing policy actions at step ' + step)
      if (candidates.length === 1) {
        forced++
        return { action: candidates[0].action }
      }

      function select(input: InferenceInput, scores: number[]) {
        const item = record(state, owner, step, candidates, sampled, input, scores)
        decisions.push(item)

        return candidates[item.selected].action
      }

      return { candidates, select }
    }

    function prepare(rows: Int8Array, entities: Entities): InferenceInput {
      return { rows: Array.from(rows), entities: trainedEntities(entities, width!, unknown) }
    }

    function choose(state: BattleState, owner: PlayerIndex, step: number) {
      const choice = options(state, owner, step)
      if (!choice.candidates) return choice.action
      const { rows, entities, scores } = score(state, owner, choice.candidates)
      const actual = recordedScores
        ? checkBatchScores(scores, recordedScores[decisions.length], temperature, rng, step)
        : scores

      return choice.select(prepare(rows, entities!), actual)
    }

    async function chooseBatched(state: BattleState, owner: PlayerIndex, step: number, predict: BatchScore, greedy = false) {
      const choice = options(state, owner, step)
      if (!choice.candidates) return choice.action
      const { rows, entities } = entityInputs(state, owner, choice.candidates, ...entityOptions(model.context!.entities))
      const input = prepare(rows, entities)
      let scores = await predict(input, step, owner)
      if (needsCpuScore(scores, temperature, greedy ? undefined : rng)) {
        const cpu = score(state, owner, choice.candidates).scores
        const error = scoreError(cpu, scores)
        if (!(error < SCORE_TOLERANCE)) throw new Error('DirectML boundary score mismatch at step ' + step)
        if (boundary) {
          boundary.checks++
          boundary.maxError = Math.max(boundary.maxError, error)
          if (cpu.indexOf(Math.max(...cpu)) !== scores.indexOf(Math.max(...scores))) boundary.changed++
        }
        scores = cpu
      }
      if (greedy) return choice.candidates[scores.indexOf(Math.max(...scores))].action

      return choice.select(input, scores)
    }

    function finish(winner: PlayerIndex | null) {
      creditResult(decisions, winner)

      return { decisions, forced, unknown: [...unknown].sort() }
    }

    return { choose, chooseBatched, finish }
  }
}

export type Trajectory = ReturnType<ReturnType<ReturnType<typeof episodeSampler>>['finish']>
