import assert from 'node:assert/strict'
import { appendFileSync, createReadStream, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { createGunzip } from 'node:zlib'
import { hash } from '../planGeneration.ts'
import { loadHead } from './score.ts'

const BLOCKS = [128, 64, 64, 256, 64, 128]
const [base, stage, run, shard] = process.argv.slice(2)
const validation = shard === 'imitation'
const path = join(run, 'model')
const metrics = JSON.parse(readFileSync(join(path, 'metrics.json'), 'utf8'))
const policy = hash(readFileSync(base))
const a = join(stage, 'regions/epoch-1.json')
const b = join(path, 'epoch-1.json')
assert.equal(policy, metrics.config.base)
assert.equal(hash(readFileSync(a)), metrics.config.a)
assert.equal(hash(readFileSync(b)), metrics.sha256)
const first = loadHead(a, policy), last = loadHead(b, policy)
const file = validation ? join(stage, 'features.jsonl') : join(run, 'replay-' + shard + '.jsonl.gz')
const source = createReadStream(file)
const dest = join(run, 'pred-' + shard + '.jsonl')
const started = performance.now()
writeFileSync(dest + '.part', '', { flag: 'wx' })
let count = 0
for await (const line of createInterface({ input: validation ? source : source.pipe(createGunzip()) })) {
  const row = JSON.parse(line)
  let offset = 0
  const regions = BLOCKS.map(size => Float32Array.from(row.regions.slice(offset, offset += size)))
  assert.equal(offset, row.regions.length)
  const features = { ...row, regions, actions: row.actions.map((x: number[]) => Float32Array.from(x)),
    context: Float32Array.from(row.context) }
  const key = validation ? row.id : row.stateHash
  const order = hash(JSON.stringify(row.moves))
  if (validation) assert.equal(order, row.order)
  appendFileSync(dest + '.part', JSON.stringify({ key, step: row.step, order, a: first(features), b: last(features) }) + '\n')
  count++
}
const bytes = readFileSync(dest + '.part')
renameSync(dest + '.part', dest)
console.log(shard, count, hash(bytes), Math.round(performance.now() - started))
