import { dense, vector, type EntitySpec } from '../model.ts'
import { BOARD_COLUMNS, ENTITY_COLUMNS, zoneCount, type Entities } from './entities.ts'

const METHOD = { MEAN: 'mean', ATTENTION: 'attention', TOKEN_MLP: 'token-mlp' } as const
const ACTION_ROLES = 3
const EXPANSION = 2

function linear(weights: number[], inputs: number, outputs: number, relu = false) {
  const layer = { weights: vector(weights, inputs * outputs), bias: new Float32Array(outputs),
    buffer: new Float32Array(outputs), last: !relu }

  return (input: Float32Array) => dense(layer, input)
}

function add(row: Float32Array, other: Float32Array) {
  for (let i = 0; i < row.length; i++) row[i] += other[i]

  return row
}

function normalize(row: Float32Array, epsilon: number) {
  let mean = 0
  for (const x of row) mean += x / row.length
  let variance = 0
  for (const x of row) variance += (x - mean) ** 2 / row.length
  const scale = 1 / Math.sqrt(variance + epsilon)

  return row.map(x => (x - mean) * scale)
}

// All tokens here are real. Padding is only needed for batched training.
function transformer({ matrices, width, heads, epsilon, method }: EntitySpec) {
  const size = width / heads
  const scale = 1 / Math.sqrt(size)
  const expand = linear(matrices[4], width, width * EXPANSION, true)
  const shrink = linear(matrices[5], width * EXPANSION, width)
  if (method === METHOD.TOKEN_MLP) {
    const first = linear(matrices[2], width, width * EXPANSION, true)
    const second = linear(matrices[3], width * EXPANSION, width)

    return (tokens: Float32Array[]) => {
      for (const token of tokens) {
        add(token, second(first(normalize(token, epsilon))))
        add(token, shrink(expand(normalize(token, epsilon))))
      }
    }
  }
  const qkv = linear(matrices[2], width, width * 3)
  const output = linear(matrices[3], width, width)

  return (tokens: Float32Array[]) => {
    const rows = tokens.map(token => qkv(normalize(token, epsilon)).slice())
    const scores = new Float64Array(rows.length)
    const mixed = new Float32Array(width)

    for (const [i, query] of rows.entries()) {
      for (let start = 0; start < width; start += size) {
        let peak = -Infinity
        for (let j = 0; j < rows.length; j++) {
          let dot = 0
          for (let k = start; k < start + size; k++) dot += query[k] * rows[j][width + k]
          scores[j] = dot * scale
          peak = Math.max(peak, scores[j])
        }
        let total = 0
        for (let j = 0; j < rows.length; j++) {
          scores[j] = Math.exp(scores[j] - peak)
          total += scores[j]
        }
        for (let k = start; k < start + size; k++) {
          let sum = 0
          for (let j = 0; j < rows.length; j++) sum += scores[j] * rows[j][2 * width + k]
          mixed[k] = sum / total
        }
      }
      const token = add(tokens[i], output(mixed))
      add(token, shrink(expand(normalize(token, epsilon))))
    }
  }
}

export function compileEntities(spec: EntitySpec, hidden: number) {
  const { width, heads, epsilon, matrices, method } = spec
  const schema = JSON.stringify(spec.columns)
  if (!Number.isSafeInteger(width) || width <= 0 || !Number.isSafeInteger(heads) || heads <= 0 || width % heads ||
    !Number.isFinite(epsilon) || epsilon <= 0 || !Object.values<string>(METHOD).includes(method) ||
    matrices.length !== (method === METHOD.MEAN ? 2 : 6) ||
    ![BOARD_COLUMNS, ENTITY_COLUMNS].some(columns => JSON.stringify(columns) === schema)) {
    throw new Error('Invalid entity model')
  }
  const shared = zoneCount(spec.columns)
  const inputs = (shared + ACTION_ROLES) * width
  const embed = linear(matrices[0], spec.columns.length, width, true)
  const project = linear(matrices[1], inputs, hidden)
  const transform = method === METHOD.MEAN ? undefined : transformer(spec)

  return (data: Entities | undefined, count: number) => {
    if (!data || data.refs.length !== count || data.zones.length !== shared) throw new Error('Missing policy entities')
    const tokens = data.tokens.map(values => {
      if (values.length !== spec.columns.length) throw new Error('Entity schema mismatch')

      return embed(Float32Array.from(values)).slice()
    })
    transform?.(tokens)
    const input = new Float32Array(inputs)

    function average(indices: number[], offset: number) {
      for (const id of indices) {
        const token = tokens[id]
        for (let k = 0; k < width; k++) input[offset + k] += token[k] / indices.length
      }
    }

    data.zones.forEach((zone, i) => average(zone, i * width))

    return data.refs.map(([source, slot, ...targets]) => {
      input.fill(0, shared * width)
      if (source >= 0) input.set(tokens[source], shared * width)
      if (slot >= 0) input.set(tokens[slot], (shared + 1) * width)
      average(targets, (shared + 2) * width)

      return project(input).slice()
    })
  }
}
