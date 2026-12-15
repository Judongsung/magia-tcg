import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { replayMatch } from '../ai-simulation/matches/match.ts'
import { readRun, recordedGames } from '../ai-simulation/results/logs.ts'
import { winningPositions } from '../ai-simulation/studies/winningPositions.ts'
import { finishTurn, type auditRun } from './audit.ts'
import { MAX_CORRECTION, residualPolicies, VARIANT } from './inference.ts'

const REFERENCE = 'A'
const [folder, root] = process.argv.slice(2)
if (!folder || !root) throw new Error('Usage: node scripts/ai-training/screen.ts <capacity-model-directory> <previous-comparison>')

const report = JSON.parse(readFileSync(join(folder, 'report.json'), 'utf8'))
const groups: Record<string, { representative: string; validationMean: number }> = report.architectures
const pairs: Awaited<ReturnType<typeof auditRun>> = JSON.parse(readFileSync(join(root, 'audit.json'), 'utf8'))
const models = Object.fromEntries(Object.entries(groups).map(([id, { representative }]) => {
  const data = readFileSync(join(folder, representative + '.json'), 'utf8')

  assert.equal(createHash('sha256').update(data).digest('hex'), report.models[representative].sha256)
  return [id, JSON.parse(data)]
}))
const policies = residualPolicies(models)
const fixed = winningPositions([])
const results = Object.fromEntries(Object.entries(policies).map(([name, choose]) => [
  name, { fixedWins: fixed.filter(t => finishTurn(t.state, choose).won).length, missed: 0 },
]))
const rows: { directory: string; matchId: number; turn: number; missed: string[] }[] = []

for (const pair of pairs) {
  const directory = join(root, pair.directory)
  const run = readRun(directory)
  for await (const { match, actions } of recordedGames(directory)) {
    const example = pair.tactics.find(t => t.matchId === match.matchId)
    if (!example) continue
    assert.equal(match.trial?.variant, VARIANT.BASELINE)
    const [left, right] = match.deckIds.map(id => run.decks.find(d => d.id === id))
    assert.ok(left && right)
    replayMatch([left, right], match, actions, false, (state, entry) => {
      if (entry.step !== example.firstStep) return
      const missed = []

      for (const [id, choose] of Object.entries(policies)) {
        if (!finishTurn(state, choose, [left, right]).won) {
          missed.push(id)
          results[id].missed++
        }
      }
      rows.push({ directory: pair.directory, matchId: match.matchId, turn: state.turn, missed })
    })
  }
}
assert.equal(rows.length, pairs.reduce((n, pair) => n + pair.tactics.length, 0))
assert.ok(rows.length > 0 && results[VARIANT.BASELINE].missed === 0)

const eligible = Object.keys(groups).filter(id => id !== REFERENCE && results[id].fixedWins === fixed.length)
const [candidate] = eligible.sort((a, b) => results[a].missed - results[b].missed || groups[a].validationMean - groups[b].validationMean)
if (!candidate) throw new Error('No expanded model passed the fixed tactical cases')

const output = { root, limit: MAX_CORRECTION, fixed: fixed.length, turns: rows.length, results, reference: REFERENCE, candidate, rows }
writeFileSync(join(folder, 'screen.json'), JSON.stringify(output, null, 2))
console.log('Winning turns:', rows.length, 'Fixed cases:', fixed.length)
console.table(results)
console.log('Head-to-head:', groups[REFERENCE].representative, groups[candidate].representative)
