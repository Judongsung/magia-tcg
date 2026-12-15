import { FEATURE_VERSION } from '../../src/constants/ai/learning.ts'
import { createPositionScorer, evaluatePosition } from '../../src/game/ai/evaluate.ts'
import { chooseDefaultAction } from '../../src/game/ai/gameplay.ts'
import { FEATURE_NAMES, positionFeatures } from '../../src/game/ai/learning/features.ts'
import { TAUNT_FINISH_BEAM } from '../../src/game/ai/strategies/beam/config.ts'
import { createBeamStrategy } from '../../src/game/ai/strategies/beam/index.ts'

const MODEL_VERSION = 1
const ACTIVATION = { OUTPUT: 'sigmoid', HIDDEN: 'relu' } as const
export const VARIANT = { BASELINE: 'baseline', LEARNED: 'learned', MIXED: 'mixed' } as const
export const POINTS_PER_LOGIT = 10

interface Layer {
  inputs: number
  outputs: number
  weights: number[]
  bias: number[]
  activation: string
}

interface Model {
  modelVersion: number
  featureVersion: number
  columns: string[]
  mean: number[]
  inverseStd: number[]
  clip: number
  layers: Layer[]
}

function vector(values: number[], size: number) {
  if (!Array.isArray(values) || values.length !== size || !values.every(Number.isFinite)) throw new Error('Invalid model vector')
  const result = Float32Array.from(values)
  if (!result.every(Number.isFinite)) throw new Error('Model vector exceeds Float32 range')

  return result
}

// Only the log-odds are needed for ranking. Avoid rounding high probabilities to 1.
export function compileModel(model: Model) {
  if (model.modelVersion !== MODEL_VERSION || model.featureVersion !== FEATURE_VERSION ||
    JSON.stringify(model.columns) !== JSON.stringify(FEATURE_NAMES)) throw new Error('Incompatible AI feature schema')

  let width = FEATURE_NAMES.length
  const mean = vector(model.mean, width)
  const inverse = vector(model.inverseStd, width)
  const clip = model.clip
  if (!Number.isFinite(clip) || clip <= 0 || inverse.some(value => value < 0)) throw new Error('Invalid normalization')

  const layers = model.layers.map((layer, index) => {
    const { inputs, outputs, activation } = layer
    const last = index === model.layers.length - 1

    if (inputs !== width || !Number.isSafeInteger(outputs) || outputs < 1 || (last && outputs !== 1)
      || activation !== (last ? ACTIVATION.OUTPUT : ACTIVATION.HIDDEN)) throw new Error('Invalid network layer ' + index)
    width = outputs

    return { weights: vector(layer.weights, inputs * outputs), bias: vector(layer.bias, outputs), buffer: new Float32Array(outputs), last }
  })
  if (!layers.length) throw new Error('Missing output layer')

  const normalized = new Float32Array(mean.length)

  return (features: Float32Array) => {
    if (features.length !== mean.length) throw new Error('Invalid input width')
    for (let i = 0; i < normalized.length; i++) {
      normalized[i] = Math.min(clip, Math.max(-clip, Math.fround(features[i] - mean[i]) * inverse[i]))
    }

    let x = normalized
    for (const { weights, bias, buffer, last } of layers) {
      let k = 0
      for (let i = 0; i < buffer.length; i++) {
        let z = bias[i]

        for (let j = 0; j < x.length; j++) z += x[j] * weights[k++]
        buffer[i] = last ? z : Math.max(z, 0)
      }
      x = buffer
    }
    if (!Number.isFinite(x[0])) throw new Error('Non-finite value prediction')

    return x[0]
  }
}

export function evaluationPolicies(model: Model) {
  const predict = compileModel(model)
  const strategy = (mixed: boolean) => createBeamStrategy({
    ...TAUNT_FINISH_BEAM,
    createScorer(root, owner, profile, weights) {
      const original = mixed ? createPositionScorer(root, owner, profile, weights) : undefined

      return state => {
        if (state.result) return evaluatePosition(state, owner, profile, weights)
        const score = POINTS_PER_LOGIT * predict(positionFeatures(state, owner))

        return original ? (score + original(state)) / 2 : score
      }
    },
  })

  return {
    [VARIANT.BASELINE]: chooseDefaultAction,
    [VARIANT.LEARNED]: strategy(false),
    [VARIANT.MIXED]: strategy(true),
  }
}
