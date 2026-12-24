import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { checkpoint } from '../../../selfplay/game.ts'
import { directml } from '../../inference.ts'
import { hash } from '../../planGeneration.ts'
import { episodeSampler } from '../../trajectory.ts'
import { FILE, save, verified } from '../dataset/format.ts'
import { openSource } from '../extraction/source.ts'
import { frozenFeatures } from '../features.ts'
import { inventory, tasks } from './positions.ts'
import { labelBlock, ROUNDS } from './rollouts.ts'

const FORMAT = 'multi-preferences-v1'
const BLOCK_GAMES = 32
const FILES = ['label.ts', 'positions.ts', 'rollouts.ts', '../replicates.ts', '../suffix.ts', '../features.ts',
  '../extraction/source.ts', '../../trajectory.ts', '../../inference.py']
const { positionals, values } = parseArgs({ allowPositionals: true, options: {
  directml: { type: 'string' }, cache: { type: 'string' }, smoke: { type: 'boolean' },
} })
const [archive, previous, output, ...folders] = positionals
if (!values.directml || !values.cache || !folders.length) {
  throw new Error('Expected positions, prior cases, new labels, self-play folders, --cache directory and --directml python')
}
const cache = values.cache
const { groups, generations, plan, positions, prior, schedule, count, reused } = await inventory(archive, previous)
assert.equal(folders.length, generations.length)
const actor = checkpoint(join(archive, FILE.POLICY))
assert.equal(actor.hash, plan.policy)
const encoder = frozenFeatures(actor.model)
const config = { format: FORMAT, schedule, catalog: plan.catalog, temperature: plan.temperature, policy: actor.hash,
  rawWidth: encoder.rawWidth, count, reused, prior, positions, rounds: ROUNDS, block: BLOCK_GAMES,
  producers: FILES.map(file => hash(readFileSync(join(import.meta.dirname, file)))) }
const digest = hash(JSON.stringify(config))
for (const folder of [output, cache]) {
  mkdirSync(folder, { recursive: true })
  if (!existsSync(join(folder, FILE.SOURCE))) save(folder, FILE.SOURCE, JSON.stringify(config))
  verified(folder, FILE.SOURCE, digest)
}
const server = directml(values.directml, archive, plan.directmlBatch)
const boundary = { checks: 0, changed: 0, maxError: 0 }
const start = episodeSampler(actor.model, plan.temperature, boundary)
type Marker = {
  digest: string; offset: number; size: number; inputs: string; checksum: string
  controls: number; informative: number; effective: number
}
const markers: Marker[] = []
let offset = 0, decisive = 0, effective = 0

function commit(path: string, text: string) {
  writeFileSync(path + '.part', text)
  renameSync(path + '.part', path)

  return hash(text)
}

async function collect(folder: string, generation: number) {
  const logs = await openSource(folder)
  const { ranks: _ranks, results: _results, ...expected } = generations[generation]
  assert.deepEqual(logs.identity, expected)
  const order = logs.order.filter(s => groups.has(s.matchId))
  for (let base = 0; base < order.length; base += BLOCK_GAMES) {
    const block = order.slice(base, base + BLOCK_GAMES)
    const size = block.reduce((n, s) => n + groups.get(s.matchId)!.length, 0)
    const labelFile = 'labels-' + offset + '.jsonl'
    const pairFile = 'pairs-' + offset + '.jsonl'
    const done = join(output, labelFile + '.json')
    let marker: Marker
    if (existsSync(done)) {
      marker = JSON.parse(readFileSync(done, 'utf8'))
      assert.ok(marker.digest === digest && marker.size === size && marker.offset === offset)
      verified(output, labelFile, marker.checksum)
      verified(cache, pairFile, marker.inputs)
    } else {
      const items = block.flatMap(s => tasks(logs, s, groups.get(s.matchId)!, encoder))
      assert.equal(items.length, size)
      const { labels, controls, informative, effective } = await labelBlock(items, start, server, plan.directmlBatch, !offset)
      const pairs = items.map(({ id, root: { evidence } }) => JSON.stringify({ id, ...evidence }))
      const inputs = commit(join(cache, pairFile), pairs.join('\n') + '\n')
      const checksum = commit(join(output, labelFile), labels.map(label => JSON.stringify(label)).join('\n') + '\n')
      marker = { digest, offset, size, checksum, inputs, controls, informative, effective }
      commit(done, JSON.stringify(marker))
    }
    offset += size
    decisive += marker.informative
    effective += marker.effective
    markers.push(marker)
    console.log(new Date(), offset, '/', count, 'changed', decisive, 'effective', effective,
      'gpu decisions', server.stats.decisions)
    if (values.smoke) break
  }
}

try {
  console.log(new Date(), 'Starting', count, 'new decisions, reused', reused)
  for (const [i, folder] of folders.entries()) {
    await collect(folder, i)
    if (values.smoke) break
  }
  const stats = await server.finish()
  if (!values.smoke) {
    assert.equal(offset, count)
    const result = JSON.stringify({ digest, markers })
    if (!existsSync(join(output, FILE.COMPLETE))) save(output, FILE.COMPLETE, result)
    verified(output, FILE.COMPLETE, hash(result))
  }
  console.log(new Date(), stats, boundary)
} catch (error) {
  server.abort(error instanceof Error ? error : new Error(String(error)))
  throw error
}
