import assert from 'node:assert/strict'
import { appendFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { hash } from '../../planGeneration.ts'
import { checkExtension } from '../balance/extension.ts'
import { FILE, newDirectory, save, verified } from '../dataset/format.ts'
import { extractGame, FORMAT } from './game.ts'
import type { RankedGame } from './ranking.ts'
import { MAX_POSITIONS } from './sample.ts'
import { openSource } from './source.ts'

const [output, ...inputs] = process.argv.slice(2)
if (!inputs.length || inputs.length % 2) throw new Error('Expected new output and (source, rank cache) pairs in generation order')
const totals = { matches: 0, decisions: 0, eligible: 0, distinct: 0, disagreements: 0, checks: 0, selected: 0 }
const tags = new Map<string, number>(), slots = new Map<string, number>(), sizes = new Map<number, number>()
const seeds = new Set<number>(), ids = new Set<string>()
type Identity = Awaited<ReturnType<typeof openSource>>['identity']
const generations: (Identity & { ranks: string; results: string })[] = []
let previous: { schedule: Buffer; reserved: Buffer } | undefined
let producers: string[] | undefined
let before: string | undefined, after: string | undefined

newDirectory(output)
const dataFiles = [FILE.INDEX, FILE.POSITIONS]
for (const name of dataFiles) save(output, name, '')

async function include(folder: string, cache: string) {
  const { digest, markers } = JSON.parse(readFileSync(join(cache, FILE.COMPLETE), 'utf8'))
  const config = JSON.parse(verified(cache, FILE.CONFIG, digest).toString())
  const source = await openSource(folder)
  const { identity, plan, order } = source
  assert.deepEqual({ schedule: config.schedule, policy: config.policy, blocks: config.blocks, count: config.count }, identity)
  if (previous) {
    checkExtension(previous.schedule, plan)
    assert.equal(plan.exclusions, hash(previous.reserved), 'Unexpected parent exclusion list')
  }
  previous = { schedule: verified(folder, FILE.SCHEDULE, identity.schedule), reserved: readFileSync(join(folder, FILE.RESERVED)) }
  producers ??= config.producers
  assert.ok(producers?.length)
  assert.deepEqual(config.producers, producers, 'Different ranking implementations')
  before ??= config.before
  after ??= config.after
  assert.ok(before && after && before !== after && before === config.before && after === config.after)
  let cursor = 0
  for (const marker of markers) {
    assert.ok(marker.offset === cursor && marker.digest === digest && marker.size > 0)
    const ranks = verified(cache, marker.file, marker.checksum).toString().trim().split('\n')
    assert.equal(ranks.length, marker.size)
    const positions: string[] = [], index: string[] = []
    for (const line of ranks) {
      const game: RankedGame = JSON.parse(line)
      const spec = order[cursor++]
      assert.ok(spec && !seeds.has(game.seed), 'Duplicate or unexpected fixture')
      seeds.add(game.seed)
      const result = extractGame(source, spec, game)
      totals.matches++
      totals.decisions += result.total
      totals.eligible += result.eligible
      totals.distinct += result.distinct
      totals.disagreements += result.disagreements
      totals.checks += result.checks
      totals.selected += result.records.length
      sizes.set(result.records.length, (sizes.get(result.records.length) ?? 0) + 1)
      for (const record of result.records) {
        const { id, reasons, slot } = record.index
        assert.ok(!ids.has(id), 'Duplicate decision')
        ids.add(id)
        for (const reason of reasons) tags.set(reason, (tags.get(reason) ?? 0) + 1)
        slots.set(slot, (slots.get(slot) ?? 0) + 1)
        positions.push(JSON.stringify(record.position))
        index.push(JSON.stringify(record.index))
      }
    }
    if (positions.length) {
      appendFileSync(join(output, FILE.POSITIONS), positions.join('\n') + '\n')
      appendFileSync(join(output, FILE.INDEX), index.join('\n') + '\n')
    }
    console.log(new Date(), cursor, '/', order.length, 'games, cumulative positions', totals.selected)
  }
  assert.equal(cursor, order.length)
  generations.push({ ...identity, ranks: digest, results: hash(JSON.stringify(markers)) })
}

for (let i = 0; i < inputs.length; i += 2) await include(inputs[i], inputs[i + 1])
assert.ok(previous && totals.selected > 0)
const last = inputs.at(-2)!
const plan = JSON.parse(previous.schedule.toString())
const files = {
  [FILE.SCHEDULE]: save(output, FILE.SCHEDULE, previous.schedule),
  [FILE.POLICY]: save(output, FILE.POLICY, verified(last, FILE.POLICY, plan.policy)),
  [FILE.RESERVED]: save(output, FILE.RESERVED, previous.reserved),
  ...Object.fromEntries(dataFiles.map(name => [name, hash(readFileSync(join(output, name)))])),
}
const manifest = { format: FORMAT, catalog: plan.catalog, before, after, generations, files, count: totals.selected,
  maxPerGame: MAX_POSITIONS, totals, perGame: Object.fromEntries(sizes),
  slots: Object.fromEntries(slots), reasons: Object.fromEntries(tags) }
save(output, FILE.MANIFEST, JSON.stringify(manifest, null, 2))
console.log(totals, manifest.perGame, manifest.slots, manifest.reasons)
