import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { TRAINING_SPLIT } from '../../../../../src/constants/ai/learning.ts'
import { hash } from '../../planGeneration.ts'
import { KIND, type Kind } from '../dataset/classify.ts'
import { FILE, FORMAT, verified, type IndexRow } from '../dataset/format.ts'
import type { Source } from '../selection.ts'

export type Offer = { matchId: number; step: number; alternative: number; kind: Kind; probability: number; strategy: string }

export function selectionReport(path: string, digest: string, index: IndexRow[], end: number) {
  const bytes = readFileSync(path)
  assert.equal(hash(bytes), digest)
  const { picks, gaps, supply, budget, archetypes } = JSON.parse(bytes.toString())
  const selected = new Set(index.map(row => row.matchId))
  const attempted: Offer[] = picks.slice(0, end)
  const accepted = attempted.filter(offer => selected.has(offer.matchId))
  const collisions = attempted.filter(offer => !selected.has(offer.matchId))
  assert.equal(accepted.length, index.length)
  for (const [i, row] of index.entries()) {
    const offer = accepted[i]
    assert.ok(offer.matchId === row.matchId && offer.step === row.step &&
      offer.kind === row.kind && offer.strategy === row.strategy)
  }

  return { budget, supply, gaps, collisions, archetypes }
}

export function unusedTraining(order: Source[], archive: string, schedule: string, parent?: string) {
  const bytes = readFileSync(join(archive, FILE.MANIFEST))
  const prior = JSON.parse(bytes.toString())
  assert.equal(prior.format, FORMAT)
  assert.ok(prior.files[FILE.SCHEDULE] === schedule || (parent && prior.files[FILE.SCHEDULE] === parent),
    'Archive belongs to a different schedule')
  const lines = verified(archive, FILE.INDEX, prior.files[FILE.INDEX]).toString().trim().split('\n')
  const used = new Set(lines.map(line => (JSON.parse(line) as IndexRow).seed))
  assert.ok(used.size === lines.length && lines.length === prior.count)
  const remaining = order.filter(s => s.split === TRAINING_SPLIT.TRAIN && !used.has(s.fixture.seed))

  return { remaining, digest: hash(bytes) }
}

export function plannedOrder(order: Source[], base: string, file: string, schedule: string, blocks: string[], parent?: string) {
  const { remaining, digest } = unusedTraining(order, base, schedule, parent)
  const bytes = readFileSync(file)
  const { archive, schedule: expected, blocks: source, budget, picks, targets, minProbability } = JSON.parse(bytes.toString())
  assert.equal(expected, schedule)
  assert.equal(archive, digest)
  assert.deepEqual(source, blocks)
  assert.ok(Number.isSafeInteger(budget) && budget > 0 && budget <= picks.length)
  assert.ok(Number.isFinite(minProbability) && minProbability > 0)
  const fixtures = new Map(remaining.map(s => [s.matchId, s]))
  const items = (picks as Offer[]).map(pick => {
    const spec = fixtures.get(pick.matchId)
    assert.ok(spec, 'Repeated, reserved or unknown fixture: ' + pick.matchId)
    fixtures.delete(pick.matchId)
    assert.ok(Object.values(KIND).includes(pick.kind) && targets[pick.kind] > 0)
    assert.ok(pick.probability >= minProbability && pick.probability <= 1)
    assert.ok(Number.isSafeInteger(pick.step) && pick.step > 0 && Number.isSafeInteger(pick.alternative))

    return { spec, pick }
  })

  return { items, budget, selection: { archive, plan: hash(bytes), targets, minProbability } }
}
