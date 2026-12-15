import assert from 'node:assert/strict'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TRAINING_SPLIT } from '../../../src/constants/ai/learning.ts'
import { BATTLE_PHASE } from '../../../src/constants/battle/rules.ts'
import { replayMatch } from '../../ai-simulation/matches/match.ts'
import { createRunDirectory, readRun, recordedGames } from '../../ai-simulation/results/logs.ts'
import { splitForSeed } from '../extract.ts'
import { groupIndices, MAX_PER_SOURCE, policyActions } from './actions.ts'
import { encodeCandidates, POLICY_COLUMNS, POLICY_VERSION } from './features.ts'

const ROOT = 'temp/ai-policy'
const MANIFEST = 'manifest.json'
const folder = process.argv[2]
if (!folder) throw new Error('Usage: node scripts/ai-training/policy/extract.ts <verified dataset folder>')
const manifest = JSON.parse(readFileSync(join(folder, MANIFEST), 'utf8'))
if (!manifest.games || manifest.rejected || manifest.duplicates) throw new Error('A complete, unique dataset is required')
const directory = createRunDirectory(ROOT)
const seen = new Set<string>()
const splits = Object.fromEntries(Object.values(TRAINING_SPLIT).map(split => [
  split, { games: 0, decisions: 0, forced: 0, sampled: 0, missing: 0, candidates: 0 },
]))

console.log(directory)
for (const { directory: source } of manifest.sources) {
  const run = readRun(source)
  if (run.catalog) throw new Error('Only standard catalog games are supported')
  for await (const { match, actions } of recordedGames(source)) {
    assert.ok(match.stateHash && match.result && !match.error && !seen.has(match.stateHash))
    const [left, right] = match.deckIds.map(id => run.decks.find(d => d.id === id))
    assert.ok(left && right)

    const split = splitForSeed(match.seed)
    const stats = splits[split]
    const rows: Int8Array[] = []
    const labels: [number, number, number, number, number, number[]][] = []

    replayMatch([left, right], match, actions, false, (state, entry) => {
      if (state.phase !== BATTLE_PHASE.PLAYING) return
      const { candidates, selected, sampled } = policyActions(state, entry.owner, entry.action)
      if (selected < 0) {
        if (!sampled) throw new Error('Unmatched legal action: ' + JSON.stringify(entry))
        stats.missing++
        return
      }
      if (candidates.length === 1) {
        stats.forced++
        return
      }
      // Candidates are contiguous in the byte stream. Labels index into this decision only.
      rows.push(encodeCandidates(state, entry.owner, candidates))
      labels.push([candidates.length, selected, entry.turn, entry.step, entry.owner, groupIndices(candidates)])
      stats.sampled += Number(sampled)
      stats.candidates += candidates.length
    })
    assert.ok(labels.length)
    appendFileSync(join(directory, split + '.bin'), Buffer.concat(rows.map(row => Buffer.from(row.buffer))))
    appendFileSync(join(directory, split + '.jsonl'), JSON.stringify({ seed: match.seed, hash: match.stateHash, labels }) + '\n')
    seen.add(match.stateHash)
    stats.games++
    stats.decisions += labels.length
  }
  console.log('Replayed', seen.size, '/', manifest.games)
}
assert.equal(seen.size, manifest.games)
for (const [name, stats] of Object.entries(splits)) assert.equal(stats.games, manifest.splits[name].games)
writeFileSync(join(directory, MANIFEST), JSON.stringify({
  source: folder, version: POLICY_VERSION, columns: POLICY_COLUMNS, limit: MAX_PER_SOURCE, splits,
}, null, 2))
console.table(splits)
