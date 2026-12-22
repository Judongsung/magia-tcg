import assert from 'node:assert/strict'
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { catalogHash } from '../../../../src/storage/battle/human.ts'
import { checkpoint } from '../../selfplay/game.ts'
import { decisionRandom } from '../../selfplay/turn.ts'
import { directml, MODEL } from '../inference.ts'
import { hash } from '../planGeneration.ts'
import { episodeSampler } from '../trajectory.ts'
import { MAX_PATHS, WORLDS } from './branches.ts'
import { positions } from './positions.ts'
import { turnCollector } from './simulate.ts'

const { positionals, values } = parseArgs({ allowPositionals: true, options: {
  directml: { type: 'string' }, positions: { type: 'string', default: '128' },
  generations: { type: 'string', default: '4' }, batch: { type: 'string', default: '16' },
} })
const [source, modelFile, directory] = positionals
const count = Number(values.positions)
const generations = Number(values.generations)
const batch = Number(values.batch)
const MAX_BATCH = 64
const TEMPERATURE = 0.5
const CONCURRENT = 6
if (positionals.length !== 3 || !values.directml || ![count, generations, batch].every(n => Number.isSafeInteger(n) && n > 0)
  || batch > MAX_BATCH) throw new Error('Expected source model output --directml python [--positions n --generations n --batch n]')
const file = (name: string) => join(directory, name)
const catalog = await catalogHash()
const policy = checkpoint(modelFile)
const plan = { catalog, policy: policy.hash, directmlBatch: batch, positions: count, generations,
  worlds: WORLDS, paths: MAX_PATHS, temperature: TEMPERATURE }
const manifest = file('schedule.json')
const roots = positions(source, catalog, generations, count)
const setup = JSON.stringify({ ...plan, roots: hash(JSON.stringify(roots)) })
if (existsSync(directory)) {
  assert.equal(readFileSync(manifest, 'utf8'), setup, 'Only an identical rollout can resume')
  assert.equal(hash(readFileSync(file('policy.json'))), policy.hash)
} else {
  mkdirSync(directory)
  copyFileSync(modelFile, file('policy.json'))
  writeFileSync(file('positions.json'), JSON.stringify(roots))
  writeFileSync(manifest, setup)
}
assert.equal(hash(readFileSync(file('positions.json'))), JSON.parse(setup).roots)
const path = file('turns.jsonl')
const completed = new Set<number>()
if (existsSync(path)) {
  for (const line of readFileSync(path, 'utf8').trim().split('\n').filter(Boolean)) {
    const { id } = JSON.parse(line)
    assert(roots[id] && !completed.has(id))
    completed.add(id)
  }
}
const server = directml(values.directml, directory, batch)
const predict = server.scorer(MODEL.CURRENT)
const sampler = episodeSampler(policy.model, TEMPERATURE)(decisionRandom(1, 0))
const collect = turnCollector(policy.model, async (state, owner) => {
  const action = await sampler.chooseBatched(state, owner, 0, predict, true)
  assert(action, 'Missing turn continuation')

  return action
})
let next = 0
async function lane() {
  while (next < count) {
    const id = next++
    if (completed.has(id)) continue
    const result = await collect(roots[id])
    appendFileSync(path, JSON.stringify({ id, ...result }) + '\n')
    completed.add(id)
    console.log(new Date().toISOString(), completed.size, '/', count, 'paths', result.paths.length, 'suffixes', result.suffixes)
  }
}
try {
  await Promise.all(Array.from({ length: CONCURRENT }, lane))
  await server.finish()
  assert.equal(completed.size, count)
  writeFileSync(file('complete.json'), JSON.stringify({ schedule: hash(setup), turns: hash(readFileSync(path)),
    inference: server.stats, unknown: sampler.finish(null).unknown }))
} catch (error) {
  server.abort(error instanceof Error ? error : new Error(String(error)))
  throw error
}
