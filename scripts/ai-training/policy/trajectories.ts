import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TRAINING_SPLIT } from '../../../src/constants/ai/learning.ts'
import { FIRST } from '../../../src/constants/aiSimulation.ts'
import { pairedGames } from '../../ai-simulation/matches/fixtures.ts'
import { simulateMatch } from '../../ai-simulation/matches/match.ts'
import { createRunDirectory, readRun, saveMatch, startLog } from '../../ai-simulation/results/logs.ts'
import { splitForSeed } from '../extract.ts'
import { teacherDeck } from '../teacher.ts'
import { MAX_PER_SOURCE } from './actions.ts'
import { decisionStats, MANIFEST, POLICY_ROOT, recordDecisions } from './decisions.ts'
import { CONTEXT_VERSIONS, policyColumns } from './features.ts'
import { policyStrategy } from './strategy.ts'
import { trajectorySchedule } from './trajectorySchedule.ts'

const PHASE = 'dagger'
const STUDENT = 'student'
const PROGRESS_INTERVAL = 120
const [source, checkpoint, seedArg, ...excluded] = process.argv.slice(2)
const firstSeed = Number(seedArg)
if (!source || !checkpoint || !Number.isSafeInteger(firstSeed) || firstSeed <= 0) {
  throw new Error('Usage: npm run ai:policy:collect -- <policy dataset> <student checkpoint> <first seed> [comparison.json ...]')
}

const base = JSON.parse(readFileSync(join(source, MANIFEST), 'utf8'))
const raw = readFileSync(checkpoint)
const model = JSON.parse(raw.toString())
const columns = policyColumns(base.version)
for (const item of [base, model]) assert.deepEqual(item.columns, columns)
assert.ok(CONTEXT_VERSIONS.includes(base.version))
assert.equal(model.featureVersion, base.version)
assert.equal(base.limit, MAX_PER_SOURCE)
const policy = policyStrategy(model)
const sha256 = createHash('sha256').update(raw).digest('hex')
const parent = JSON.parse(readFileSync(join(base.source, MANIFEST), 'utf8'))
const runs = (parent.sources as { directory: string }[]).map(s => readRun(s.directory))
const decks = [...new Map(runs.flatMap(run => run.decks).map(deck => [deck.id, deck])).values()].map(teacherDeck)
assert.ok(decks.length >= 2 && runs.every(run => !run.catalog))
const { seen, seeds } = trajectorySchedule(source, excluded, firstSeed, decks.length)
const { TRAIN, VALIDATION } = TRAINING_SPLIT
const splits = { [TRAIN]: decisionStats(), [VALIDATION]: decisionStats() }
let pairing = 0

const output = createRunDirectory(POLICY_ROOT)
console.log(output)
for (const [index, target] of decks.entries()) {
  for (const opponent of decks.slice(index + 1)) {
    const schedule = { target: target.id, opponents: [opponent.id], seeds: seeds[pairing++], first: FIRST.BOTH }
    const log = startLog([target, opponent], schedule, output)
    let matchId = 0

    for (const { pair, owner, seed, startingPlayer } of pairedGames(target, [opponent], schedule.seeds)) {
      const split = splitForSeed(seed)
      assert.ok(split !== TRAINING_SPLIT.TEST)
      const trial = { owner, phase: PHASE, variant: STUDENT, directPolicy: true, weights: {} }
      const { match, actions } = simulateMatch(pair, {
        matchId: ++matchId, deckIds: [pair[0].id, pair[1].id], seed, startingPlayer, trial,
      }, undefined, undefined, undefined, policy)
      saveMatch(log, match, actions)
      if (!match.stateHash || match.error || !match.result) throw new Error(match.error ?? 'Incomplete game in ' + log)
      assert.ok(!seen.has(match.stateHash), 'Duplicate game ' + match.stateHash)
      recordDecisions(output, splits[split], pair, match, actions, owner, base.version)
      seen.add(match.stateHash)
      const completed = splits[TRAIN].games + splits[VALIDATION].games
      if (completed % PROGRESS_INTERVAL === 0) console.log(completed)
    }
  }
}
writeFileSync(join(output, MANIFEST), JSON.stringify({
  source, checkpoint, sha256, firstSeed, excluded, version: base.version, columns,
  limit: MAX_PER_SOURCE, deckIds: decks.map(deck => deck.id), splits,
}, null, 2))
console.table(splits)
