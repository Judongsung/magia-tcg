import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { readRun, recordedGames } from '../../ai-simulation/results/logs.ts'
import { replayMatch } from '../../ai-simulation/matches/match.ts'
import { policyActions } from '../policy/actions.ts'
import { entityInputs, entityOptions } from '../policy/entities.ts'
import { actionKey, decisionKey } from './inputs.ts'
import { ANALYZED, CALLS, loadSource, SCAN, SUSPECTS, VERIFIED } from './source.ts'
import { CATEGORY } from './signals.ts'
import { PROPOSED, type Comparison } from './screen.ts'
import { VERDICT, type validate } from './validation.ts'
import type { Suspect } from './scan.ts'

type Verified = Comparison & ReturnType<typeof validate> & { chosenIndex: number; alternativeIndex: number }
const SUMMARY = 'summary.json'
const ACCEPTED = 'accepted.jsonl'
const [output, ...directories] = process.argv.slice(2)
if (!directories.length) throw new Error('Expected output directory and all collection shards')

function rows<T>(directory: string, file: string): T[] {
  return readFileSync(join(directory, file), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line))
}

const categories = Object.values(CATEGORY)
const groups = Object.fromEntries(categories.map(key => [key, {
  signals: 0, selected: 0, compared: 0, second: 0, pairs: 0, invalid: 0, proven: 0, preferred: 0, collisions: 0,
}]))
const games = new Set<number>()
const seeds = new Set<number>()
const modes: Record<string, number> = {}
const accepted = new Map<string, Verified & { part: number }>()
const parts = new Set<number>()
const first = await loadSource(directories[0])
const paths: string[] = []
let decisions = 0
let forced = 0
let hidden = 0
let starting = 0
for (const dir of directories) {
  const { part, ...source } = await loadSource(dir)
  assert.equal(source.parts, directories.length)
  assert.deepEqual(source.config, first.config)
  assert.deepEqual(source.hashes, first.hashes)
  assert.ok(!parts.has(part))
  parts.add(part)
  paths[part] = dir
  const records = new Map<number, number>()
  const calls = rows<{ matchId: number; calls: number[] }>(dir, CALLS)
  const run = readRun(dir)
  const checks = rows<Verified>(dir, VERIFIED)
  const collisions = new Set<Verified>()
  const candidates = new Map<number, Verified[]>()
  for (const row of checks) {
    if (row.verdict !== VERDICT.PROVEN && row.verdict !== VERDICT.PREFERRED) continue
    if (!candidates.has(row.matchId)) candidates.set(row.matchId, [])
    candidates.get(row.matchId)!.push(row)
  }
  for await (const { match, actions } of recordedGames(dir)) {
    assert.ok(match.result && !match.error && match.trial)
    assert.ok(!games.has(match.matchId) && !seeds.has(match.seed))
    const count = actions.filter(entry => entry.owner === ANALYZED).length
    assert.deepEqual(calls[records.size], {
      matchId: match.matchId, calls: [count, match.trial.directPolicy ? actions.length - count : 0],
    })
    games.add(match.matchId)
    seeds.add(match.seed)
    records.set(match.matchId, match.seed)
    if (match.startingPlayer === ANALYZED) starting++
    modes[match.trial.variant] = (modes[match.trial.variant] ?? 0) + 1
    const comparisons = candidates.get(match.matchId)
    if (!comparisons) continue
    const [left, right] = match.deckIds.map(id => run.decks.find(d => d.id === id)!)
    let audited = 0
    replayMatch([left, right], match, actions, false, (state, entry) => {
      for (const row of comparisons) {
        if (entry.step !== row.step) continue
        const { candidates: choices, selected } = policyActions(state, ANALYZED, entry.action)
        assert.equal(row.chosenIndex, selected)
        assert.equal(row.alternativeIndex, policyActions(state, ANALYZED, row.alternative).selected)
        const input = entityInputs(state, ANALYZED, choices, ...entityOptions(source.current[row.current].model.context?.entities))
        assert.equal(decisionKey(input, selected), row.key)
        if (actionKey(input, selected) === actionKey(input, row.alternativeIndex)) collisions.add(row)
        audited++
      }
    })
    assert.equal(audited, comparisons.length)
  }
  const scan = JSON.parse(readFileSync(join(dir, SCAN), 'utf8'))
  const suspects = rows<Suspect>(dir, SUSPECTS)
  const proposals = rows<Comparison>(dir, PROPOSED)
  assert.equal(scan.games, records.size)
  assert.equal(calls.length, records.size)
  assert.equal(scan.selected, suspects.length)
  assert.equal(checks.length, proposals.length)
  decisions += scan.decisions
  forced += scan.forced
  hidden += scan.hidden
  for (const category of categories) {
    const stats = groups[category]
    stats.signals += scan.counts[category].signals
    stats.selected += scan.counts[category].kept
  }
  const remaining = new Map(proposals.map(x => [x.key + x.category, x]))
  for (const row of checks) {
    assert.equal(row.seed, records.get(row.matchId))
    const key = row.key + row.category
    const proposal = remaining.get(key)
    assert.ok(proposal && proposal.matchId === row.matchId && proposal.step === row.step)
    assert.deepEqual(row.alternative, proposal.alternative)
    remaining.delete(key)
    const stats = groups[row.category]
    stats.compared++
    stats.pairs += row.batches.reduce((n, batch) => n + batch.scores.length, 0)
    if (row.batches.length === 2) stats.second++
    if (row.verdict === VERDICT.INVALID) stats.invalid++
    if (row.verdict === VERDICT.PROVEN) stats.proven++
    else if (row.verdict === VERDICT.PREFERRED) stats.preferred++
    else continue
    if (collisions.has(row)) {
      stats.collisions++
      continue
    }

    // Keep the strongest evidence for a decision. Cross-category duplicates
    // remain available in the per-shard logs for diagnostics.
    if (!accepted.has(row.key) || row.verdict === VERDICT.PROVEN) accepted.set(row.key, { part, ...row })
  }
  assert.equal(remaining.size, 0)
}
assert.equal(games.size, first.config.games)
const examples = [...accepted.values()]
const report = {
  directories: paths, games: games.size, starting, modes, decisions, hidden, forced, groups,
  unique: examples.length, sourceGames: new Set(examples.map(item => item.matchId)).size,
}
writeFileSync(join(output, SUMMARY), JSON.stringify(report, null, 2))
writeFileSync(join(output, ACCEPTED), examples.map(item => JSON.stringify(item) + '\n').join(''))
console.table(groups)
console.log(report.games, 'games;', report.unique, 'unique decisions')
