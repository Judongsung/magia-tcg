// Launch as a separate Node process. Load the observer before any engine module.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { installTurnBoundary } from './boundary.ts'

installTurnBoundary()
const { evaluatePair, DATASET } = await import('./pairs.ts')
const { boardTargets, TURN_RESULT } = await import('./targets.ts')
const { createSimulationBattle } = await import('../../../../src/game/battle/setup/setup.ts')
const { applyBattleAction } = await import('../../../../src/game/battle/index.ts')
const { catalogHash } = await import('../../../../src/storage/battle/human.ts')

const BASE = 'base'
const TRAIN = 'train'
const VALIDATION = 'validation'
const PILOT_PER_BATCH = 10
const PILOT = 'pilot'
const REFERENCE = 'e31-a-552b816'
const BENCHMARK = 'ad31660d3e8de3f3186f1944e2182db90f0da751adb9ae99c608788e7eec00da'
const TEACHER = '5aff1b35113279fb37193e6496bf38611b833aa87f32b42ac5f0a3ccccac96c9'
const SHA = bytes => createHash('sha256').update(bytes).digest('hex')
const [folder, mode] = process.argv.slice(2)
assert.ok(folder && [PILOT, TRAIN, VALIDATION].includes(mode), 'Expected run folder and pilot, train or validation')
const part = mode === PILOT ? TRAIN : mode
const target = join(folder, 'results')
const parent = resolve(folder, '..', REFERENCE)
const { temp, q, read, hash, lines, w, models, catalog } = await import(pathToFileURL(join(parent, 'code/base.mjs')).href)
const source = join(parent, 'results')
const inputs = join(source, part + '-input.jsonl')
const benchmarkPath = join(q, 'results/benchmark.jsonl')
assert.equal(hash(benchmarkPath), BENCHMARK)
assert.equal(await catalogHash(), catalog)
const teacher = models().A
assert.equal(teacher.hash, TEACHER)
const info = lines(inputs).filter(x => x.source === BASE)
const benchmark = new Map(lines(benchmarkPath).map(x => [x.id, x]))
const plan = read(join(w, part, 'results/plan.json'))
const jobs = read(join(w, part, 'results/jobs.json')).jobs
const expected = new Map(lines(join(source, part + '-scores.jsonl')).filter(x => x.source === BASE)
  .map(x => [x.id, x.scores.A]))
const training = part === TRAIN
assert.equal(info.length, training ? 3840 : 1027)
assert.equal(new Set(info.map(x => x.seed)).size, info.length)
assert.equal(expected.size, info.length)
const output = join(target, mode + '-targets.jsonl')
const points = new Map()
const perBatch = new Map()
const completed = new Map()
const schedules = new Map()
const start = performance.now()
let schema

function add(row) {
  const id = row.batch + '-' + row.matchId
  assert.ok(!points.has(id), 'More than one comparison in a game')
  points.set(id, row)
}
for (const row of info) {
  const used = perBatch.get(row.batch) ?? 0
  if (mode === PILOT && used === PILOT_PER_BATCH) continue
  perBatch.set(row.batch, used + 1)
  add(row)
}

function collect(state, root, decks) {
  const ref = benchmark.get(root.id)
  assert.ok(ref && root.candidateHash === ref.candidateHash)
  for (const key of ['batch', 'owner', 'step', 'seed', 'matchId']) assert.equal(root[key], ref[key])
  assert.ok(expected.has(root.id), 'Missing reference scores')
  const offered = training ? [ref.original, ref.alternative] : undefined
  const r = evaluatePair(state, root, teacher, decks, offered, expected.get(root.id))
  assert.ok(!completed.has(root.id))
  completed.set(root.id, r)
  schema ??= { format: DATASET, fields: boardTargets(state, root.owner).fields,
    classes: Object.values(TURN_RESULT), teacher: TEACHER, benchmark: BENCHMARK }
}

// The archived E27 root records contain no simulated suffix. Stop replaying at
// the same pre-decision hash as E31, then branch twice with the frozen teacher.
for (const job of jobs) {
  const b = job.batch
  if (![...points.values()].some(x => x.batch === b)) continue
  const file = join(temp, 'e23-reliability-a-552b816/private', b, 'schedule.json')
  if (!schedules.has(b)) {
    assert.equal(hash(file), plan.groups.find(g => g.batch === b).schedule)
    schedules.set(b, read(file))
  }
  const schedule = schedules.get(b)
  const bytes = readFileSync(join(w, part, 'private', job.key + '.jsonl.gz'))
  assert.equal(SHA(bytes), job.sha256)
  for (const line of gunzipSync(bytes).toString().trim().split('\n')) {
    const [match, log] = JSON.parse(line)
    const id = b + '-' + match.matchId
    const root = points.get(id)
    if (!root) continue
    const ref = schedule.fixtures[Math.floor((match.matchId - 1) / 2)]
    const decks = [schedule.roster[ref.a], schedule.roster[ref.b]]
    assert.equal(ref.seed, root.seed)
    assert.deepEqual([match.seed, match.deckIds], [ref.seed, decks.map(x => x.id)])
    let state = createSimulationBattle(decks, match.seed, match.startingPlayer)
    for (let step = 1; step < root.step; step++) {
      const entry = log[step - 1]
      assert.equal(entry.step, step)
      state = applyBattleAction(state, entry.owner, entry.action)
    }
    collect(state, root, decks)
    points.delete(id)
    if (completed.size % 100 === 0) console.log(mode, completed.size, 'elapsed seconds', (performance.now() - start) / 1000)
  }
}
assert.equal(points.size, 0)
assert.equal(completed.size, mode === PILOT ? 100 : info.length)
const rows = info.flatMap(x => completed.has(x.id) ? [completed.get(x.id)] : [])
if (mode === TRAIN) {
  const byId = new Map(rows.map(r => [r.id, r]))
  const pilot = lines(join(target, PILOT + '-targets.jsonl'))
  assert.equal(pilot.length, 100)
  for (const r of pilot) assert.deepEqual(JSON.parse(JSON.stringify(byId.get(r.id))), r)
}
const file = join(target, 'target-schema.json')
if (mode === PILOT) writeFileSync(file, JSON.stringify(schema) + '\n', { flag: 'wx' })
else assert.deepEqual(read(file), schema)
writeFileSync(output, rows.map(x => JSON.stringify(x)).join('\n') + '\n', { flag: 'wx' })
console.log(mode, completed.size, 'skipped', rows.filter(r => r.skipped).length, hash(output))
