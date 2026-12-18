import assert from 'node:assert/strict'
import { appendFileSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { BATTLE_ACTION } from '../../../src/constants/battle/rules.ts'
import type { BattleAction, BattleState } from '../../../src/game/battle/types.ts'
import { replayMatch } from '../../ai-simulation/matches/match.ts'
import { readRun, recordedGames } from '../../ai-simulation/results/logs.ts'
import { policyActions } from '../policy/actions.ts'
import { policyScorer } from '../policy/strategy.ts'
import { ANALYZED, fixtures, loadSource, SCAN, SUSPECTS } from './source.ts'
import { CATEGORY } from './signals.ts'
import type { Suspect } from './scan.ts'
import { PROPOSALS, type Proposal } from './proposals.ts'

export const PROPOSED = 'proposals.jsonl'
const PROGRESS = 50

export interface Comparison extends Suspect, Proposal {
  chosen: BattleAction
  original?: BattleAction[]
  current: number
  previous: number
}

export async function screen(directory: string) {
  const source = await loadSource(directory)
  const run = readRun(directory)
  const schedule = fixtures(source.config, run.decks.map(d => d.id))
  const scorers = source.current.map(c => policyScorer(c.model))
  const suspects: Suspect[] = readFileSync(join(directory, SUSPECTS), 'utf8').split('\n').filter(Boolean).map(x => JSON.parse(x))
  const pending = new Map<number, Suspect[]>()
  for (const row of suspects) {
    if (!pending.has(row.matchId)) pending.set(row.matchId, [])
    pending.get(row.matchId)!.push(row)
  }
  const output = join(directory, PROPOSED + '.partial')
  const scan = JSON.parse(readFileSync(join(directory, SCAN), 'utf8'))
  assert.equal(scan.selected, suspects.length)
  const counts = Object.fromEntries(Object.values(CATEGORY).map(k => [k, 0]))
  writeFileSync(output, '')
  let games = 0
  for await (const { match, actions } of recordedGames(directory)) {
    const rows = pending.get(match.matchId) ?? []
    const { current, previous } = schedule[match.matchId - 1]
    const [left, right] = match.deckIds.map(id => run.decks.find(d => d.id === id)!)
    const decisions = new Map<number, BattleState>()
    replayMatch([left, right], match, actions, false, (state, entry) => {
      if (rows.some(row => row.step === entry.step)) decisions.set(entry.step, { ...state, history: [] })
    })
    for (const row of rows) {
      const state = decisions.get(row.step)!
      const chosen = actions[row.step - 1].action
      assert.equal(state.seed, row.seed)
      const { candidates, selected } = policyActions(state, ANALYZED, chosen)
      const { scores } = scorers[current](state, ANALYZED, candidates)
      assert.equal(selected, scores.indexOf(Math.max(...scores)))
      const second = source.prior[previous].policy(state, ANALYZED)
      const ranked = candidates.map(({ action }, i) => ({ action, score: scores[i], prior: isDeepStrictEqual(action, second) }))
        .filter((_, i) => i !== selected)
        .sort((a, b) => Number(b.prior) - Number(a.prior) || b.score - a.score)
      const sequence: BattleAction[] = []
      for (const item of actions.slice(row.step - 1)) {
        if (item.turn !== state.turn || item.owner !== ANALYZED) break
        sequence.push(item.action)
        if (row.later === item.step || item.action.type === BATTLE_ACTION.END_TURN) break
      }
      const suggestion = PROPOSALS[row.category]({
        state, chosen, alternatives: ranked.map(x => x.action), sequence, policy: source.current[current].policy,
      })
      if (!suggestion) continue
      const comparison: Comparison = { ...row, ...suggestion, current, previous, chosen, original: suggestion.line ? sequence : undefined }
      appendFileSync(output, JSON.stringify(comparison) + '\n')
      counts[row.category]++
    }
    pending.delete(match.matchId)
    if (++games % PROGRESS === 0) console.log(games, JSON.stringify(counts))
  }
  assert.equal(pending.size, 0)
  assert.equal(games, scan.games)
  renameSync(output, join(directory, PROPOSED))
  console.log(counts)
}
