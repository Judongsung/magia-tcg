import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { coveragePlan, COVERAGE_TIER as T } from '../../diversity/coverage.ts'
import { auditPlans } from '../../diversity/auditCoverage.ts'
import { balancedOpponents, family, reservations } from '../league/schedule.ts'
import { hash } from '../planGeneration.ts'

const BASE = '552b816d9256fe7cf43a3ca19eae73480901bfca'
const TRAIN = { seed: 823401, games: 3072, test: 1152 }
const SMOKE = { seed: 823402, games: 24, test: 12 }
const TEMPERATURE = 0.5
const GAMES_PER_SHARD = 16
const [root, mode] = process.argv.slice(2)
assert.ok(root && [undefined, '--smoke'].includes(mode))
const { seed, games, test } = mode ? SMOKE : TRAIN
// The supervised dataset writer is not part of the policy or the match engine.
execFileSync('git', ['diff', '--quiet', BASE, '--', 'src', 'scripts/ai-training/policy',
  ':(exclude)scripts/ai-training/policy/decisions.ts', 'scripts/ai-simulation/matches'])
const inputs = readFileSync(join(root, 'inputs.json'))
for (const [file, sha] of Object.entries(JSON.parse(inputs))) assert.equal(hash(readFileSync(join(root, file))), sha)
const excluded = reservations(join(root, 'reserved.json'))
const perTier = games / 3
const plans = coveragePlan([], {
  [T.ORIGINAL]: 0, [T.HERO]: 0, [T.SMALL]: perTier, [T.MEDIUM]: perTier, [T.LARGE]: perTier,
}, { validation: 0, test }, [], seed, {
  opponents: balancedOpponents(),
  rejectSeed: s => excluded.seeds.has(hash(String(s))),
  rejectComposition: c => excluded.decks.has(hash(c)),
})
auditPlans(plans, { seeds: [], compositions: [] })
const options = { base: BASE, inputs: hash(inputs), seed, temperature: TEMPERATURE, shard: GAMES_PER_SHARD, smoke: !!mode }
for (const [split, plan] of Object.entries({ train: plans.train, test: plans.test })) {
  const counts = {}
  for (const { deck } of plan.pool) {
    const id = family(deck)
    counts[id] = (counts[id] ?? 0) + 1
  }
  assert.equal(plan.schedule.length * 2, split === 'train' ? games : test)
  assert.equal(plan.pool.length, plan.schedule.length * 2)
  if (!mode && split === 'train') assert.deepEqual([...new Set(Object.values(counts))], [games / 16])
  const json = JSON.stringify({ ...options, split, ...plan })
  writeFileSync(join(root, split + '.json'), json, { flag: 'wx' })
  console.log(split, 'games', plan.schedule.length * 2, 'families', Object.keys(counts).length, 'sha256', hash(json))
}
