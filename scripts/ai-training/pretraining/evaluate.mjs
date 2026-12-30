// Frozen paired evaluation for E36. Private source games are never training
// examples here. A separate seed partition is reserved before the first update.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { gzipSync, gunzipSync } from 'node:zlib'
import { DECK_DIFFICULTY } from '../../../src/constants/decks.ts'
import { chooseDefaultAction, decisionBudget } from '../../../src/game/ai/gameplay.ts'
import { replayMatch } from '../../ai-simulation/matches/match.ts'
import { policyStrategy } from '../policy/strategy.ts'
import { coveragePlan, COVERAGE_RANGES, COVERAGE_TIER } from '../diversity/coverage.ts'
import { auditPlans } from '../diversity/auditCoverage.ts'
import { composition } from '../diversity/pool.ts'
import { hash } from '../reinforcement/planGeneration.ts'
import { family } from '../reinforcement/league/schedule.ts'
import { play } from '../reinforcement/forecastPolicy/games.mjs'
import { frozen } from '../reinforcement/forecastPolicy/frozen.mjs'
import { FORECAST, load } from '../reinforcement/forecastPolicy/policy.mjs'
import { schema } from './encode.mjs'

const EVALUATION_SEED = 823601
const SEATS = [0, 1]
const FAMILIES = 16
const PER_SEAT = 3
const TIERS = Object.keys(COVERAGE_RANGES)
const PAIRS = TIERS.length * FAMILIES * PER_SEAT * SEATS.length
const PLAN = 'evaluation.json'
const VARIANTS = ['E12-C', 'E34', 'E36-A', 'E36-H']
const read = file => JSON.parse(readFileSync(file, 'utf8'))
const encoded = file => hash(readFileSync(file))
const empty = Object.fromEntries(Object.values(COVERAGE_TIER).map(k => [k, 0]))

// Populate exclusions from the same immutable input as the trainer. No
// human commands or outcomes enter the public match generator.
export function ledger(source, player, archives) {
  const manifest = read(join(source, 'manifest.json'))
  assert.equal(manifest.catalog, schema.catalog)
  const seeds = new Set(manifest.heldOutSeeds.map(x => hash(String(x))))
  const decks = new Set()
  const personal = JSON.parse(gunzipSync(readFileSync(player)))
  assert.equal(personal.catalog, schema.catalog)
  for (const seed of personal.reserved) seeds.add(seed)
  for (const input of archives) {
    const prior = read(input)
    for (const value of prior.seedHashes) seeds.add(value)
    for (const value of prior.compositionHashes) decks.add(value)
  }
  for (const spec of manifest.files) {
    const path = resolve(source, spec.path)
    assert.ok(path.startsWith(resolve(source) + sep))
    const data = readFileSync(path)
    assert.equal(hash(data), spec.sha256)
    let count = 0
    for (const line of gunzipSync(data).toString('utf8').split('\n')) {
      if (!line) continue
      const item = JSON.parse(line)
      seeds.add(hash(String((item.position ?? item.match).seed)))
      for (const deck of item.decks) decks.add(hash(composition(deck)))
      count++
    }
    assert.equal(count, spec.count)
  }
  return { seedHashes: [...seeds].sort(), compositionHashes: [...decks].sort() }
}

export function reserve(ledger) {
  const blocked = new Set(ledger.compositionHashes)
  const seeds = new Set(ledger.seedHashes)
  assert.ok(seeds.size && blocked.size)
  // Oversample only deck configurations. Never inspect model outcomes to pick pairs.
  const plans = coveragePlan([], empty, { validation: 0, test: PAIRS * 8 }, [], EVALUATION_SEED, {
    opponents: () => [], rejectSeed: s => seeds.has(hash(String(s))),
    rejectComposition: c => blocked.has(hash(c)),
  })
  auditPlans(plans, { seeds: [], compositions: [] })
  const decks = new Map(plans.test.pool.map(m => [m.deck.id, m.deck]))
  const counts = new Map()
  const fixtures = []
  for (const item of plans.test.schedule) {
    const pair = item.deckIds.map(id => decks.get(id))
    if (seeds.has(hash(String(item.seed))) || pair.some(d => blocked.has(hash(composition(d))))) continue
    const seat = SEATS.map(i => {
      const name = family(pair[i])
      const key = [name, item.tier, i].join('/')
      return { i, name, key, n: counts.get(key) ?? 0 }
    }).sort((a, b) => a.n-b.n)[0]
    if (seat.n >= PER_SEAT) continue
    counts.set(seat.key, seat.n + 1)
    fixtures.push({ seed: item.seed, tier: item.tier, seat: seat.i, family: seat.name, decks: pair })
    if (fixtures.length === PAIRS) break
  }
  assert.equal(fixtures.length, PAIRS)
  assert.equal(counts.size, PAIRS/PER_SEAT)
  assert.ok([...counts.values()].every(n => n === PER_SEAT))

  return { catalog: schema.catalog, ledger: hash(JSON.stringify(ledger)), fixtures }
}

async function compare(root, e12, e34, worker, workers) {
  const path = join(root, PLAN)
  const { fixtures, catalog } = read(path)
  assert.ok(catalog === schema.catalog && fixtures.length === PAIRS)
  const result = read(join(root, 'complete.json'))
  const prior = load(e34, await frozen(e34)).agent(FORECAST)
  const decisions = [policyStrategy(read(e12)), prior.choose]
  const models = [encoded(e12), prior.hash]
  for (const variant of VARIANTS.slice(2)) {
    const policy = join(root, variant, 'policy.json')
    assert.equal(encoded(policy), result.stages[variant].policy)
    decisions.push(policyStrategy(read(policy)))
    models.push(encoded(policy))
  }
  const stamp = hash(JSON.stringify([encoded(path), models, VARIANTS]))
  const folder = join(root, 'duels')
  mkdirSync(folder, { recursive: true })
  for (let i = worker; i < fixtures.length; i += workers) {
    const { seed, seat, decks, tier, family } = fixtures[i]
    const file = join(folder, i + '.json.gz')
    const fresh = !existsSync(file)
    const games = fresh ? [] : JSON.parse(gunzipSync(readFileSync(file)))
    for (const [policy, decide] of decisions.entries()) {
      for (const start of SEATS) {
        const startingPlayer = start ? 1-seat : seat
        const setup = { seed, matchId: 2*i+start+1, deckIds: decks.map(d => d.id), startingPlayer }
        if (fresh) {
          const { match, actions } = play(decks, setup, ({ state, owner }) => owner === seat
            ? decide(state, owner)
            : chooseDefaultAction(state, owner, undefined, decisionBudget(DECK_DIFFICULTY.HELLFIRE)))
          games.push({ stamp, variant: VARIANTS[policy], seat, family, tier, match, actions })
        } else {
          const prior = games[2*policy+start]
          assert.deepEqual([prior.stamp, prior.variant, prior.seat, prior.family, prior.tier],
            [stamp, VARIANTS[policy], seat, family, tier])
          for (const [k, v] of Object.entries(setup)) assert.deepEqual(prior.match[k], v)
          replayMatch(decks, prior.match, prior.actions)
        }
      }
    }
    assert.equal(games.length, VARIANTS.length * 2)
    if (fresh) {
      writeFileSync(file + '.part', gzipSync(JSON.stringify(games)))
      renameSync(file + '.part', file)
    }
    console.log('Verified pairs', i+1, '/', fixtures.length, 'worker', worker)
  }
}

if (import.meta.main) {
  const [mode, root, first, second, index = '0', count = '1'] = process.argv.slice(2)
  if (mode === 'ledger') {
    const data = ledger(first, second, process.argv.slice(6))
    if (existsSync(root)) assert.deepEqual(read(root), data)
    else {
      writeFileSync(root + '.part', JSON.stringify(data))
      renameSync(root + '.part', root)
    }
    console.log('Reserved', data.seedHashes.length, 'seeds,', data.compositionHashes.length, 'decks')
  } else if (mode === 'reserve') {
    const plan = reserve(read(first))
    mkdirSync(root, { recursive: true })
    const path = join(root, PLAN)
    if (existsSync(path)) assert.deepEqual(read(path), plan)
    else writeFileSync(path, JSON.stringify(plan), { flag: 'wx' })
    console.log(plan.fixtures.length, 'evaluation pairs', encoded(path))
  } else {
    assert.ok(mode === 'play' && second && Number.isInteger(+index) && Number.isInteger(+count)
      && +index >= 0 && +index < +count)
    await compare(root, first, second, +index, +count)
  }
}
