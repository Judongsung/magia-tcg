import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { BattleState, PlayerIndex } from '../../../../src/game/battle/types.ts'
import { dense, vector, type Model } from '../../model.ts'
import { groupIndices, type Candidate } from '../../policy/actions.ts'
import { entityInputs, entityOptions, type Entities } from '../../policy/entities.ts'
import { contextEncoder, POOL } from '../../policy/pool.ts'
import { EFFECT_EDGE, OBJECT_EDGE } from '../../policy/spatial.ts'
import { policyStrategy } from '../../policy/strategy.ts'
import { hash } from '../planGeneration.ts'

const WIDTH = 64
const BRANCH = 256
const BLOCKS = [128, 64, 64, 256, 64, 128]
const FORMAT = 'e16-regions-v1'
const DECK_COUNT = 'species/deckCount'
const EFFECTS = [...Object.values(EFFECT_EDGE), OBJECT_EDGE.EFFECT]

function mean(tokens: Float32Array[], ids: number[]) {
  const values = new Float32Array(WIDTH)
  for (const id of ids) for (let i = 0; i < WIDTH; i++) values[i] += tokens[id][i] / ids.length

  return values
}

export function regionInputs(data: Entities, tokens: Float32Array[], zones: Float32Array, count: number, links: Set<number>) {
  const deck: number[] = []
  const effects = new Set<number>()
  for (const [id, fields] of data.state!) {
    // The sparse observation stores count + 1, including one for exhausted species.
    for (let j = 0; j < fields.length; j += 2) {
      if (fields[j] === count && fields[j + 1] > 1) deck.push(id)
    }
  }
  for (const [a, b, type] of data.edges!) {
    if (links.has(type)) {
      effects.add(a)
      effects.add(b)
    }
  }
  const heroes = new Float32Array(WIDTH * 2)
  heroes.set(tokens[data.zones[0][0]])
  heroes.set(tokens[data.zones[1][0]], WIDTH)

  return [zones.subarray(0, 2 * WIDTH), zones.subarray(2 * WIDTH, 3 * WIDTH), mean(tokens, deck),
    zones.subarray(3 * WIDTH), mean(tokens, [...effects].sort((a, b) => a - b)), heroes]
}

export function frozenEncoder(model: Model) {
  const spec = model.context?.entities
  assert.ok(spec?.observation && spec.secondBlock && spec.zonePooling && spec.relations && !spec.actions
    && spec.width === WIDTH && spec.heads === 4 && model.context?.method === POOL.MEAN)
  const count = spec.observation.columns.indexOf(DECK_COUNT)
  const links = new Set(EFFECTS.map(name => spec.relations!.types.indexOf(name)))
  assert.ok(count >= 0 && !links.has(-1))
  const options = entityOptions(spec)
  const { encode, second, last, projection } = contextEncoder(model)

  return (state: BattleState, owner: PlayerIndex, candidates: Candidate[]) => {
    const { rows, entities } = entityInputs(state, owner, candidates, ...options)
    const encoded = encode(rows, groupIndices(candidates), undefined, entities)
    const { tokens, zones, context } = encoded
    assert.ok(tokens && zones && context.length === WIDTH)
    const regions = regionInputs(entities, tokens, zones, count, links)
    const offset = dense(projection, context)
    const scores = encoded.rows.map(x => dense(last, dense(second, x, offset))[0])

    return { rows, entities, scores, regions, context, actions: encoded.rows }
  }
}

type Features = ReturnType<ReturnType<typeof frozenEncoder>>

export function loadHead(path: string, policy: string) {
  const saved = JSON.parse(readFileSync(path, 'utf8'))
  assert.ok(saved.format === FORMAT && saved.policy === policy, 'E16 base or format mismatch')
  const weights = new Map<string, number[]>(Object.entries(saved.layers))
  function take(key: string, size: number) {
    const result = vector(weights.get(key)!, size)
    weights.delete(key)

    return result
  }
  function layer(name: string, input: number, output: number, linear = false, bias = true) {
    return { weights: take(name + '.weight', input * output), last: linear, buffer: new Float32Array(output),
      bias: bias ? take(name + '.bias', output) : new Float32Array(output) }
  }
  const branches = BLOCKS.map((width, i) => [
    layer('regions.' + i + '.0', width, BRANCH), layer('regions.' + i + '.2', BRANCH, BRANCH),
  ])
  const summary = layer('summary', BRANCH * branches.length, BRANCH)
  const state = layer('state', BRANCH, BRANCH, true)
  const action = layer('action', 2 * WIDTH, 128)
  const core = layer('core', 128, BRANCH, false, false)
  const mid = layer('mid', BRANCH, 128)
  const low = layer('low', 128, WIDTH)
  const end = layer('end', WIDTH, 1, true)
  assert.equal(weights.size, 0, 'Unexpected E16 parameters')
  const pooled = new Float32Array(BRANCH * branches.length)
  const input = new Float32Array(2 * WIDTH)

  return ({ actions, context, regions, scores }: Features) => {
    branches.forEach(([a, b], i) => pooled.set(dense(b, dense(a, regions[i])), i * BRANCH))
    const shared = dense(state, dense(summary, pooled))
    input.set(context, WIDTH)

    return actions.map((row, i) => {
      input.set(row)
      const combined = dense(core, dense(action, input), shared)
      const value = Math.fround(scores[i] + dense(end, dense(low, dense(mid, combined)))[0])
      if (!Number.isFinite(value)) throw new Error('Non-finite E16 prediction')

      return value
    })
  }
}

export function loadStrategy(base: string, path: string) {
  const bytes = readFileSync(base)
  const model: Model = JSON.parse(bytes.toString())
  const encode = frozenEncoder(model)
  const score = loadHead(path, hash(bytes))

  return policyStrategy(model, (state, owner, candidates) => {
    const features = encode(state, owner, candidates)

    return { rows: features.rows, entities: features.entities, scores: score(features) }
  })
}
