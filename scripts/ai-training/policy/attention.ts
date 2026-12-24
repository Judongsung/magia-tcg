import { dense, vector, type EntitySpec } from '../model.ts'
import { ATTACK_COLUMNS, BOARD_COLUMNS, ENTITY_COLUMNS, RELATION_COLUMNS, zoneCount, type Entities } from './entities.ts'
import { ATTACK_EDGE_TYPES, DEFINITION_EDGE_TYPES, EDGE_TYPES, STATE_EDGE_TYPES, type RelationEdge } from './relations.ts'
import { STATE_VERSION } from './observation.ts'
import { EFFECT_EDGE, E12_EDGE_TYPES, isSpatial, OBJECT_EDGE_TYPES, SPATIAL_EDGE_TYPES, spatialEdges } from './spatial.ts'
import { DEFINITION_VERSION, OBJECT_VERSION } from './definitions.ts'

const METHOD = { MEAN: 'mean', ATTENTION: 'attention', TOKEN_MLP: 'token-mlp' } as const
const ACTION_ROLES = 3
const EXPANSION = 2

// Preserve the exact old mean until the residual projection learns a correction.
export function compileZonePooling(spec: NonNullable<EntitySpec['zonePooling']>, zones: number, width: number,
  heads: number, epsilon: number) {
  const queries = vector(spec.queries, zones * width)
  const depth = width / heads
  const features = new Float32Array(width + 1 + heads)
  const project = linear(spec.output, features.length, width)

  return (zone: number, ids: number[], tokens: Float32Array[], mean: Float32Array) => {
    if (!ids.length) return
    const keys = ids.map(id => normalize(tokens[id], epsilon))
    const scores = new Float64Array(ids.length)
    features.fill(0)
    features[width] = Math.log1p(ids.length)
    for (let h = 0; h < heads; h++) {
      const start = h * depth
      let peak = -Infinity
      for (let j = 0; j < ids.length; j++) {
        let dot = 0
        for (let k = start; k < start + depth; k++) dot += queries[zone * width + k] * keys[j][k]
        scores[j] = dot / Math.sqrt(depth)
        peak = Math.max(peak, scores[j])
      }
      let total = 0
      for (let j = 0; j < ids.length; j++) {
        scores[j] = Math.exp(scores[j] - peak)
        total += scores[j]
      }
      features[width + 1 + h] = peak + Math.log(total)
      for (let k = start; k < start + depth; k++) {
        let weighted = 0
        for (let j = 0; j < ids.length; j++) weighted += scores[j] * tokens[ids[j]][k]
        features[k] = weighted / total - mean[k]
      }
    }
    add(mean, project(features))
  }
}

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

const ACTION_METHOD = { SELF: 'self', CROSS: 'cross' } as const

// Object rows pack Q/K/V. Action rows project Q separately from the K/V source.
function attend(queries: Float32Array[], keys: Float32Array[], width: number, heads: number,
  consume: (i: number, mixed: Float32Array) => void, bias?: (Float32Array | undefined)[]) {
  const size = width / heads
  const scale = 1 / Math.sqrt(size)
  const keyStart = keys[0].length - 2 * width
  const scores = new Float64Array(keys.length)
  const mixed = new Float32Array(width)

  for (const [i, query] of queries.entries()) {
    for (let start = 0; start < width; start += size) {
      let peak = -Infinity
      const offsets = bias?.[i]
      const base = (start / size) * keys.length
      for (let j = 0; j < keys.length; j++) {
        let dot = 0
        for (let k = start; k < start + size; k++) dot += query[k] * keys[j][keyStart + k]
        scores[j] = dot * scale + (offsets?.[base + j] ?? 0)
        peak = Math.max(peak, scores[j])
      }
      let total = 0
      for (let j = 0; j < keys.length; j++) {
        scores[j] = Math.exp(scores[j] - peak)
        total += scores[j]
      }
      for (let k = start; k < start + size; k++) {
        let sum = 0
        for (let j = 0; j < keys.length; j++) sum += scores[j] * keys[j][keyStart + width + k]
        mixed[k] = sum / total
      }
    }
    consume(i, mixed)
  }
}

export function compileActionAttention(spec: EntitySpec, hidden: number) {
  const { actions, width, heads, epsilon } = spec
  if (!actions) return
  if (spec.method !== METHOD.ATTENTION || !Object.values<string>(ACTION_METHOD).includes(actions.method) ||
    actions.matrices.length !== 3) throw new Error('Invalid action attention')

  const self = actions.method === ACTION_METHOD.SELF
  const query = linear(actions.matrices[0], hidden, width)
  const keyValue = linear(actions.matrices[1], self ? hidden : width, width * 2)
  const output = linear(actions.matrices[2], width, hidden)

  return (actions: Float32Array[], tokens: Float32Array[]) => {
    const normalized = actions.map(row => normalize(row, epsilon))
    const source = self ? normalized : tokens.map(row => normalize(row, epsilon))
    const queries = normalized.map(row => query(row).slice())
    const keys = source.map(row => keyValue(row).slice())
    attend(queries, keys, width, heads, (i, mixed) => add(actions[i], output(mixed)))
  }
}

function edgeOffsets(count: number, heads: number, weights: Float32Array, edges?: RelationEdge[]) {
  if (!edges) throw new Error('Missing relation edges')
  const rows = new Array<Float32Array | undefined>(count)
  for (const [source, target, type] of edges) {
    if (!Number.isInteger(source) || source < 0 || source >= count || !Number.isInteger(target) || target < 0 ||
      target >= count || !Number.isInteger(type) || type < 0 || type >= weights.length / heads) {
      throw new Error('Invalid relation edge')
    }
    const row = rows[source] ??= new Float32Array(count * heads)
    for (let h = 0; h < heads; h++) row[h * count + target] += weights[type * heads + h]
  }

  return rows
}

// All tokens here are real. Padding is only needed for batched training.
function transformer({ matrices, width, heads, epsilon, method, relations }: EntitySpec) {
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
  const weights = relations && vector(relations.weights, relations.types.length * heads)

  return (tokens: Float32Array[], edges?: RelationEdge[]) => {
    const rows = tokens.map(token => qkv(normalize(token, epsilon)).slice())
    attend(rows, rows, width, heads, (i, mixed) => {
      const token = add(tokens[i], output(mixed))
      add(token, shrink(expand(normalize(token, epsilon))))
    }, weights && edgeOffsets(tokens.length, heads, weights, edges))
  }
}

export function compileDefinitions(spec: NonNullable<EntitySpec['definitions']>, width: number) {
  if ((spec.version !== DEFINITION_VERSION && spec.version !== OBJECT_VERSION) ||
    (spec.options !== undefined && (spec.version !== OBJECT_VERSION || !Array.isArray(spec.options))) ||
    (spec.version === OBJECT_VERSION) !== !!spec.parts?.length || !spec.columns.length || !spec.records.length
    || new Set(spec.columns).size !== spec.columns.length) throw new Error('Invalid definition schema')
  let weights = vector(spec.weights, spec.columns.length * width)
  function project(features: [number, number][]) {
    const row = new Float32Array(width)
    const used = new Set<number>()
    for (const [i, value] of features) {
      if (!Number.isInteger(i) || i < 0 || i >= weights.length / width || !Number.isFinite(value) || used.has(i)) {
        throw new Error('Invalid definition feature')
      }
      used.add(i)
      for (let j = 0; j < width; j++) row[j] += Math.fround(value) * weights[i * width + j]
    }
    if (!used.size) throw new Error('Missing definition features')
    return row
  }
  if (spec.parts) {
    const embedded = new Float32Array(spec.parts.length * width)
    spec.parts.forEach((part, i) => embedded.set(project(part).map(Math.tanh), i * width))
    weights = embedded
  }

  const records = [...spec.records, ...spec.options ?? []]

  return [new Float32Array(width), ...records.map(record => project(record.features))]
}

export function compileEntities(spec: EntitySpec, hidden: number) {
  const { width, heads, epsilon, matrices, method } = spec
  const schema = JSON.stringify(spec.columns)
  if (spec.definitions && (!spec.relations || schema !== JSON.stringify(ATTACK_COLUMNS))) {
    throw new Error('Definitions require attack relations')
  }
  if (spec.observation && (!spec.definitions || spec.observation.version !== STATE_VERSION ||
    !spec.observation.columns.length || new Set(spec.observation.columns).size !== spec.observation.columns.length)) {
    throw new Error('Invalid public state schema')
  }
  const spatial = !!spec.observation && isSpatial(spec.relations?.types)
  const objects = spec.definitions?.version === OBJECT_VERSION
  if (objects && !spatial) throw new Error('Object models require spatial observations')
  const structured = spec.relations?.types.includes(EFFECT_EDGE.SOURCE)
  const objectTypes = structured ? E12_EDGE_TYPES : OBJECT_EDGE_TYPES
  const edgeTypes = objects ? objectTypes : spatial ? SPATIAL_EDGE_TYPES : spec.observation ? STATE_EDGE_TYPES : spec.definitions ? DEFINITION_EDGE_TYPES
    : schema === JSON.stringify(ATTACK_COLUMNS) ? ATTACK_EDGE_TYPES
    : schema === JSON.stringify(RELATION_COLUMNS) ? EDGE_TYPES : undefined
  if (spec.relations && (method !== METHOD.ATTENTION || !edgeTypes ||
    JSON.stringify(spec.relations.types) !== JSON.stringify(edgeTypes))) throw new Error('Invalid entity relations')
  if (!Number.isSafeInteger(width) || width <= 0 || !Number.isSafeInteger(heads) || heads <= 0 || width % heads ||
    !Number.isFinite(epsilon) || epsilon <= 0 || !Object.values<string>(METHOD).includes(method) ||
    matrices.length !== (method === METHOD.MEAN ? 2 : 6) ||
    ![BOARD_COLUMNS, ENTITY_COLUMNS, RELATION_COLUMNS, ATTACK_COLUMNS].some(columns => JSON.stringify(columns) === schema)) {
    throw new Error('Invalid entity model')
  }
  const shared = zoneCount(spec.columns)
  const inputs = (shared + ACTION_ROLES) * width
  const definitions = spec.definitions && compileDefinitions(spec.definitions, width)
  const stateWeights = spec.observation && vector(spec.observation.weights, spec.observation.columns.length * width)
  const embed = linear(matrices[0], spec.columns.length, width, !definitions)
  const project = linear(matrices[1], inputs, hidden)
  const transform = method === METHOD.MEAN ? undefined : transformer(spec)
  const extra = spec.secondBlock
  if (!!extra !== !!spec.zonePooling) throw new Error('Incomplete E12 object encoder')
  const pool = spec.zonePooling && compileZonePooling(spec.zonePooling, shared, width, heads, epsilon)
  if (extra && (!objects || method !== METHOD.ATTENTION || !spec.relations || extra.matrices.length !== 4)) {
    throw new Error('Invalid second object attention block')
  }
  const second = extra && transformer({
    ...spec, matrices: [...matrices.slice(0, 2), ...extra.matrices],
    relations: { types: spec.relations!.types, weights: extra.relationWeights },
  })

  return (data: Entities | undefined, count: number) => {
    if (!data || data.refs.length !== count || data.zones.length !== shared) throw new Error('Missing policy entities')
    if (definitions ? data.definitions?.length !== data.tokens.length : data.definitions !== undefined) {
      throw new Error('Definition bindings do not match the model')
    }
    if (stateWeights ? !data.state?.length : data.state !== undefined) throw new Error('State bindings do not match the model')
    const tokens = data.tokens.map((values, i) => {
      if (values.length !== spec.columns.length) throw new Error('Entity schema mismatch')
      const projected = embed(Float32Array.from(values)).slice()
      if (definitions) {
        const id = data.definitions![i]
        if (!Number.isInteger(id) || !definitions[id]) throw new Error('Unknown definition index')
        add(projected, definitions[id])
      }

      return projected
    })
    if (data.state && stateWeights) {
      for (const [id, fields] of data.state) {
        if (!tokens[id] || !Number.isInteger(id) || fields.length % 2) throw new Error('Invalid state token')
        for (let i = 0; i < fields.length; i += 2) {
          const index = fields[i], value = fields[i + 1]
          if (!Number.isInteger(index) || index < 0 || !Number.isFinite(value) || !value) {
            throw new Error('Invalid state input')
          }
          // Preserve unseen paths for auditing. Their input weights start at zero,
          // just like columns that were only observed in the validation/test sets.
          if (index * width >= stateWeights.length) {
            if (!data.untrainedColumns?.[index - stateWeights.length / width]) throw new Error('Unknown state index')
            continue
          }
          const scaled = Math.fround(Math.sign(value) * Math.log1p(Math.abs(value)))
          for (let j = 0; j < width; j++) tokens[id][j] += scaled * stateWeights[index * width + j]
        }
      }
    }
    if (definitions) {
      for (const row of tokens) for (let i = 0; i < width; i++) row[i] = Math.max(0, row[i])
    }
    if (spatial !== !!data.lanes) throw new Error('Board lanes and policy schema disagree')
    const edges = data.lanes ? spatialEdges(data.edges!, data.lanes, objects, structured) : data.edges
    transform?.(tokens, edges)
    second?.(tokens, edges)
    const input = new Float32Array(inputs)

    function average(indices: number[], offset: number, ordered = false) {
      for (const [i, id] of indices.entries()) {
        const token = tokens[id]
        const weight = ordered ? 2 * (indices.length - i) / (indices.length * (indices.length + 1)) : 1 / indices.length
        for (let k = 0; k < width; k++) input[offset + k] += token[k] * weight
      }
    }

    data.zones.forEach((zone, i) => {
      average(zone, i * width)
      pool?.(i, zone, tokens, input.subarray(i * width, (i + 1) * width))
    })

    const offsets = data.refs.map(([source, slot, ...targets]) => {
      input.fill(0, shared * width)
      if (source >= 0) input.set(tokens[source], shared * width)
      if (slot >= 0) input.set(tokens[slot], (shared + 1) * width)
      average(targets, (shared + 2) * width, objects)

      return project(input).slice()
    })

    return { offsets, tokens, zones: input.subarray(0, shared * width) }
  }
}
