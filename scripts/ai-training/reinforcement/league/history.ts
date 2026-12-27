import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { isValidSeed } from '../../../../src/game/battle/random.ts'
import { hash } from '../planGeneration.ts'
import { reservations } from './schedule.ts'

const BASE = 'inputs/base-exclusions.json'
const INDEX = 'e19-b-continuation-index.json'

// Each batch's exclusions.json predates that batch. Rebuild from verified receipts
// so the last completed batch is never left out of the next training run.
export function freezeHistory(root: string, output: string, smoke: boolean) {
  const read = (path: string) => JSON.parse(readFileSync(join(root, path), 'utf8'))
  const index = read(INDEX)
  assert.ok(index.finished === true || smoke, 'Collection is still running. Only --smoke may use a live snapshot.')
  const base = reservations(join(root, BASE))
  assert.ok(!base.smoke || smoke, 'Cannot promote a smoke-test snapshot')
  const { seeds, decks, cases, counts } = base
  let games = 0
  let selected = 0
  for (const row of index.batches) {
    assert.match(row.batch, /^\d+$/)
    const dir = join('batches', row.batch)
    assert.deepEqual(read(join(dir, 'archive.receipt.json')), row.archive)
    const reserved = read(join(dir, 'original/reserved.json'))
    const used = new Set<number>(reserved.seeds)
    assert.ok(used.size === row.seeds && row.games === used.size * 2)
    assert.equal(reserved.compositions.length, row.games)
    for (const seed of used) {
      const key = hash(String(seed))
      assert.ok(isValidSeed(seed) && seed && !seeds.has(key), 'Repeated or invalid B seed')
      seeds.add(key)
    }
    for (const signature of reserved.compositions) {
      assert.ok(typeof signature === 'string' && signature.length)
      const key = hash(signature)
      assert.ok(!decks.has(key), 'Repeated B deck')
      decks.add(key)
    }
    const { offers } = read(join(dir, 'comparisons/selection.json'))
    assert.equal(offers.length, row.initial)
    for (const { seed, matchId, step, cell } of offers) {
      const key = [seed, matchId, step].join('/')
      assert.ok(Number.isSafeInteger(matchId) && matchId >= 1 && matchId <= row.games &&
        Number.isSafeInteger(step) && step >= 1, 'Invalid B match or step')
      assert.ok(used.delete(seed) && !cases.has(key) && Object.hasOwn(counts, cell), 'Invalid B selection')
      cases.add(key)
      counts[cell]++
    }
    games += row.games
    selected += offers.length
  }
  assert.equal(games, index.totals.games)
  assert.equal(selected, index.totals.initial)
  const snapshot = { seedHashes: [...seeds], compositionHashes: [...decks], caseIds: [...cases],
    priorCellCounts: counts, smoke, batches: index.batches.length }
  mkdirSync(dirname(output), { recursive: true })
  writeFileSync(output, JSON.stringify(snapshot), { flag: 'wx' })

  return { games, selected, seeds: seeds.size, decks: decks.size, cases: cases.size, smoke }
}
