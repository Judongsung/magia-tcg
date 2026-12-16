import assert from 'node:assert/strict'
import { once } from 'node:events'
import { appendFileSync, createReadStream, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { isMainThread, Worker, workerData } from 'node:worker_threads'
import { TRAINING_SPLIT } from '../../../src/constants/ai/learning.ts'
import { PLAYER_INDICES } from '../../../src/constants/battle/rules.ts'
import { ARM, trainingPool } from '../diversity/pool.ts'
import { ROLLOUT_SEED_SCHEME } from '../policy/seeds.ts'
import { checkpoint, createCollector, EXPANDED_WIDTH, SETTINGS, type Fixture } from './game.ts'

const WORKERS = 3
const MANIFEST = 'manifest.json'
const PLAN = 'expansion.json'
const PARTS = 'parts'
const [base, directory] = process.argv.slice(2)
if (!base || !directory) throw new Error('Expected source and destination directories')
const meta = JSON.parse(readFileSync(join(base, MANIFEST), 'utf8'))
const pool = trainingPool(ARM.BASE)
const current = checkpoint(meta.path)
const { play, columns } = createCollector(pool, current)
const schedule: Fixture[] = meta.schedule
const splits = Object.values(TRAINING_SPLIT).reverse()
const parts = join(directory, PARTS)
const part = (split: string, i: number) => join(parts, split + '-' + i + '.json')
const fixtures = (split: string) => schedule.filter(row => row.split === split)
const log = (root: string, split: string) => join(root, split + '.jsonl')

assert.equal(meta.previous, undefined)
assert.equal(meta.hash, current.hash)
assert.equal(meta.seedScheme, ROLLOUT_SEED_SCHEME)
assert.deepEqual(meta.settings, { games: meta.settings.games, ...SETTINGS })
assert.deepEqual(meta.pool, JSON.parse(JSON.stringify(pool)))
assert.deepEqual(meta.columns, columns)

async function collect(worker: number) {
  for (const split of splits) {
    const rows = fixtures(split)
    let i = 0
    for await (const line of createInterface({ input: createReadStream(log(base, split)), crlfDelay: Infinity })) {
      const index = i++
      if (index % WORKERS !== worker) continue
      const path = part(split, index)
      if (existsSync(path)) continue
      const { branches, ...original } = JSON.parse(line)
      const fixture = rows[Math.floor(index / PLAYER_INDICES.length)]
      const game = play(fixture, index, PLAYER_INDICES[index % PLAYER_INDICES.length], new Set(), branches)
      const { branches: expanded, ...replayed } = game
      assert.deepEqual(replayed, original)
      assert.equal(expanded.length, branches.length)
      writeFileSync(path + '.tmp', JSON.stringify(game) + '\n')
      renameSync(path + '.tmp', path)
      if (index % (SETTINGS.progress * WORKERS) === 0) console.log(split, index, '/', rows.length * PLAYER_INDICES.length)
    }
    assert.equal(i, rows.length * PLAYER_INDICES.length)
  }
}

async function expand() {
  const plan = JSON.stringify({ base, meta, width: EXPANDED_WIDTH })
  const planPath = join(directory, PLAN)
  if (existsSync(directory)) {
    assert.ok(!existsSync(join(directory, MANIFEST)), 'Output already complete')
    assert.equal(readFileSync(planPath, 'utf8'), plan, 'Different expansion in progress')
  } else {
    mkdirSync(directory, { recursive: true })
    writeFileSync(planPath, plan)
  }
  mkdirSync(parts, { recursive: true })
  const workers = Array.from({ length: WORKERS }, (_, worker) =>
    new Worker(new URL(import.meta.url), { argv: [base, directory], workerData: worker }))
  try {
    await Promise.all(workers.map(async w => {
      const [code] = await once(w, 'exit')
      assert.equal(code, 0)
    }))
  } finally {
    await Promise.all(workers.map(w => w.terminate()))
  }

  let maximum = 0
  for (const split of splits) {
    const path = log(directory, split)
    writeFileSync(path + '.tmp', '')
    const count = fixtures(split).length * PLAYER_INDICES.length
    for (let i = 0; i < count; i++) {
      const bytes = readFileSync(part(split, i))
      const game: ReturnType<typeof play> = JSON.parse(bytes.toString())
      for (const branch of game.branches) maximum = Math.max(maximum, branch.indices.length)
      appendFileSync(path + '.tmp', bytes)
    }
    renameSync(path + '.tmp', path)
  }
  const manifest = { ...meta, base, widths: [SETTINGS.candidates, EXPANDED_WIDTH, maximum],
    settings: { ...meta.settings, candidates: maximum } }
  writeFileSync(join(directory, MANIFEST), JSON.stringify(manifest, null, 2))
}

if (isMainThread) await expand()
else await collect(workerData)
