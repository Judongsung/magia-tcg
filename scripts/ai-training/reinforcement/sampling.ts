import { randomIndex } from '../../../src/game/battle/random.ts'
import type { Entities } from '../policy/entities.ts'
import type { Random } from '../selfplay/turn.ts'

const RANGE = 2 ** 32
export const SCORE_TOLERANCE = 1e-4

export function sampleAction(scores: number[], temperature: number, rng: Random) {
  if (!scores.length || !scores.every(Number.isFinite) || !Number.isFinite(temperature) || temperature <= 0) {
    throw new Error('Expected finite policy scores and positive temperature')
  }

  const best = Math.max(...scores)
  const greedy = scores.indexOf(best)
  const weights = scores.map(score => Math.exp((score - best) / temperature))
  const sum = weights.reduce((a, b) => a + b)
  const probabilities = weights.map(w => w / sum)
  const entropy = probabilities.reduce((v, p) => p ? v - p * Math.log(p) : v, 0)
  let draw = randomIndex(rng, RANGE) / RANGE * sum
  for (const [selected, weight] of weights.entries()) {
    draw -= weight
    if (draw < 0) {
      const margin = Math.min(-draw, draw + weight) / sum

      return { greedy, selected, probabilities, entropy, oldLogProbability: Math.log(probabilities[selected]), margin }
    }
  }

  throw new Error('Sampling exceeded policy mass')
}

// Two logits can drift in opposite directions. A sampled boundary can move even with a stable argmax.
export function needsCpuScore(scores: number[], temperature: number, rng?: Random) {
  const best = Math.max(...scores)
  const first = scores.indexOf(best)
  if (scores.some((v, i) => i !== first && best - v <= 2 * SCORE_TOLERANCE)) return true

  return !!rng && sampleAction(scores, temperature, { ...rng }).margin <= SCORE_TOLERANCE / temperature
}

export function scoreError(cpu: number[], gpu: number[]) {
  if (cpu.length !== gpu.length) return Infinity

  return Math.max(...cpu.map((v, i) => Math.abs(v - gpu[i])))
}

// Replay samples with the original behavior distribution after checking the independent CPU prediction.
export function checkBatchScores(scores: number[], recorded: number[] | undefined, temperature: number, rng: Random, step: number) {
  if (!recorded || !(scoreError(scores, recorded) < SCORE_TOLERANCE)) {
    throw new Error('DirectML score mismatch at step ' + step)
  }
  const cpu = sampleAction(scores, temperature, { ...rng })
  const gpu = sampleAction(recorded, temperature, { ...rng })
  if (cpu.selected !== gpu.selected || cpu.greedy !== gpu.greedy ||
    Math.abs(cpu.oldLogProbability - gpu.oldLogProbability) >= SCORE_TOLERANCE) {
    throw new Error('DirectML decision mismatch at step ' + step)
  }

  return recorded
}

// Unseen paths have zero weight at inference. Preserve their names separately
// without letting the order of previously played matches change training inputs.
export function trainedEntities(entities: Entities, width: number, unknown: Set<string>) {
  const { untrainedColumns, state, ...base } = entities
  if (!state || !Number.isInteger(width) || width <= 0) throw new Error('Missing state observation schema')
  const rows: NonNullable<Entities['state']> = []
  for (const [token, fields] of state) {
    const kept: number[] = []
    for (let i = 0; i < fields.length; i += 2) {
      const key = fields[i]
      if (key < width) kept.push(key, fields[i + 1])
      else {
        const name = untrainedColumns?.[key - width]
        if (!name) throw new Error('Unknown observation column ' + key)
        unknown.add(name)
      }
    }
    if (kept.length) rows.push([token, kept])
  }

  return { ...base, state: rows }
}
