import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createReadStream, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { DEFAULT_SEARCH_POLICY } from '../../../src/constants/battle/ai.ts'
import type { DeckDefinition } from '../../../src/game/decks/definition.ts'
import { catalogHash } from '../../../src/storage/battle/human.ts'
import { replayMatch, type ActionRecord, type MatchRecord } from '../../ai-simulation/matches/match.ts'
import { checkpoint } from '../selfplay/game.ts'
import { decisionRandom } from '../selfplay/turn.ts'
import { episodeSampler, type Trajectory, VARIANT } from './trajectory.ts'
import { compactRecord, COMPACT_FILE, TRAJECTORY_FILE } from './replay.ts'
import { pairedTraining, VALUE_PHASE, valueSchedule } from './valueSchedule.ts'
import { OPPONENT, policySchedule, PPO_PHASE } from './policySchedule.ts'
import { assertSchedule, gamePosition, sampleSeed, STARTS, type Settings } from './strategies/schedule.ts'

interface Game extends Trajectory { match: MatchRecord; actions: ActionRecord[] }
const [directory] = process.argv.slice(2)
if (!directory) throw new Error('Expected a completed rollout directory')
const read = (name: string) => JSON.parse(readFileSync(join(directory, name), 'utf8'))
const plan = read('schedule.json') as Partial<Settings> & {
  phase: string; temperature: number; policy: string; catalog: string; roster: DeckDefinition[]; search: string
  generation?: number; reference?: string; prior?: string; rotate?: boolean; directmlBatch?: number; compact?: boolean
  excluded: number[]; fixtures: { a: number; b: number; seed: number; opponent?: string; owner?: number }[]; trainingRepeat?: number; paired?: boolean; holdout?: boolean
}
const complete = read('complete.json')
const value = plan.phase === VALUE_PHASE
const groupSize = plan.groupSize ?? 1
const actorGames = plan.strategy ? plan.fixtures : plan.phase === PPO_PHASE
  ? policySchedule(plan.roster.length, plan.excluded, plan.generation, plan.rotate) : undefined
if (plan.strategy) {
  assert.equal(plan.phase, PPO_PHASE)
  assertSchedule(plan as typeof plan & Settings & { generation: number })
} else if (actorGames) {
  assert.deepEqual(plan.fixtures, actorGames)
} else if (plan.paired) {
  assert.ok(value && plan.trainingRepeat)
  const paired = pairedTraining(plan.excluded, plan.trainingRepeat)
  assert.deepEqual(plan.roster, JSON.parse(JSON.stringify(paired.roster)))
  assert.deepEqual(plan.fixtures, paired.fixtures)
} else if (value) {
  assert.deepEqual(plan.fixtures, valueSchedule(plan.roster.length, plan.excluded, plan.trainingRepeat, plan.holdout))
}
const model = checkpoint(join(directory, 'policy.json'))
const frozen = plan.reference ? checkpoint(join(directory, 'reference.json')) : model
const prior = plan.prior ? checkpoint(join(directory, 'prior.json')) : undefined
assert.equal(frozen.hash, plan.reference ?? plan.policy)
assert.equal(prior?.hash, plan.prior)
assert.equal(model.hash, plan.policy)
assert.equal(await catalogHash(), plan.catalog)
assert.equal(plan.search, DEFAULT_SEARCH_POLICY)
const start = episodeSampler(model.model, plan.temperature)
const seeds = new Set(plan.excluded)
for (const { seed } of plan.fixtures) {
  assert.ok(!seeds.has(seed))
  seeds.add(seed)
}

const runs = new Map<string, MatchRecord>()
const unknown = new Set<string>()
const stats = { count: 0, forced: 0, outOfTurn: 0, sampled: 0, changed: 0, sourceChanged: 0,
  multiSourceTop: 0, entropy: 0, topProbability: 0, sourceMass: 0 }
const digest = createHash('sha256')
const file = createReadStream(join(directory, plan.compact ? COMPACT_FILE : TRAJECTORY_FILE))
file.on('data', chunk => digest.update(chunk))
for await (const line of createInterface({ input: file, crlfDelay: Infinity })) {
  const { match, actions, ...record } = JSON.parse(line) as Game
  const { matchId, trial, startingPlayer, seed, result } = match
  assert.ok(trial && result && !match.error && trial.directPolicy)
  assert.equal(trial.phase, plan.phase)
  const position = gamePosition(matchId - 1, groupSize)
  const opponent = actorGames?.[position.fixture].opponent
  assert.equal(Boolean(trial.directOpponent), value || (!!opponent && opponent !== OPPONENT.BEAM))
  assert.ok(trial.variant === VARIANT.SAMPLE || (!value && !actorGames && trial.variant === VARIANT.CONTROL))
  const { a, b, seed: expected } = plan.fixtures[position.fixture]
  assert.equal(seed, expected)
  assert.equal(startingPlayer, position.startingPlayer)
  assert.equal(trial.owner, actorGames?.[position.fixture].owner ?? 0)
  const decks = [plan.roster[a], plan.roster[b]] as const
  assert.deepEqual(match.deckIds, decks.map(d => d.id))
  const key = trial.variant + matchId
  assert.ok(!runs.has(key))
  runs.set(key, match)

  const rng = decisionRandom(sampleSeed(seed, position.replica), startingPlayer)
  const episode = start(rng, plan.directmlBatch ? record.decisions.map(r => r.scores) : undefined)
  replayMatch([decks[0], decks[1]], match, actions, false, (state, entry) => {
    if (trial.variant !== VARIANT.SAMPLE) return
    if (!value && opponent !== OPPONENT.SELF && entry.owner !== trial.owner) {
      if (opponent === OPPONENT.FROZEN) assert.deepEqual(frozen.policy(state, entry.owner), entry.action)
      if (opponent === OPPONENT.PRIOR) assert.deepEqual(prior?.policy(state, entry.owner), entry.action)
      return
    }
    const choice = episode.choose(state, entry.owner, entry.step)
    assert.deepEqual(choice, entry.action)
  })
  const reproduced = episode.finish(result.winner)
  assert.deepEqual(record, plan.compact ? compactRecord(reproduced) : reproduced)
  stats.forced += record.forced
  record.unknown.forEach(name => unknown.add(name))
  for (const row of record.decisions) {
    const { selected, greedy, groups } = row
    stats.count++
    stats.sampled += Number(row.sampled)
    stats.outOfTurn += Number(row.outOfTurn)
    stats.changed += Number(selected !== greedy)
    stats.sourceChanged += Number(groups[selected] !== groups[greedy])
    stats.multiSourceTop += Number(groups.filter(k => k === groups[greedy]).length > 1)
    stats.entropy += row.entropy
    stats.topProbability += row.topProbability
    stats.sourceMass += row.sourceMass
  }
}
const sha256 = digest.digest('hex')
assert.equal(sha256, complete.sha256)
assert.equal(runs.size, complete.matches)
assert.equal(runs.size, plan.fixtures.length * STARTS.length * (value || actorGames ? groupSize : 2))

function comparison() {
  const results = Array.from({ length: plan.fixtures.length * 2 }, (_, i) => {
    const control = runs.get(VARIANT.CONTROL + (i + 1))!
    const sample = runs.get(VARIANT.SAMPLE + (i + 1))!
    const score = (m: MatchRecord) => m.result!.winner === null ? 0 : m.result!.winner === m.trial!.owner ? 1 : -1

    return { decks: control.deckIds, seed: control.seed, startingPlayer: control.startingPlayer,
      control: score(control), sample: score(sample) }
  })

  return { results, counts: {
    controlWins: results.filter(r => r.control > 0).length, sampleWins: results.filter(r => r.sample > 0).length,
    controlDraws: results.filter(r => !r.control).length, sampleDraws: results.filter(r => !r.sample).length,
    gains: results.filter(r => r.sample > r.control).length, losses: results.filter(r => r.sample < r.control).length,
  } }
}

const comparisonData = value || actorGames ? undefined : comparison()
const summary = {
  games: plan.fixtures.length * STARTS.length * groupSize, ...comparisonData?.counts,
  ...stats, entropy: stats.entropy / stats.count, topProbability: stats.topProbability / stats.count,
  sourceMass: stats.sourceMass / stats.count, unknown: unknown.size,
}
console.log(summary)
const auditFile = plan.directmlBatch || plan.generation ? 'replay-audit.json' : 'audit.json'
writeFileSync(join(directory, auditFile), JSON.stringify({
  sha256, schedule: createHash('sha256').update(readFileSync(join(directory, 'schedule.json'))).digest('hex'),
  summary, results: comparisonData?.results, unknown: [...unknown],
}, null, 2))
