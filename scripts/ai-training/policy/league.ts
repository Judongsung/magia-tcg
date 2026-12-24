import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { MAX_SIMULATION_SEEDS, SIMULATION_SEED_STRIDE } from '../../../src/constants/aiSimulation.ts'
import { chooseDefaultAction } from '../../../src/game/ai/gameplay.ts'
import { isValidSeed } from '../../../src/game/battle/random.ts'
import { VARIANT, STUDY_VARIANT, type Policies } from '../inference.ts'
import { policyStrategy } from './strategy.ts'

export const LEAGUE = { FLAG: '--policies', FIRST_SEED: 383195027, SEEDS_PER_PAIR: 1 } as const
export interface Checkpoint {
  name: string
  path: string
  hash: string
}

export function leagueOptions(args: string[]) {
  const { values, positionals } = parseArgs({
    args, allowPositionals: true,
    options: {
      'first-seed': { type: 'string' }, 'seeds-per-pair': { type: 'string' },
      pilot: { type: 'boolean', default: false }, hellfire: { type: 'boolean', default: false },
      analyze: { type: 'string' },
    },
  })
  const firstSeed = Number(values['first-seed'] ?? LEAGUE.FIRST_SEED)
  const seedsPerPair = Number(values['seeds-per-pair'] ?? LEAGUE.SEEDS_PER_PAIR)
  if (!isValidSeed(firstSeed) || firstSeed === 0) throw new Error('Invalid first seed')
  if (!Number.isInteger(seedsPerPair) || seedsPerPair < 1 || seedsPerPair > MAX_SIMULATION_SEEDS) {
    throw new Error('Invalid seeds per pair')
  }
  if (!positionals.length) throw new Error('Expected one or more name=checkpoint pairs')

  const models = positionals.map(arg => {
    const index = arg.indexOf('=')
    if (index <= 0) throw new Error('Expected name=checkpoint')
    const path = arg.slice(index + 1)

    return { name: arg.slice(0, index), path, hash: createHash('sha256').update(readFileSync(path)).digest('hex') }
  })

  const analyze = values.analyze?.split(',')
  const names = new Set([VARIANT.BASELINE, ...models.map(m => m.name)])
  if (analyze && (analyze.length !== 2 || analyze[0] === analyze[1] || !analyze.every(id => names.has(id)))) {
    throw new Error('Expected --analyze <before,after> with distinct league policies')
  }

  return { firstSeed, seedsPerPair, models, pilot: values.pilot, hellfire: values.hellfire, analyze }
}

export function pairingSeeds(firstSeed: number, count: number, index: number) {
  const seeds = Array.from({ length: count }, (_, i) => firstSeed + (index * count + i) * SIMULATION_SEED_STRIDE)
  if (!seeds.every(isValidSeed)) throw new Error('Comparison schedule exceeds the seed range')

  return seeds
}

export function leaguePolicies(models: Checkpoint[]) {
  const policies: Policies = { [VARIANT.BASELINE]: chooseDefaultAction }
  for (const { name, path, hash } of models) {
    if (name in policies || name === STUDY_VARIANT.GUIDED || !/^[a-z][a-z0-9-]*$/.test(name)) {
      throw new Error('Invalid or duplicate policy name ' + name)
    }
    const raw = readFileSync(path, 'utf8')
    assert.equal(createHash('sha256').update(raw).digest('hex'), hash, path)
    policies[name] = policyStrategy(JSON.parse(raw))
  }

  return policies
}
