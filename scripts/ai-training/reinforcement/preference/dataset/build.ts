import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { catalogHash } from '../../../../../src/storage/battle/human.ts'
import { replayMatch } from '../../../../ai-simulation/matches/match.ts'
import { composition } from '../../../diversity/pool.ts'
import { groupIndices, policyActions } from '../../../policy/actions.ts'
import { hash } from '../../planGeneration.ts'
import { VALUE_PHASE } from '../../valueSchedule.ts'
import { selectionReport } from '../balance/plan.ts'
import { informative, verifySuffix, type Comparison } from '../replicates.ts'
import { trainingLogs } from '../restore.ts'
import { sources, type Source } from '../selection.ts'
import { describe } from './classify.ts'
import { caseId, FILE, fingerprint, FORMAT, inputHash, newDirectory, save, verified,
  type IndexRow, type Outcome, type Position } from './format.ts'

const { positionals, values } = parseArgs({ allowPositionals: true, options: {
  repeats: { type: 'string' }, plan: { type: 'string' },
} })
const [folder, collection, output] = positionals
if (positionals.length !== 3) throw new Error('Expected self-play folder, comparisons, output [--repeats folder]')
const rawManifest = readFileSync(join(collection, FILE.COMPLETE))
const completed = JSON.parse(rawManifest.toString())
const meta = JSON.parse(verified(collection, FILE.SOURCE, completed.digest).toString())
const schedule = verified(folder, FILE.SCHEDULE, meta.schedule)
const plan = JSON.parse(schedule.toString())
assert.equal(plan.phase, VALUE_PHASE)
assert.equal(plan.catalog, await catalogHash())
assert.equal(plan.catalog, meta.catalog)
assert.equal(plan.policy, meta.policy)
assert.equal(plan.temperature, meta.temperature)
const logs = trainingLogs(folder, plan, meta.schedule)
assert.deepEqual(logs.blocks, meta.blocks)
const lookup = new Map(sources(plan.fixtures, plan.extension?.start).map(s => [s.matchId, s]))
const positions: string[] = [], outcomes: string[] = [], index: IndexRow[] = []
const ids = new Set<string>(), seeds = new Set<number>()
const training = new Map<number, Comparison>()
const counts = new Map<string, number>()

function archive(row: Comparison, spec: Source) {
  const { matchId, seed, step, owner, turn, split, tier, original, alternative, actions } = row
  const { match, actions: history, decisions } = logs.get(matchId)
  const { startingPlayer, deckIds } = match
  const decks = [plan.roster[spec.fixture.a], plan.roster[spec.fixture.b]] as const
  assert.deepEqual(deckIds, decks.map(d => d.id))
  assert.ok(match.matchId === matchId && spec.start === startingPlayer && match.seed === seed && spec.fixture.seed === seed)
  assert.ok(spec.split === split && spec.fixture.tier === tier && match.result && !match.error)
  assert.deepEqual(match.result, row.result)
  const decision = decisions.find(d => d.step === step)
  assert.ok(decision && !decision.sampled && !decision.outOfTurn && decision.selected === original)
  assert.ok(actions[original] && actions[alternative])
  assert.deepEqual(history[step - 1].action, actions[original])
  replayMatch([...decks], match, history, false, (state, entry) => {
    if (entry.step !== step) return
    assert.ok(entry.owner === owner && entry.turn === turn)
    const { candidates, sampled } = policyActions(state, owner)
    assert.ok(!sampled)
    assert.deepEqual(JSON.parse(JSON.stringify(candidates.map(c => c.action))), actions)
    assert.deepEqual(groupIndices(candidates), row.group)
    verifySuffix({ state, evidence: row }, row.replay)
    const stateHash = fingerprint(state)
    const id = caseId(meta.catalog, { ...row, stateHash })
    assert.ok(!ids.has(id) && !seeds.has(seed), 'Duplicate decision or fixture')
    ids.add(id)
    seeds.add(seed)
    const fields = { id, seed, matchId, step, turn, owner, split, tier }
    const position: Position = { ...fields, startingPlayer, deckIds, stateHash, original, alternative, actions,
      prefix: history.slice(0, step - 1).map(({ owner, action }) => ({ owner, action })) }
    const { result, replay, points, randomState, probabilities, check } = row
    const outcome: Outcome = { id, result, replay, points, randomState, probabilities, check,
      originalSuffix: history.slice(step).map(e => e.action), finalHash: match.stateHash, inputHash: inputHash(row) }
    const tags = describe(state, owner, candidates[original], candidates[alternative])
    positions.push(JSON.stringify(position))
    outcomes.push(JSON.stringify(outcome))
    index.push({ ...fields, ...tags })
    counts.set(tags.kind, 1 + (counts.get(tags.kind) ?? 0))
  })
  if (informative(row)) training.set(seed, row)
}

function copyRepeats(from: string) {
  const manifest = readFileSync(join(from, FILE.COMPLETE))
  const { identity, checksums } = JSON.parse(manifest.toString())
  const config = readFileSync(join(from, FILE.CONFIG))
  assert.deepEqual(JSON.parse(config.toString()), identity)
  assert.equal(identity.dataset, hash(rawManifest))
  assert.equal(identity.policy, meta.policy)
  assert.ok(identity.pairs === training.size && identity.rounds === checksums.length)
  const target = join(output, FILE.REPEATS)
  newDirectory(target)
  save(target, FILE.CONFIG, config)
  for (const [i, checksum] of checksums.entries()) {
    const file = 'round-' + i + '.jsonl'
    const bytes = verified(from, file, checksum)
    const seen = new Set<number>()
    for (const line of bytes.length ? bytes.toString().trim().split('\n') : []) {
      const sample = JSON.parse(line)
      const row = training.get(sample.seed)
      assert.ok(row && sample.round === i && !seen.has(row.seed))
      assert.ok(sample.matchId === row.matchId && sample.owner === row.owner && sample.step === row.step)
      assert.deepEqual(sample.actions, [row.actions[row.original], row.actions[row.alternative]])
      assert.equal(sample.label, Math.sign(row.points))
      seen.add(row.seed)
    }
    assert.equal(seen.size, training.size)
    save(target, file, bytes)
    save(target, file + '.sha256', checksum)
  }

  return save(target, FILE.COMPLETE, manifest)
}

for (const marker of completed.markers) {
  assert.ok(marker.digest === completed.digest && marker.offset === index.length)
  const block = verified(collection, 'pairs-' + marker.offset + '.jsonl', marker.checksum)
  for (const line of block.length ? block.toString().trim().split('\n') : []) {
    const row: Comparison = JSON.parse(line)
    const spec = lookup.get(row.matchId)
    assert.ok(spec)
    archive(row, spec)
  }
  assert.equal(index.length, marker.offset + marker.size)
  console.log(new Date(), 'restored', index.length, '/', meta.count)
}
assert.ok(index.length === (completed.collected ?? meta.count) && index.length > 0)
assert.equal(!!values.plan, !!meta.selection, 'Targeted collections require the same --plan file')
const selection = values.plan && { ...meta.selection,
  ...selectionReport(values.plan, meta.selection.plan, index, completed.markers.at(-1).end) }
newDirectory(output)
const files: Record<string, string> = {
  [FILE.SCHEDULE]: save(output, FILE.SCHEDULE, schedule),
  [FILE.POLICY]: save(output, FILE.POLICY, verified(folder, FILE.POLICY, meta.policy)),
  [FILE.POSITIONS]: save(output, FILE.POSITIONS, positions.join('\n') + '\n'),
  [FILE.OUTCOMES]: save(output, FILE.OUTCOMES, outcomes.join('\n') + '\n'),
  [FILE.INDEX]: save(output, FILE.INDEX, index.map(r => JSON.stringify(r)).join('\n') + '\n'),
}
if (plan.extension) {
  const raw = readFileSync(join(folder, FILE.RESERVED))
  const exclusion = JSON.parse(raw.toString())
  const reservedSeeds = new Set(exclusion.seeds)
  const reservedDecks = new Set(exclusion.compositions)
  for (const fixture of plan.fixtures) assert.ok(reservedSeeds.has(fixture.seed))
  for (const deck of plan.roster) assert.ok(reservedDecks.has(composition(deck)))
  files[FILE.RESERVED] = save(output, FILE.RESERVED, raw)
}
const manifest = { format: FORMAT, catalog: meta.catalog, collection: hash(rawManifest), temperature: meta.temperature,
  count: index.length, kinds: Object.fromEntries(counts), files, selection,
  repeat: values.repeats && copyRepeats(values.repeats) }
save(output, FILE.MANIFEST, JSON.stringify(manifest, null, 2))
console.log(manifest)
