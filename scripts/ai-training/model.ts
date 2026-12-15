const MODEL_VERSION = 1
export const ACTIVATION = { OUTPUT: 'sigmoid', POLICY: 'linear', HIDDEN: 'relu' } as const

interface Layer {
  inputs: number
  outputs: number
  weights: number[]
  bias: number[]
  activation: string
}

export interface Model {
  modelVersion: number
  featureVersion: number
  columns: string[]
  mean: number[]
  inverseStd: number[]
  clip: number
  layers: Layer[]
  calibration?: { scale: number; bias: number }
}

function vector(values: number[], size: number) {
  if (!Array.isArray(values) || values.length !== size || !values.every(Number.isFinite)) throw new Error('Invalid model vector')
  const result = Float32Array.from(values)
  if (!result.every(Number.isFinite)) throw new Error('Model vector exceeds Float32 range')

  return result
}

// Return the raw network output before any fixed heuristic offset or sigmoid.
export function compile(model: Model, version: number, columns: readonly string[], output: string = ACTIVATION.OUTPUT) {
  if (model.modelVersion !== MODEL_VERSION || model.featureVersion !== version ||
    JSON.stringify(model.columns) !== JSON.stringify(columns)) throw new Error('Incompatible AI feature schema')

  let width = columns.length
  const mean = vector(model.mean, width)
  const inverse = vector(model.inverseStd, width)
  const clip = model.clip
  if (!Number.isFinite(clip) || clip <= 0 || inverse.some(value => value < 0)) throw new Error('Invalid normalization')

  const layers = model.layers.map((layer, index) => {
    const { inputs, outputs, activation } = layer
    const last = index === model.layers.length - 1

    if (inputs !== width || !Number.isSafeInteger(outputs) || outputs < 1 || (last && outputs !== 1)
      || activation !== (last ? output : ACTIVATION.HIDDEN)) throw new Error('Invalid network layer ' + index)
    width = outputs

    return { weights: vector(layer.weights, inputs * outputs), bias: vector(layer.bias, outputs), buffer: new Float32Array(outputs), last }
  })
  if (!layers.length) throw new Error('Missing output layer')

  const normalized = new Float32Array(mean.length)

  return (features: Float32Array | Int8Array) => {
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
