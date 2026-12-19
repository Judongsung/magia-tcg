import assert from 'node:assert/strict'
import { appendFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BATTLE_ACTION, BATTLE_PHASE } from '../../../src/constants/battle/rules.ts'
import { replayMatch, type ActionRecord, type MatchRecord } from '../../ai-simulation/matches/match.ts'
import { readRun, recordedGames } from '../../ai-simulation/results/logs.ts'
import { policyActions } from '../policy/actions.ts'
import { policyScorer } from '../policy/strategy.ts'
import { ANALYZED, fixtures, loadSource, SUSPECTS, SCAN } from './source.ts'
import { entityInputs, entityOptions } from '../policy/entities.ts'
import { decisionKey } from './inputs.ts'
import { CATEGORY, signals, type Category, type Decision, type Signal } from './signals.ts'

export type Suspect = Signal & {
  matchId: number; step: number; seed: number; key: string; confidence: number; margin: number; disagrees: boolean
}
const CONFIDENT = 0.8
const TIE = 0.1
const [directory] = process.argv.slice(2)
if (!directory) throw new Error('Expected a collection directory')
const source = await loadSource(directory)
const run = readRun(directory)
const schedule = fixtures(source.config, run.decks.map(deck => deck.id), source.part, source.parts)
const scores = source.current.map(c => policyScorer(c.model))
const path = join(directory, SUSPECTS)
const seen = new Set<string>()
const counts = Object.fromEntries(Object.values(CATEGORY).map(k => [k, { signals: 0, duplicate: 0, kept: 0 }]))
let games = 0
let decisions = 0
let hidden = 0
let forced = 0
let selected = 0
writeFileSync(path, '')

function scan(turn: Decision[], match: MatchRecord, current: number, previous: number) {
  const candidates: Suspect[] = []
  for (const [index, item] of turn.entries()) {
    const { before, entry } = item
    if (entry.owner !== ANALYZED || before.pendingChoice || before.pendingSummon) continue
    decisions++
    if (before.players[1].board.some(u => u?.concealedCost !== undefined)) {
      hidden++
      continue
    }
    const issues = signals(turn, index, match)
    if (!issues.length) continue
    const { candidates: actions, selected: chosen } = policyActions(before, ANALYZED, entry.action)
    assert.ok(chosen >= 0)
    if (actions.length < 2) {
      forced++
      continue
    }
    const logits = scores[current](before, ANALYZED, actions).scores
    const probs = logits.map(z => Math.exp(z - logits[chosen]))
    const total = probs.reduce((a, b) => a + b)
    const confidence = 1 / total
    const margin = confidence - Math.max(...probs.filter((_, i) => i !== chosen)) / total
    const alt = source.prior[previous].policy(before, ANALYZED)
    const disagrees = alt !== undefined && policyActions(before, ANALYZED, alt).selected !== chosen
    const input = entityInputs(before, ANALYZED, actions, ...entityOptions(source.current[current].model.context?.entities))
    const key = decisionKey(input, chosen)
    for (const issue of issues) {
      counts[issue.category].signals++
      candidates.push({ ...issue, key, step: entry.step, seed: match.seed, matchId: match.matchId, confidence, margin, disagrees })
    }
  }

  return candidates
}

function priority(x: Suspect) {
  return Number(x.disagrees) + Number(x.confidence >= CONFIDENT || x.margin <= TIE)
}

for await (const { match, actions } of recordedGames(directory)) {
  const fixture = schedule[games++]
  assert.ok(fixture && match.stateHash && match.result && !match.error)
  assert.equal(match.seed, fixture.setup.seed)
  assert.equal(match.matchId, fixture.setup.matchId)
  assert.deepEqual(match.deckIds, fixture.setup.deckIds)
  assert.deepEqual(match.trial, fixture.setup.trial)
  assert.equal(match.startingPlayer, fixture.setup.startingPlayer)
  const [a, b] = match.deckIds.map(id => run.decks.find(d => d.id === id)!)
  const turns = new Map<number, Decision[]>()
  replayMatch([a, b], match, actions, false, (before, entry: ActionRecord, after) => {
    if (before.phase !== BATTLE_PHASE.PLAYING || before.active !== ANALYZED || entry.action.type === BATTLE_ACTION.SURRENDER) return
    if (!turns.has(entry.turn)) turns.set(entry.turn, [])
    turns.get(entry.turn)!.push({ before, entry, after })
  })
  const suspects = Array.from(turns.values()).flatMap(t => scan(t, match, fixture.current, fixture.previous))
  const kept = new Set<Category>()
  for (const row of suspects.sort((a, b) => priority(b) - priority(a) || b.severity - a.severity || b.step - a.step)) {
    const id = row.category + row.key
    if (kept.has(row.category) || seen.has(id)) {
      counts[row.category].duplicate++
      continue
    }
    seen.add(id)
    kept.add(row.category)
    appendFileSync(path, JSON.stringify(row) + '\n')
    counts[row.category].kept++
    selected++
  }
}
assert.equal(games, schedule.length)
const summary = { games, decisions, hidden, forced, selected, counts }
writeFileSync(join(directory, SCAN), JSON.stringify(summary, null, 2))
console.log(summary)
