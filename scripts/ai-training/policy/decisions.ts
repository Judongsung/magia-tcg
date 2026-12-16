import assert from 'node:assert/strict'
import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { BATTLE_PHASE } from '../../../src/constants/battle/rules.ts'
import { chooseDefaultAction, decisionBudget } from '../../../src/game/ai/gameplay.ts'
import type { BattleState, PlayerIndex } from '../../../src/game/battle/types.ts'
import type { BattleDecks } from '../../../src/game/decks/definition.ts'
import { replayMatch, type ActionRecord, type MatchRecord } from '../../ai-simulation/matches/match.ts'
import { splitForSeed } from '../extract.ts'
import { groupIndices, policyActions } from './actions.ts'
import { encodeCandidates, POLICY_VERSION } from './features.ts'

export const POLICY_ROOT = 'temp/ai-policy'
export const MANIFEST = 'manifest.json'

export function decisionStats() {
  return { games: 0, decisions: 0, forced: 0, sampled: 0, missing: 0, restored: 0, candidates: 0, disagreed: 0 }
}

// In student games, the logged action advances the replay. Only the training
// label comes from asking the teacher what it would do in the same position.
export function recordDecisions(directory: string, stats: ReturnType<typeof decisionStats>, pair: BattleDecks,
  match: MatchRecord, actions: ActionRecord[], student?: PlayerIndex, version = POLICY_VERSION) {
  const batch = decisionBatch(stats, version)

  replayMatch(pair, match, actions, false, (state, entry) => {
    const { owner, action, step } = entry
    if (state.phase !== BATTLE_PHASE.PLAYING || (student !== undefined && owner !== student)) return
    const target = student === undefined ? action
      : chooseDefaultAction(state, owner, undefined, decisionBudget(pair[owner].difficulty))
    assert.ok(target, 'Missing teacher action at step ' + step)
    batch.add(state, entry, target)
  })

  assert.ok(batch.labels.length, 'No decisions in game ' + match.stateHash)
  batch.write(directory, match.seed, match.stateHash)
}

export function decisionBatch(stats: ReturnType<typeof decisionStats>, version = POLICY_VERSION, { retainRecorded = false } = {}) {
  const rows: Int8Array[] = []
  const labels: [number, number, number, number, number, number[]][] = []
  const restoredSteps: number[] = []

  function add(state: BattleState, entry: Omit<ActionRecord, 'matchId'>, target = entry.action) {
    const { owner, action, turn, step } = entry
    const { candidates, selected, sampled, restored } = policyActions(state, owner, target, retainRecorded, version)
    if (selected < 0) {
      if (!sampled) throw new Error('Unmatched legal action: ' + JSON.stringify({ entry, target }))
      stats.missing++
      return
    }
    if (candidates.length === 1) {
      stats.forced++
      return
    }
    rows.push(encodeCandidates(state, owner, candidates, version))
    labels.push([candidates.length, selected, turn, step, owner, groupIndices(candidates)])
    if (restored) restoredSteps.push(step)
    stats.restored += Number(restored)
    stats.sampled += Number(sampled)
    stats.candidates += candidates.length
    if (!isDeepStrictEqual(target, action)) stats.disagreed++

    return candidates
  }

  // Candidates are contiguous in the byte stream. Labels index into this decision only.
  function write(directory: string, seed: number, hash: string | null) {
    const split = splitForSeed(seed)
    appendFileSync(join(directory, split + '.bin'), Buffer.concat(rows.map(row => Buffer.from(row))))
    const record = { seed, hash, labels, ...(retainRecorded && { restoredSteps }) }
    appendFileSync(join(directory, split + '.jsonl'), JSON.stringify(record) + '\n')
    stats.games++
    stats.decisions += labels.length
  }

  return { add, labels, write }
}
