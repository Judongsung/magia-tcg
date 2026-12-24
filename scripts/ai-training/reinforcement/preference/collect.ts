import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { catalogHash } from '../../../../src/storage/battle/human.ts'
import { checkpoint } from '../../selfplay/game.ts'
import { reward } from '../../selfplay/turn.ts'
import { runLanes } from '../batchedGames.ts'
import { directml, MODEL } from '../inference.ts'
import { hash } from '../planGeneration.ts'
import { episodeSampler } from '../trajectory.ts'
import { VALUE_PHASE } from '../valueSchedule.ts'
import { plannedOrder } from './balance/plan.ts'
import { frozenFeatures } from './features.ts'
import { restore, trainingLogs, type Branch } from './restore.ts'
import { sources } from './selection.ts'
import { finish } from './suffix.ts'

const DEFAULT_PAIRS = 1024
const BLOCK = 256
const CONTROLS = 8
const SCHEMA = 1
const SCHEDULE = 'schedule.json'
const POLICY = 'policy.json'
const PRODUCERS = ['collect.ts', 'restore.ts', 'features.ts', 'selection.ts', 'suffix.ts']
const { positionals, values } = parseArgs({ allowPositionals: true, options: {
  pairs: { type: 'string' }, directml: { type: 'string' },
  plan: { type: 'string' }, base: { type: 'string' },
} })
const [folder, output] = positionals
if (!values.directml || positionals.length !== 2 || !!values.base !== !!values.plan || (values.plan && values.pairs)) {
  throw new Error('Expected source, destination, --directml <python> and [--pairs count | --base archive --plan file]')
}
const schedule = readFileSync(join(folder, SCHEDULE))
const plan = JSON.parse(schedule.toString())
const actor = checkpoint(join(folder, POLICY))
assert.equal(actor.hash, plan.policy)
assert.equal(plan.catalog, await catalogHash())
assert.equal(plan.phase, VALUE_PHASE)
assert.ok(!plan.compact && plan.temperature > 0 && Number.isSafeInteger(plan.directmlBatch) && plan.directmlBatch > 0)
const order = sources(plan.fixtures, plan.extension?.start)
const encoder = frozenFeatures(actor.model)
const logs = trainingLogs(folder, plan, hash(schedule))
const planned = values.plan && values.base
  ? plannedOrder(order, values.base, values.plan, hash(schedule), logs.blocks, plan.extension?.parent) : undefined
const count = planned?.budget ?? Number(values.pairs ?? DEFAULT_PAIRS)
assert.ok(Number.isSafeInteger(count) && count > 0 && count <= order.length)
if (planned) PRODUCERS.push('balance/plan.ts', 'dataset/classify.ts')
const identity = { version: SCHEMA, schedule: hash(schedule), policy: actor.hash, catalog: plan.catalog,
  selection: planned?.selection,
  temperature: plan.temperature, count, rawWidth: encoder.rawWidth, blocks: logs.blocks,
  producers: PRODUCERS.map(name => hash(readFileSync(join(import.meta.dirname, name)))) }
const digest = hash(JSON.stringify(identity))
mkdirSync(output, { recursive: true })
const metadata = join(output, 'source.json')
if (!existsSync(metadata)) writeFileSync(metadata, JSON.stringify(identity), { flag: 'wx' })
assert.equal(hash(readFileSync(metadata)), digest, 'Collection identity changed on resume')
const server = directml(values.directml, folder, plan.directmlBatch)
const boundary = { checks: 0, changed: 0, maxError: 0 }
const start = episodeSampler(actor.model, plan.temperature, boundary)
const markers = []
let cursor = 0

function next() {
  const item = planned?.items[cursor]
  const source = planned ? item?.spec : order[cursor]
  cursor++
  assert.ok(source, 'Not enough distinct eligible training fixtures')
  const game = logs.get(source.matchId)

  return { game, ...restore(plan, source, game, encoder, item?.pick) }
}

async function run(root: Branch, game: ReturnType<typeof logs.get>, check: boolean) {
  const { evidence } = root
  const score = server.scorer(MODEL.CURRENT, evidence.matchId)
  const result = game.match.result!
  if (check) {
    const control = await finish(root, start, score, game.actions)
    assert.deepEqual(control.result, result)
    assert.equal(control.turns, game.match.turns)
  }
  const replay = await finish(root, start, score)
  const points = (reward(replay.result.winner, evidence.owner) - reward(result.winner, evidence.owner)) / 2

  return { ...evidence, result, replay, points, check }
}

async function collect(offset: number) {
  const size = Math.min(BLOCK, count - offset)
  const path = join(output, 'pairs-' + offset + '.jsonl')
  const done = path + '.json'
  if (existsSync(done)) {
    const saved = JSON.parse(readFileSync(done, 'utf8'))
    assert.ok(saved.digest === digest && saved.offset === offset && saved.begin === cursor)
    assert.ok(saved.size === size || (planned && saved.end === planned.items.length && saved.size < size))
    assert.equal(saved.checksum, hash(readFileSync(path)))
    cursor = saved.end
    return saved
  }
  const begin = cursor
  const rows: string[] = []
  let collisions = 0, completed = 0, informative = 0
  await runLanes(server, plan.directmlBatch, size, async index => {
    let item
    do {
      if (planned && cursor === planned.items.length) return
      item = next()
      collisions += item.collisions
    } while (!item.picked)
    const record = await run(item.picked, item.game, offset + index < CONTROLS)
    if (record.points) informative++
    rows[index] = JSON.stringify(record)
    if (++completed % 32 === 0) console.log(new Date(), 'finished', offset + completed, '/', count)
  })
  assert.equal(completed, rows.length)
  const data = rows.length ? rows.join('\n') + '\n' : ''
  writeFileSync(path + '.part', data)
  renameSync(path + '.part', path)
  const marker = { digest, offset, size: rows.length, begin, end: cursor, collisions, informative, checksum: hash(data) }
  writeFileSync(done + '.part', JSON.stringify(marker))
  renameSync(done + '.part', done)

  return marker
}

try {
  for (let offset = 0; offset < count; offset += BLOCK) {
    const marker = await collect(offset)
    console.log(new Date(), marker)
    markers.push(marker)
    if (planned && cursor === planned.items.length) break
  }
  const stats = await server.finish()
  const collected = markers.reduce((n, m) => n + m.size, 0)
  assert.ok(collected > 0, 'All planned pairs have identical model inputs')
  const manifest = collected < count ? { digest, markers, collected } : { digest, markers }
  const result = join(output, 'complete.json')
  if (!existsSync(result)) writeFileSync(result, JSON.stringify(manifest), { flag: 'wx' })
  assert.deepEqual(JSON.parse(readFileSync(result, 'utf8')), manifest)
  console.log(new Date(), 'complete', stats, boundary)
} catch (error) {
  server.abort(error instanceof Error ? error : new Error(String(error)))
  throw error
}
