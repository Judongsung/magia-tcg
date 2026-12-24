import { ACTIVATION, dense, prepare, vector, type Model } from '../model.ts'
import { CONTEXT_VERSIONS, policyColumns } from './features.ts'
import { compileCards } from './cardEncoder.ts'
import { compileActionAttention, compileEntities } from './attention.ts'
import type { Entities } from './entities.ts'
import type { CardSelections } from './selectedCards.ts'

export const POOL = { MEAN: 'mean', SOURCE_MEAN: 'source-mean', SOURCE_MAX: 'source-max' } as const

export function pool(rows: Float32Array[], groups: number[], method: string) {
  if (!rows.length || rows.length !== groups.length) throw new Error('Invalid context shape')
  const width = rows[0].length
  const useMax = method === POOL.SOURCE_MAX
  const buckets = new Map<number, { values: Float64Array; count: number }>()
  for (const [index, row] of rows.entries()) {
    const key = method === POOL.MEAN ? 0 : groups[index]
    let bucket = buckets.get(key)
    if (!bucket) {
      bucket = { values: new Float64Array(width), count: 0 }
      buckets.set(key, bucket)
    }
    bucket.count++
    const { values } = bucket
    for (let j = 0; j < width; j++) {
      values[j] = useMax ? Math.max(values[j], row[j]) : values[j] + row[j]
    }
  }
  const result = new Float64Array(useMax ? 2 * width : width)
  for (const { values, count } of buckets.values()) {
    for (let j = 0; j < width; j++) {
      result[j] += (useMax ? values[j] : values[j] / count) / buckets.size
      if (useMax) result[j + width] = Math.max(result[j + width], values[j])
    }
  }

  return Float32Array.from(result)
}

export function contextEncoder(model: Model) {
  if (!CONTEXT_VERSIONS.includes(model.featureVersion)) throw new Error('Invalid policy context version')
  const columns = policyColumns(model.featureVersion)
  const { layers, normalize } = prepare(model, model.featureVersion, columns, ACTIVATION.POLICY)
  const spec = model.context
  if (!spec || !Object.values<string>(POOL).includes(spec.method) || layers.length !== 3) throw new Error('Invalid policy context')
  const [first, second, last] = layers
  const method = spec.method
  const width = first.buffer.length * (spec.method === POOL.SOURCE_MAX ? 2 : 1)
  const projection = {
    weights: vector(spec.weights, width * second.buffer.length),
    bias: new Float32Array(second.buffer.length), buffer: new Float32Array(second.buffer.length), last: true,
  }

  const cards = spec.cards && compileCards(spec.cards, first.buffer.length)
  if (cards && spec.entities) throw new Error('Multiple policy encoders')
  const objects = spec.entities && compileEntities(spec.entities, first.buffer.length)

  function encode(inputs: Int8Array, groups: number[], selections?: CardSelections, entities?: Entities) {
    const size = columns.length
    if (inputs.length !== groups.length * size) throw new Error('Incomplete policy decision')
    if (!groups.length) throw new Error('Empty policy context')
    const encoded = objects?.(entities, groups.length)
    const offsets = encoded?.offsets ?? cards?.(selections, groups.length)
    const rows = groups.map((_, i) => dense(first, normalize(inputs.subarray(i * size, (i + 1) * size)), offsets?.[i]).slice())

    return { rows, context: pool(rows, groups, method), tokens: encoded?.tokens, zones: encoded?.zones }
  }

  return { encode, normalize, width, second, last, projection }
}

// One call covers exactly one decision. The shared projection is added before ReLU.
export function compileContext(model: Model) {
  const { encode, second, last, projection } = contextEncoder(model)
  const spec = model.context?.entities
  const mix = spec && compileActionAttention(spec, second.buffer.length)
  const raw = { ...second, last: true }

  return (inputs: Int8Array, groups: number[], selections?: CardSelections, entities?: Entities) => {
    if (!groups.length && !inputs.length) return []
    const { rows, context, tokens } = encode(inputs, groups, selections, entities)
    const offset = dense(projection, context)
    if (mix && tokens) {
      const actions = rows.map(row => dense(raw, row, offset).slice())
      mix(actions, tokens)

      return actions.map(action => {
        for (let i = 0; i < action.length; i++) action[i] = Math.max(0, action[i])

        return score(action)
      })
    }

    return rows.map(row => score(dense(second, row, offset)))
  }

  function score(row: Float32Array) {
    const value = dense(last, row)[0]
    if (!Number.isFinite(value)) throw new Error('Non-finite policy prediction')

    return value
  }
}
