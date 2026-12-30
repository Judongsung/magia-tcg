import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, statfsSync, mkdirSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gzipSync, gunzipSync } from 'node:zlib'
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads'
import { installTurnBoundary } from '../turnDifference/boundary.ts'

const TRAIN = 'train'
const VALID = 'validation'
const EXPECTED = {
  [TRAIN]: { digest: 'd9747672432c4f0ef660d90df4266f26b115c7edf1a78ebf2aa897b6a7d2ae04',
    games: 7680, decisions: 610690, candidates: 6414240 },
  [VALID]: { digest: 'ae884d6cc1e121c92087e47dc025b48713bb70b4d45a0b8379c653537d3f9d34',
    games: 2054, decisions: 163790, candidates: 1735434 },
}
const PILOT = '--pilot'
const PILOT_JOBS = 4
const WORKERS = 3
const GIB = 1024 ** 3
const MIN_FREE = 1.5 * GIB
const root = resolve(process.argv[2])
const split = process.argv[3]
const expected = EXPECTED[split]
assert.ok(expected && (split !== VALID || existsSync(join(root, 'results/models.sha256'))))
const source = resolve(root, '../e27-a-552b816', split)
const output = join(root, 'cache', 'episodes-' + split)
const index = join(root, 'results', 'episodes-' + split + '.json')
const sha = b => createHash('sha256').update(b).digest('hex')
const digest = f => sha(readFileSync(f))
const read = f => JSON.parse(readFileSync(f, 'utf8'))
const write = (f, b) => writeFileSync(f, b, { flag: 'wx' })
const importCode = file => import(pathToFileURL(join(root, 'code', file)).href)
const jobsFile = join(source, 'results/jobs.json')
const planFile = join(source, 'results/plan.json')
assert.equal(digest(jobsFile), expected.digest)
const { jobs, plan: planHash, partition } = read(jobsFile)
assert.equal(planHash, digest(planFile))
assert.equal(partition, split)
const config = read(planFile)
const lock = digest(join(root, 'results/episode-inputs.sha256'))
const room = () => {
  const info = statfsSync(output)
  return info.bavail * info.bsize
}

function validateFixtureSet() {
  const seeds = new Set()
  const ids = new Set()
  const used = new Set()
  for (const group of config.groups) {
    for (const f of group.picked) {
      assert.ok(!seeds.has(f.seed) && f.matches.length === 2)
      seeds.add(f.seed)
      for (const id of f.matches) ids.add(group.batch + '/' + id)
    }
  }
  for (const job of jobs) {
    for (const id of job.ids) {
      const key = job.batch + '/' + id
      assert.ok(!used.has(key) && ids.has(key))
      used.add(key)
    }
  }
  assert.equal(used.size, expected.games)
  assert.equal(seeds.size * 2, used.size)
  const training = readFileSync(join(root, 'results/train-input.jsonl'), 'utf8').trim().split('\n').map(JSON.parse)
  const trainSeeds = new Set(training.map(row => row.seed))
  assert.equal(trainSeeds.size, EXPECTED[TRAIN].games / 2)
  for (const seed of seeds) assert.equal(trainSeeds.has(seed), split === TRAIN)
}

function compress(list) {
  return gzipSync(list.join('\n') + '\n', { level: 1 })
}

async function collect() {
  installTurnBoundary()
  const { replayEpisode } = await import('./episode.ts')
  const { encoder } = await import('./packet.mjs')
  const { catalogHash } = await import('../../../../src/storage/battle/human.ts')
  const { actor } = await importCode('base.mjs')
  const { extractor } = await importCode('policy.mjs')
  const adapter = await importCode('adapter.ts')
  const stats = read(join(root, 'models/A.json')).resource
  const reference = extractor(actor, null, true)
  const cache = new Map()
  assert.equal(await catalogHash(), config.catalog)
  const counter = new Int32Array(workerData.counter)

  for (;;) {
    const j = Atomics.add(counter, 0, 1)
    if (j >= workerData.n) break
    const job = jobs[j]
    const base = join(output, job.key)
    const stamp = base + '.json'
    if (existsSync(stamp)) {
      const receipt = read(stamp)
      assert.equal(receipt.key, job.key)
      assert.equal(receipt.lock, lock)
      assert.equal(receipt.source, job.sha256)
      for (const [suffix, hash] of Object.entries(receipt.files)) assert.equal(digest(base + suffix), hash)
      parentPort.postMessage({ receipt, reused: true })
      continue
    }
    assert.ok(room() > MIN_FREE, 'Insufficient space for another episode shard')
    const batch = job.batch
    if (!cache.has(batch)) {
      const file = resolve(root, '../e23-reliability-a-552b816/private', batch, 'schedule.json')
      assert.equal(digest(file), config.groups.find(g => g.batch === batch).schedule)
      cache.set(batch, read(file))
    }
    const schedule = cache.get(batch)
    const bytes = readFileSync(join(source, 'private', job.key + '.jsonl.gz'))
    assert.equal(sha(bytes), job.sha256)
    const lines = gunzipSync(bytes).toString('utf8').trim().split('\n')
    assert.equal(lines.length, job.ids.length)
    const encode = encoder(actor, stats, adapter, reference)
    const features = [], labels = [], counts = {}, cells = {}, support = {}
    const track = (kind, id) => (support[kind] ??= new Set()).add(id)
    let schema
    for (const [k, line] of lines.entries()) {
      const [match, actions] = JSON.parse(line)
      const { matchId, seed, startingPlayer } = match
      const fixture = schedule.fixtures[Math.floor((matchId - 1) / 2)]
      const decks = [schedule.roster[fixture.a], schedule.roster[fixture.b]]
      assert.deepEqual([matchId, seed, startingPlayer, match.deckIds],
        [job.ids[k], fixture.seed, (matchId - 1) % 2, decks.map(d => d.id)])
      const game = replayEpisode(decks, match, actions, encode)
      if (game.rows.length) {
        schema ??= game.schema
        assert.deepEqual(schema, game.schema)
      }
      for (const [key, v] of Object.entries(game.counts)) counts[key] = (counts[key] ?? 0) + v
      for (const { packet, ...item } of game.rows) {
        for (const r of packet.tokens) for (let p = 0; p < r.length; p += 2) track('tokens', r[p])
        for (const [, r] of packet.state) for (let p = 0; p < r.length; p += 2) track('state', r[p])
        for (const id of packet.definitions) if (id) track('definitions', id)
        for (const edge of packet.edges) track('relations', edge[2])
        cells[item.cell] = (cells[item.cell] ?? 0) + 1
        const row = features.length
        features.push(JSON.stringify(packet))
        labels.push(JSON.stringify({ row, seed, matchId, ...item }))
      }
    }
    assert.ok(schema && labels.length)
    const files = {}
    let length = 0
    for (const [suffix, items] of [['.inputs.gz', features], ['.targets.gz', labels]]) {
      const out = compress(items)
      write(base + suffix, out)
      files[suffix] = sha(out)
      length += out.length
    }
    const observed = Object.fromEntries(Object.entries(support).map(([key, set]) => [key, [...set].sort((a,b) => a-b)]))
    const receipt = { key: job.key, lock, source: job.sha256, games: lines.length, counts, schema, cells, files, length, observed }
    write(stamp, JSON.stringify(receipt))
    parentPort.postMessage({ receipt, reused: false })
  }
}

async function run() {
  validateFixtureSet()
  mkdirSync(output, { recursive: true })
  const pilot = process.argv.includes(PILOT)
  const n = pilot ? PILOT_JOBS : jobs.length
  const counter = new SharedArrayBuffer(4)
  const receipts = new Map()
  const start = performance.now()
  let fresh = 0, size = 0, elapsed = 0
  const pool = Array.from({ length: WORKERS }, () => new Promise((done, fail) => {
    const worker = new Worker(import.meta.filename, { workerData: { n, counter }, argv: [root, split] })
    worker.on('message', ({ receipt, reused }) => {
      receipts.set(receipt.key, receipt)
      size += receipt.length
      if (!reused) fresh++
      elapsed = (performance.now() - start) / 1000
      if (receipts.size % 20 === 0 || receipts.size === n || fresh === WORKERS) {
        console.log(split, receipts.size, '/', n, 'seconds', Math.round(elapsed), 'remaining seconds',
          fresh ? Math.round(elapsed * (jobs.length - receipts.size) / fresh) : null,
          'estimated MiB', Math.round(size / receipts.size * jobs.length / 2**20))
      }
    })
    worker.on('error', fail)
    worker.on('exit', status => status ? fail(new Error('Collector exit ' + status)) : done())
  }))
  await Promise.all(pool)
  assert.equal(receipts.size, n)
  const parts = jobs.slice(0, n).map(job => receipts.get(job.key))
  const counts = {}, cells = {}
  let games = 0
  for (const r of parts) {
    assert.deepEqual(r.schema, parts[0].schema)
    for (const [key, value] of Object.entries(r.counts)) counts[key] = (counts[key] ?? 0) + value
    for (const [key, value] of Object.entries(r.cells)) cells[key] = (cells[key] ?? 0) + value
    games += r.games
  }
  if (pilot) {
    assert.ok(room() > MIN_FREE + (size / n) * (jobs.length - n), 'Shards will not fit')
    return
  }
  assert.deepEqual([games, counts.eligible, counts.candidates], [expected.games, expected.decisions, expected.candidates])
  assert.equal(Object.keys(cells).length, 96)
  write(index, JSON.stringify({ split, lock, jobs: expected.digest, games, counts, cells,
    schema: parts[0].schema, bytes: size, parts: parts.map(r => ({ key: r.key, receipt: digest(join(output, r.key + '.json')) })) }))
  console.log(split, counts, 'actual MiB', Math.round(size / 2**20))
}

if (isMainThread) await run()
else await collect()
