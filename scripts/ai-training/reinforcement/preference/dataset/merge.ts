import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { TRAINING_SPLIT } from '../../../../../src/constants/ai/learning.ts'
import { hash } from '../../planGeneration.ts'
import { checkExtension } from '../balance/extension.ts'
import { FILE, FORMAT, newDirectory, save, verified, type IndexRow } from './format.ts'

export function readArchive(folder: string) {
  const manifest = readFileSync(join(folder, FILE.MANIFEST))
  const meta = JSON.parse(manifest.toString())
  assert.equal(meta.format, FORMAT)
  const read = (name: string) => verified(folder, name, meta.files[name])
  const index: IndexRow[] = read(FILE.INDEX).toString().trim().split('\n').map(line => JSON.parse(line))
  assert.ok(index.length > 0 && index.length === meta.count)

  const repeats = join(folder, FILE.REPEATS)
  const complete = verified(repeats, FILE.COMPLETE, meta.repeat)
  const { identity, checksums } = JSON.parse(complete.toString())
  assert.deepEqual(JSON.parse(readFileSync(join(repeats, FILE.CONFIG), 'utf8')), identity)
  assert.equal(identity.dataset, meta.collection)
  assert.equal(identity.policy, meta.files[FILE.POLICY])
  assert.ok(identity.rounds > 0 && identity.rounds === checksums.length)

  return { digest: hash(manifest), meta, read, index, identity,
    round: (file: string, i: number) => verified(repeats, file, checksums[i]) }
}

// Keep the original validation positions and row order. A combined archive
// exports the common repeat prefix. The source archives retain all rounds.
export function mergeArchives(base: string, extra: string, output: string) {
  const first = readArchive(base), next = readArchive(extra)
  const { catalog, temperature } = first.meta
  assert.equal(next.meta.selection?.archive, first.digest, 'Wrong base archive')
  assert.equal(next.meta.catalog, catalog)
  assert.equal(next.meta.temperature, temperature)
  assert.ok(next.index.every(row => row.split === TRAINING_SPLIT.TRAIN), 'Only training fixtures may be appended')
  const rows = [...first.index, ...next.index]
  for (const field of ['seed', 'id', 'matchId'] as const) {
    assert.equal(new Set(rows.map(row => row[field])).size, rows.length, 'Duplicate ' + field)
  }
  const counts = new Map<string, number>()
  for (const { kind } of rows) counts.set(kind, 1 + (counts.get(kind) ?? 0))
  const parents = [first.digest, next.digest]
  const collection = hash(JSON.stringify(parents))
  const history = [...(first.meta.history ?? [])]
  if (first.meta.selection) history.push(first.meta.selection)
  const files: Record<string, string> = {}
  const schedule = next.read(FILE.SCHEDULE)
  assert.equal(first.meta.files[FILE.POLICY], next.meta.files[FILE.POLICY])
  if (first.meta.files[FILE.SCHEDULE] !== next.meta.files[FILE.SCHEDULE]) {
    const plan = JSON.parse(schedule.toString())
    checkExtension(first.read(FILE.SCHEDULE), plan)
    if (first.meta.files[FILE.RESERVED]) assert.equal(plan.exclusions, first.meta.files[FILE.RESERVED])
  }
  newDirectory(output)
  files[FILE.SCHEDULE] = save(output, FILE.SCHEDULE, schedule)
  files[FILE.POLICY] = save(output, FILE.POLICY, first.read(FILE.POLICY))
  if (next.meta.files[FILE.RESERVED]) files[FILE.RESERVED] = save(output, FILE.RESERVED, next.read(FILE.RESERVED))
  for (const file of [FILE.INDEX, FILE.POSITIONS, FILE.OUTCOMES]) {
    files[file] = save(output, file, Buffer.concat([first.read(file), next.read(file)]))
  }

  const target = join(output, FILE.REPEATS)
  newDirectory(target)
  const rounds = Math.min(first.identity.rounds, next.identity.rounds)
  const identity = { dataset: collection, policy: files[FILE.POLICY], rounds, parents,
    pairs: first.identity.pairs + next.identity.pairs }
  save(target, FILE.CONFIG, JSON.stringify(identity))
  const checksums = Array.from({ length: rounds }, (_, i) => {
    const file = 'round-' + i + '.jsonl'
    const checksum = save(target, file, Buffer.concat([first.round(file, i), next.round(file, i)]))
    save(target, file + '.sha256', checksum)

    return checksum
  })
  const repeat = save(target, FILE.COMPLETE, JSON.stringify({ identity, checksums }))
  const manifest = { format: FORMAT, catalog, collection, temperature, parents, history, selection: next.meta.selection,
    count: rows.length, kinds: Object.fromEntries(counts), files, repeat }
  save(output, FILE.MANIFEST, JSON.stringify(manifest, null, 2))

  return manifest
}

if (import.meta.main) {
  const [base, extra, output] = process.argv.slice(2)
  if (!output) throw new Error('Expected base archive, training additions, new output directory')
  const result = mergeArchives(base, extra, output)
  console.log(result.count, 'positions', result.kinds)
}
