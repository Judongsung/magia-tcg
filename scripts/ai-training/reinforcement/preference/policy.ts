import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dense, vector } from '../../model.ts'
import { policyStrategy, type policyScorer } from '../../policy/strategy.ts'
import { checkpoint } from '../../selfplay/game.ts'
import { hash } from '../planGeneration.ts'
import { frozenFeatures } from './features.ts'

const VERSION = 1
type Projection = { mean: number[]; inverse: number[]; weights: number[] }
interface Head {
  version: number
  policy: string
  rank: number
  rawWidth: number
  clip: number
  layers: [Projection, Projection]
  bias: number[]
}

export function correction(head: Head) {
  const { rank, clip, layers } = head
  assert.ok(head.version === VERSION && Number.isSafeInteger(rank) && rank > 0 && Number.isFinite(clip) && clip > 0)
  assert.equal(layers.length, 2)
  const [action, state] = layers.map((layer, i) => {
    const n = layer.mean.length
    const mean = vector(layer.mean, n)
    const inverse = vector(layer.inverse, n)
    assert.ok(inverse.every(v => v >= 0))
    const projection = { weights: vector(layer.weights, n * rank), bias: i ? vector(head.bias, rank) : new Float32Array(rank),
      buffer: new Float32Array(rank), last: true }
    const normalized = new Float32Array(n)

    return (values: number[]) => {
      assert.equal(values.length, n)
      for (let j = 0; j < n; j++) {
        normalized[j] = Math.max(-clip, Math.min(clip, Math.fround(values[j] - mean[j]) * inverse[j]))
      }

      return dense(projection, normalized)
    }
  })

  return (scores: number[], arms: number[][], shared: number[]) => {
    assert.equal(scores.length, arms.length)
    const gate = state(shared)

    return scores.map((logit, i) => {
      const h = action(arms[i])
      for (let k = 0; k < rank; k++) logit += h[k] * gate[k]
      assert.ok(Number.isFinite(logit))

      return logit
    })
  }
}

export function preferencePolicy(actor: ReturnType<typeof checkpoint>, path: string) {
  const bytes = readFileSync(path)
  const head: Head = JSON.parse(bytes.toString())
  assert.equal(head.policy, actor.hash)
  const encoder = frozenFeatures(actor.model)
  assert.equal(head.rawWidth, encoder.rawWidth)
  const adjust = correction(head)
  const score: ReturnType<typeof policyScorer> = (state, owner, candidates) => {
    const { rows, entities, scores, arms, shared } = encoder.extract(state, owner, candidates)

    return { rows, entities, scores: adjust(scores, arms, shared) }
  }

  return { score, choose: policyStrategy(actor.model, score), hash: hash(bytes) }
}
