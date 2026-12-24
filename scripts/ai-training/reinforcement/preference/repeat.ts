import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { catalogHash } from '../../../../src/storage/battle/human.ts'
import { checkpoint } from '../../selfplay/game.ts'
import { runLanes } from '../batchedGames.ts'
import { directml, MODEL } from '../inference.ts'
import { hash } from '../planGeneration.ts'
import { episodeSampler } from '../trajectory.ts'
import { VALUE_PHASE } from '../valueSchedule.ts'
import { frozenFeatures } from './features.ts'
import { difference, informative, pairedStarts, repetitions, verifySuffix, type Comparison } from './replicates.ts'
import { restore, trainingLogs, type Branch } from './restore.ts'
import { sources } from './selection.ts'
import { finish } from './suffix.ts'

const DEFAULT_ROUNDS = 8
const SIDES = 2
const CONTROL_PAIRS = 4
const { positionals, values } = parseArgs({ allowPositionals: true, options: {
  rounds: { type: 'string' }, directml: { type: 'string' },
} })
const [folder, dataset, output] = positionals
const rounds = Number(values.rounds ?? DEFAULT_ROUNDS)
if (positionals.length !== 3 || !values.directml || !Number.isSafeInteger(rounds) || rounds <= 0) {
  throw new Error('Expected frozen source, comparison data, output, --directml <python> and positive --rounds')
}
const schedule = readFileSync(join(folder, 'schedule.json'))
const plan = JSON.parse(schedule.toString())
const actor = checkpoint(join(folder, 'policy.json'))
const source = readFileSync(join(dataset, 'source.json'))
const meta = JSON.parse(source.toString())
const manifest = readFileSync(join(dataset, 'complete.json'))
const completed = JSON.parse(manifest.toString())
assert.equal(hash(source), completed.digest)
assert.equal(hash(schedule), meta.schedule)
assert.equal(actor.hash, meta.policy)
assert.equal(plan.policy, actor.hash)
assert.equal(plan.catalog, meta.catalog)
assert.equal(plan.catalog, await catalogHash())
assert.equal(plan.temperature, meta.temperature)
assert.equal(plan.phase, VALUE_PHASE)
assert.ok(!plan.compact && plan.temperature > 0 && Number.isSafeInteger(plan.directmlBatch) && plan.directmlBatch > 0)

function restorePairs() {
  const logs = trainingLogs(folder, plan, meta.schedule)
  assert.deepEqual(logs.blocks, meta.blocks)
  const fixtures = new Map(sources(plan.fixtures, plan.extension?.start).map(item => [item.matchId, item]))
  const encoder = frozenFeatures(actor.model)
  const seen = new Set<number>()
  const cases: { root: Branch; label: number; seeds: ReturnType<typeof repetitions> }[] = []
  for (const marker of completed.markers) {
    assert.equal(marker.offset, seen.size)
    assert.equal(marker.digest, completed.digest)
    const block = readFileSync(join(dataset, 'pairs-' + marker.offset + '.jsonl'))
    assert.equal(hash(block), marker.checksum)
    const lines = block.length ? block.toString().trim().split('\n') : []
    assert.equal(lines.length, marker.size)
    for (const line of lines) {
      const row: Comparison = JSON.parse(line)
      const spec = fixtures.get(row.matchId)
      assert.ok(spec && !seen.has(row.seed) && spec.fixture.seed === row.seed && spec.split === row.split)
      seen.add(row.seed)
      if (!informative(row)) continue
      const game = logs.get(row.matchId)
      const pick = meta.selection ? { step: row.step, alternative: row.alternative } : undefined
      const { picked } = restore(plan, spec, game, encoder, pick)
      assert.ok(picked)
      assert.deepEqual(row.result, game.match.result)
      assert.deepEqual(row, { ...JSON.parse(JSON.stringify(picked.evidence)), result: row.result,
        replay: row.replay, points: row.points, check: row.check })
      verifySuffix(picked, row.replay)
      cases.push({ root: picked, label: Math.sign(row.points), seeds: repetitions(picked, rounds) })
    }
  }
  assert.ok(seen.size > 0 && seen.size === (completed.collected ?? meta.count))

  return cases
}

const cases = restorePairs()
const identity = { dataset: hash(manifest), policy: actor.hash, rounds, pairs: cases.length,
  scripts: ['repeat.ts', 'replicates.ts', 'suffix.ts'].map(file => hash(readFileSync(join(import.meta.dirname, file)))) }
mkdirSync(output, { recursive: true })
const config = join(output, 'config.json')
if (!existsSync(config)) writeFileSync(config, JSON.stringify(identity), { flag: 'wx' })
assert.deepEqual(JSON.parse(readFileSync(config, 'utf8')), identity)
console.log(new Date(), 'verified training pairs', cases.length)
const server = directml(values.directml, folder, plan.directmlBatch)
const boundary = { checks: 0, changed: 0, maxError: 0 }
const start = episodeSampler(actor.model, plan.temperature, boundary)
const checksums: string[] = []

async function collect(round: number) {
  const path = join(output, 'round-' + round + '.jsonl')
  const done = path + '.sha256'
  if (existsSync(done)) {
    const checksum = hash(readFileSync(path))
    assert.equal(checksum, readFileSync(done, 'utf8'))

    return checksum
  }

  const outcomes: Awaited<ReturnType<typeof finish>>[] = []
  await runLanes(server, plan.directmlBatch, cases.length * SIDES, async task => {
    const i = Math.floor(task / SIDES)
    const { root, seeds } = cases[i]
    const branch = pairedStarts(root, seeds[round])[task % SIDES]
    const reply = await finish(branch, start, server.scorer(MODEL.CURRENT, root.evidence.matchId))
    if (i < CONTROL_PAIRS) verifySuffix(branch, reply)
    outcomes[task] = reply
  })

  const lines = cases.map(({ root, label, seeds }, i) => {
    const { matchId, step, owner, seed, turn, tier, original, alternative, group, actions } = root.evidence
    const [left, right] = outcomes.slice(SIDES * i, SIDES * (i + 1))
    const points = difference(owner, left.result, right.result)
    const paths = [left, right].map(({ result, turns, suffix, unknown }) => ({
      result, turns, steps: suffix.length, actionsHash: hash(JSON.stringify(suffix)), unknown,
    }))

    return JSON.stringify({ matchId, step, owner, seed, turn, tier, round, seeds: seeds[round],
      sameSource: group[original] === group[alternative], actions: [actions[original], actions[alternative]],
      label, paths, points, aligned: label * points })
  })
  const data = lines.length ? lines.join('\n') + '\n' : ''
  writeFileSync(path + '.part', data)
  renameSync(path + '.part', path)
  const checksum = hash(data)
  writeFileSync(done + '.part', checksum)
  renameSync(done + '.part', done)

  return checksum
}

try {
  for (let round = 0; round < rounds; round++) {
    checksums.push(await collect(round))
    console.log(new Date(), round + 1, '/', rounds)
  }
  const stats = await server.finish()
  const done = join(output, 'complete.json')
  const result = { identity, checksums }
  if (!existsSync(done)) writeFileSync(done, JSON.stringify(result), { flag: 'wx' })
  assert.deepEqual(JSON.parse(readFileSync(done, 'utf8')), result)
  console.log(new Date(), 'complete', stats, boundary)
} catch (error) {
  server.abort(error instanceof Error ? error : new Error(String(error)))
  throw error
}
