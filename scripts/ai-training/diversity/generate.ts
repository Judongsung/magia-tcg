import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PLAYER_INDICES } from '../../../src/constants/battle/rules.ts'
import { TRAINING_SPLIT } from '../../../src/constants/ai/learning.ts'
import { simulateMatch } from '../../ai-simulation/matches/match.ts'
import { saveMatch } from '../../ai-simulation/results/logs.ts'
import { MAX_PER_SOURCE } from '../policy/actions.ts'
import { MANIFEST, decisionStats, recordDecisions } from '../policy/decisions.ts'
import { POLICY_COLUMNS, POLICY_VERSION } from '../policy/features.ts'
import { ARM, trainingPool } from './pool.ts'
import { BUDGET, SCHEDULE_FILE, trainingSchedule } from './schedule.ts'

const PROGRESS_INTERVAL = 20
const [root, choice, size] = process.argv.slice(2)
const arm = Object.values(ARM).find(value => value === choice)
const games = BUDGET[size as keyof typeof BUDGET]

if (!root || !arm || !games) throw new Error('Usage: generate.ts <new experiment root> <A|B|C|D> <PILOT|FULL>')

const pool = trainingPool(arm)
const schedule = trainingSchedule(arm, pool, trainingPool(ARM.BASE), games)
const directory = join(root, arm)
const decks = new Map(pool.map(({ deck }) => [deck.id, deck]))
const splits = Object.fromEntries(Object.values(TRAINING_SPLIT).map(split => [split, decisionStats()]))
const seen = new Set<string>()
const start = performance.now()

mkdirSync(root, { recursive: true })
mkdirSync(directory)
writeFileSync(join(directory, SCHEDULE_FILE), JSON.stringify({ arm, games, pool, schedule }, null, 2))
for (const { deckIds, seed, split } of schedule) {
  const [left, right] = deckIds.map(id => decks.get(id))
  assert.ok(left && right)

  for (const startingPlayer of PLAYER_INDICES) {
    const { match, actions } = simulateMatch([left, right], { matchId: seen.size + 1, deckIds, seed, startingPlayer })
    saveMatch(directory, match, actions)
    if (match.error || !match.result || !match.stateHash) throw new Error(arm + ' ' + match.matchId + ': ' + match.error)
    assert.ok(!seen.has(match.stateHash))
    seen.add(match.stateHash)
    recordDecisions(directory, splits[split], [left, right], match, actions)
  }
  if (seen.size % PROGRESS_INTERVAL === 0) console.log(arm, seen.size, '/', schedule.length * 2, Math.round(performance.now() - start), 'ms')
}
assert.equal(splits[TRAINING_SPLIT.TRAIN].games, games)
writeFileSync(join(directory, MANIFEST), JSON.stringify({
  arm, version: POLICY_VERSION, columns: POLICY_COLUMNS, limit: MAX_PER_SOURCE, splits,
}, null, 2))
console.table(splits)
