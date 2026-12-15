import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TRAINING_SPLIT } from '../../../src/constants/ai/learning.ts'
import { createRunDirectory, readRun, recordedGames } from '../../ai-simulation/results/logs.ts'
import { splitForSeed } from '../extract.ts'
import { MAX_PER_SOURCE } from './actions.ts'
import { POLICY_COLUMNS, POLICY_VERSION } from './features.ts'
import { MANIFEST, POLICY_ROOT, decisionStats, recordDecisions } from './decisions.ts'

const folder = process.argv[2]
if (!folder) throw new Error('Usage: node scripts/ai-training/policy/extract.ts <verified dataset folder>')
const manifest = JSON.parse(readFileSync(join(folder, MANIFEST), 'utf8'))
if (!manifest.games || manifest.rejected || manifest.duplicates) throw new Error('A complete, unique dataset is required')
const directory = createRunDirectory(POLICY_ROOT)
const seen = new Set<string>()
const splits = Object.fromEntries(Object.values(TRAINING_SPLIT).map(split => [split, decisionStats()]))

console.log(directory)
for (const { directory: source } of manifest.sources) {
  const run = readRun(source)
  if (run.catalog) throw new Error('Only standard catalog games are supported')
  for await (const { match, actions } of recordedGames(source)) {
    assert.ok(match.stateHash && match.result && !match.error && !seen.has(match.stateHash))
    const [left, right] = match.deckIds.map(id => run.decks.find(d => d.id === id))
    assert.ok(left && right)

    recordDecisions(directory, splits[splitForSeed(match.seed)], [left, right], match, actions)
    seen.add(match.stateHash)
  }
  console.log('Replayed', seen.size, '/', manifest.games)
}
assert.equal(seen.size, manifest.games)
for (const [name, stats] of Object.entries(splits)) assert.equal(stats.games, manifest.splits[name].games)
writeFileSync(join(directory, MANIFEST), JSON.stringify({
  source: folder, version: POLICY_VERSION, columns: POLICY_COLUMNS, limit: MAX_PER_SOURCE, splits,
}, null, 2))
console.table(splits)
