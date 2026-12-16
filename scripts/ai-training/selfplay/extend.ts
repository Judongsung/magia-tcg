import assert from 'node:assert/strict'
import { once } from 'node:events'
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isMainThread, Worker, workerData } from 'node:worker_threads'
import { TRAINING_SPLIT } from '../../../src/constants/ai/learning.ts'
import { PLAYER_INDICES } from '../../../src/constants/battle/rules.ts'
import { ARM, trainingPool } from '../diversity/pool.ts'
import { ROLLOUT_SEED_SCHEME } from '../policy/seeds.ts'
import { checkpoint, createCollector, SETTINGS, type Fixture } from './game.ts'
import { extendSchedule } from './schedule.ts'

const WORKERS = 2
const MANIFEST = 'manifest.json'
const PLAN = 'extension.json'
const PARTS = 'parts'
const TRAIN = TRAINING_SPLIT.TRAIN
const log = (directory: string, split: string) => join(directory, split + '.jsonl')
type Game = ReturnType<ReturnType<typeof createCollector>['play']>

interface Job {
  extra: Fixture[]
  offset: number
  worker: number
  reserved: Set<number>
}

const [base, directory, size] = process.argv.slice(2)
if (!base || !directory || !size) throw new Error('Expected source directory, new directory and total training games')
const target = Number(size)
const meta = JSON.parse(readFileSync(join(base, MANIFEST), 'utf8'))
const pool = trainingPool(ARM.BASE)
const current = checkpoint(meta.path)
const { play, columns } = createCollector(pool, current)
const schedule: Fixture[] = meta.schedule
const parts = join(directory, PARTS)
const part = (row: Fixture) => join(parts, row.seed + '.jsonl')

assert.equal(meta.previous, undefined, 'Only single-policy runs can be extended')
assert.equal(meta.hash, current.hash)
assert.equal(meta.seedScheme, ROLLOUT_SEED_SCHEME)
assert.deepEqual(meta.settings, { games: meta.settings.games, ...SETTINGS })
assert.deepEqual(meta.pool, JSON.parse(JSON.stringify(pool)))
assert.deepEqual(meta.columns, columns)

function collect({ extra, worker, offset, reserved }: Job) {
  for (let i = worker; i < extra.length; i += WORKERS) {
    const fixture = extra[i]
    const path = part(fixture)
    if (!existsSync(path)) {
      const games = PLAYER_INDICES.map(side => play(fixture, offset + i, side, reserved))
      writeFileSync(path + '.tmp', games.map(game => JSON.stringify(game)).join('\n') + '\n')
      renameSync(path + '.tmp', path)
    } else {
      for (const game of readPart(fixture)) for (const seed of seeds(game)) reserved.add(seed)
    }
    if (worker === 0 && i % SETTINGS.progress === 0) console.log('Collecting pair', i + 1, '/', extra.length)
  }
}

function seeds(game: Game) {
  return game.branches.flatMap(branch => branch.seeds)
}

function readPart(fixture: Fixture) {
  const games: Game[] = readFileSync(part(fixture), 'utf8').trim().split('\n').map(line => JSON.parse(line))
  assert.equal(games.length, PLAYER_INDICES.length)
  for (const side of PLAYER_INDICES) {
    const game = games[side]
    assert.equal(game.startingPlayer, side)
    assert.equal(game.seed, fixture.seed)
    assert.deepEqual(game.deckIds, fixture.deckIds)
    assert.equal(game.split, TRAIN)
  }

  return games
}

async function extend() {
  const reserved = new Set(schedule.map(row => row.seed))
  const offset = schedule.filter(row => row.split === TRAIN).length
  assert.equal(offset * 2, meta.settings.games)
  for (const split of Object.values(TRAINING_SPLIT)) {
    const lines = readFileSync(log(base, split), 'utf8').trim().split('\n')
    assert.equal(lines.length, schedule.filter(row => row.split === split).length * 2)
    for (const line of lines) {
      for (const seed of seeds(JSON.parse(line))) {
        assert.ok(!reserved.has(seed), 'Repeated seed in source run')
        reserved.add(seed)
      }
    }
  }
  const extra = extendSchedule(schedule, pool.map(({ deck }) => deck.id), target, reserved)
  const plan = JSON.stringify({ base, hash: current.hash, schedule, extra, workers: WORKERS })
  const planPath = join(directory, PLAN)
  if (existsSync(directory)) {
    assert.ok(!existsSync(join(directory, MANIFEST)), 'Output already complete')
    assert.equal(readFileSync(planPath, 'utf8'), plan, 'Different extension in progress')
  } else {
    mkdirSync(directory, { recursive: true })
    writeFileSync(planPath, plan)
  }
  mkdirSync(parts, { recursive: true })
  for (const row of extra) reserved.add(row.seed)
  const workers = Array.from({ length: WORKERS }, (_, worker) =>
    new Worker(new URL(import.meta.url), { argv: [base, directory, size], workerData: { extra, worker, offset, reserved } }))
  try {
    await Promise.all(workers.map(async w => {
      const [code] = await once(w, 'exit')
      assert.equal(code, 0, 'Self-play worker failed')
    }))
  } finally {
    await Promise.all(workers.map(w => w.terminate()))
  }

  for (const split of Object.values(TRAINING_SPLIT)) copyFileSync(log(base, split), log(directory, split))
  // Merge in schedule order. Resolve any cross-worker collisions deterministically.
  for (const [index, fixture] of extra.entries()) {
    for (const game of readPart(fixture)) {
      if (seeds(game).some(seed => reserved.has(seed))) {
        const replacement = play(fixture, offset + index, game.startingPlayer, reserved)
        appendFileSync(log(directory, TRAIN), JSON.stringify(replacement) + '\n')
      } else {
        for (const seed of seeds(game)) reserved.add(seed)
        appendFileSync(log(directory, TRAIN), JSON.stringify(game) + '\n')
      }
    }
  }
  const combined = [...schedule, ...extra]
  const manifest = { ...meta, settings: { ...meta.settings, games: target }, games: combined.length * 2, schedule: combined, base }
  const output = join(directory, MANIFEST)
  writeFileSync(output + '.tmp', JSON.stringify(manifest, null, 2))
  renameSync(output + '.tmp', output)
  console.log('Training games', target)
}

if (isMainThread) await extend()
else collect(workerData)
