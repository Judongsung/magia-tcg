import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { TRAINING_SPLIT } from '../../../../../src/constants/ai/learning.ts'
import { applyBattleAction } from '../../../../../src/game/battle/index.ts'
import type { DeckDefinition } from '../../../../../src/game/decks/definition.ts'
import { catalogHash } from '../../../../../src/storage/battle/human.ts'
import { composition } from '../../../diversity/pool.ts'
import { FILE, verified, type Position } from '../dataset/format.ts'
import { inspectPosition, restorePosition } from '../dataset/position.ts'
import { sources } from '../selection.ts'
import { decision, REASON } from './criteria.ts'
import { FORMAT, type ExtractedIndex } from './game.ts'

const [folder] = process.argv.slice(2)
if (!folder) throw new Error('Expected an extracted position archive')
const manifest = JSON.parse(readFileSync(join(folder, FILE.MANIFEST), 'utf8'))
assert.equal(manifest.format, FORMAT)
assert.equal(manifest.catalog, await catalogHash())
const read = (name: string) => verified(folder, name, manifest.files[name])
const plan = JSON.parse(read(FILE.SCHEDULE).toString())
assert.equal(plan.catalog, manifest.catalog)
assert.equal(plan.policy, manifest.files[FILE.POLICY])
read(FILE.POLICY)
const reserved = JSON.parse(read(FILE.RESERVED).toString())
const reservedDecks = new Set(reserved.compositions), reservedSeeds = new Set(reserved.seeds)
for (const deck of plan.roster) assert.ok(reservedDecks.has(composition(deck)))
for (const fixture of plan.fixtures) assert.ok(reservedSeeds.has(fixture.seed))
const decks = new Map<string, DeckDefinition>(plan.roster.map((d: DeckDefinition) => [d.id, d]))
const fixtures = new Map(sources(plan.fixtures).map(s => [s.fixture.seed, s]))
const positions = read(FILE.POSITIONS).toString().trim().split('\n')
const index = read(FILE.INDEX).toString().trim().split('\n')
assert.equal(positions.length, manifest.count)
assert.equal(index.length, positions.length)
const ids = new Set<string>(), games = new Set<number>()

// Reuse a prefix only after proving that the next position continues the same
// recorded trajectory, even if the two proposed moves were both different.
function verifyGame(rows: { position: Position; meta: ExtractedIndex }[]) {
  const { seed, matchId, startingPlayer, deckIds, tier, split } = rows[0].position
  const spec = fixtures.get(seed)
  assert.ok(spec && spec.split === TRAINING_SPLIT.TRAIN && split === spec.split && !games.has(seed))
  assert.equal(matchId, spec.matchId)
  assert.equal(tier, spec.fixture.tier)
  assert.equal(startingPlayer, spec.start)
  assert.deepEqual(deckIds, [plan.roster[spec.fixture.a].id, plan.roster[spec.fixture.b].id])
  assert.ok(rows.length <= manifest.maxPerGame)
  games.add(seed)
  const signatures = new Set<string>()
  let restored = restorePosition(rows[0].position, decks, plan.catalog)
  for (const [i, { position, meta }] of rows.entries()) {
    const { prefix, step, owner, actions, original, alternative, id } = position
    assert.equal(position.seed, seed)
    assert.equal(position.startingPlayer, startingPlayer)
    assert.equal(position.matchId, matchId)
    assert.equal(position.split, split)
    assert.equal(position.tier, tier)
    assert.deepEqual(position.deckIds, deckIds)
    assert.ok(!ids.has(id) && meta.weight === 1 / rows.length)
    ids.add(id)
    if (i > 0) {
      const { position: prev, meta: entry } = rows[i - 1]
      assert.deepEqual(prefix.slice(0, prev.step - 1), prev.prefix)
      assert.deepEqual(prefix[prev.step - 1], { owner: prev.owner, action: prev.actions[entry.recorded] })
      let state = restored.state
      for (const action of prefix.slice(prev.step - 1)) state = applyBattleAction(state, action.owner, action.action)
      restored = inspectPosition(position, state, plan.catalog)
    }
    const { recorded, before, after, reasons, swings, slot, weight: _, ...fields } = meta
    assert.ok(actions[recorded] && actions[before] && actions[after])
    if (before === after) assert.equal(original, recorded)
    else assert.deepEqual(new Set([original, alternative]), new Set([before, after]))
    const pair = { step, original, alternative, recorded, before, after }
    const choice = decision(restored.state, owner, pair, restored.candidates)
    assert.ok(!signatures.has(choice.signature))
    signatures.add(choice.signature)
    for (const swing of swings) {
      assert.ok(swing.step >= step && swing.turn >= position.turn && swing.turn <= position.turn + 1)
      choice.reasons.add(swing.to === owner ? REASON.GAIN : REASON.LOSS)
    }
    if (slot === REASON.RANDOM) choice.reasons.add(slot)
    if (reasons.includes(REASON.ENDING)) choice.reasons.add(REASON.ENDING)
    assert.deepEqual([...choice.reasons].sort(), reasons)
    assert.ok(reasons.includes(slot))
    const tags = [...new Set([...restored.index.tags, ...reasons])].sort()
    assert.deepEqual(fields, { ...restored.index, tags })
  }
}

let rows: Parameters<typeof verifyGame>[0] = []
for (const [i, line] of positions.entries()) {
  const position: Position = JSON.parse(line)
  if (rows.length && rows[0].position.seed !== position.seed) {
    verifyGame(rows)
    rows = []
  }
  rows.push({ position, meta: JSON.parse(index[i]) })
}
verifyGame(rows)
assert.equal(games.size, manifest.totals.matches - (manifest.perGame[0] ?? 0))
console.log('Verified', ids.size, 'positions from', games.size, 'training fixtures')
