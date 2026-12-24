import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { TRAINING_SPLIT } from '../../../../../src/constants/ai/learning.ts'
import { catalogHash } from '../../../../../src/storage/battle/human.ts'
import type { DeckDefinition } from '../../../../../src/game/decks/definition.ts'
import { checkpoint } from '../../../selfplay/game.ts'
import { hash } from '../../planGeneration.ts'
import { frozenFeatures } from '../features.ts'
import { difference } from '../replicates.ts'
import { FILE, FORMAT, inputHash, newDirectory, save, verified, type Position, type Outcome } from './format.ts'
import { restorePosition } from './position.ts'

const BLOCK = 256
const VERSION = 1
const { positionals, values } = parseArgs({ allowPositionals: true, options: { model: { type: 'string' } } })
const [folder, output] = positionals
if (positionals.length !== 2) throw new Error('Expected an archive, a new output and optionally --model <policy.json>')
const bytes = readFileSync(join(folder, FILE.MANIFEST))
const archive = JSON.parse(bytes.toString())
assert.equal(archive.format, FORMAT)
assert.equal(archive.catalog, await catalogHash(), 'Archive rules differ from the current catalog')
const read = (name: string) => verified(folder, name, archive.files[name]).toString()
const schedule = read(FILE.SCHEDULE)
const plan = JSON.parse(schedule)
const decks = new Map<string, DeckDefinition>(plan.roster.map((d: DeckDefinition) => [d.id, d]))
assert.equal(plan.catalog, archive.catalog)
assert.equal(plan.policy, archive.files[FILE.POLICY])
const actor = checkpoint(values.model ?? join(folder, FILE.POLICY))
if (!values.model) assert.equal(actor.hash, plan.policy)
const encoder = frozenFeatures(actor.model)
const lines = (file: string) => read(file).trim().split('\n')
const positions = lines(FILE.POSITIONS)
const outcomes = lines(FILE.OUTCOMES)
const index = lines(FILE.INDEX)
assert.ok(positions.length && [index, positions, outcomes].every(x => x.length === archive.count))
const seeds = new Set<number>()
const ids = new Set<string>()
const origin = { archive: hash(bytes), policy: plan.policy, collection: archive.collection, repeat: archive.repeat }
const meta = { version: VERSION, schedule: hash(schedule), policy: actor.hash, catalog: archive.catalog,
  temperature: archive.temperature, count: positions.length, rawWidth: encoder.rawWidth, origin }
newDirectory(output)
const digest = save(output, FILE.SOURCE, JSON.stringify(meta))
const markers = []
const collisions: string[] = []

function encode(i: number) {
  const position: Position = JSON.parse(positions[i])
  const { seed, id, owner, actions, original, alternative, split } = position
  assert.ok(!ids.has(id) && !seeds.has(seed), 'Repeated decision or fixture')
  ids.add(id)
  seeds.add(seed)
  assert.ok(split === TRAINING_SPLIT.TRAIN || split === TRAINING_SPLIT.VALIDATION)
  const { state, candidates, index: fields } = restorePosition(position, decks, archive.catalog)
  assert.deepEqual(fields, JSON.parse(index[i]))
  // The existing policy encoder masks hidden cards and deck order. No suffix,
  // outcome, label, archive type or source probability is given to the encoder.
  const { shared, arms, scores, group } = encoder.extract(state, owner, candidates)
  const outcome: Outcome = JSON.parse(outcomes[i])
  assert.equal(outcome.id, id)
  const { points, result, replay } = outcome
  assert.equal(points, difference(owner, result, replay.result))
  if (actor.hash === plan.policy) {
    assert.equal(inputHash({ shared, arms, scores }), outcome.inputHash, 'Feature drift at ' + id)
  }
  if (arms[original].every((value, j) => value === arms[alternative][j])) {
    assert.notEqual(actor.hash, plan.policy, 'Source lost a distinguishable pair at ' + id)
    collisions.push(id)
  }

  return JSON.stringify({ ...fields, actions, original, alternative, group, scores, shared, arms,
    points, result, replay: { result: replay.result } })
}

for (let offset = 0; offset < positions.length; offset += BLOCK) {
  const size = Math.min(BLOCK, positions.length - offset)
  const rows = Array.from({ length: size }, (_, j) => encode(offset + j))
  const checksum = save(output, 'pairs-' + offset + '.jsonl', rows.join('\n') + '\n')
  markers.push({ offset, size, checksum, digest })
  console.log(new Date(), 'encoded', offset + size, '/', positions.length)
}
save(output, FILE.COMPLETE, JSON.stringify({ digest, markers, collisions }))
console.log('Verified', ids.size, 'positions, indistinguishable pairs', collisions.length, 'policy', actor.hash)
