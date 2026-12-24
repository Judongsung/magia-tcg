import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isMainThread, Worker, workerData } from 'node:worker_threads'
import { decks } from '../../src/catalog/decks/index.ts'
import { catalogHash } from '../../src/storage/battle/human.ts'
import { TURN_FEATURE_VERSION } from '../../src/constants/ai/learning.ts'
import { FIRST } from '../../src/constants/aiSimulation.ts'
import { DEFAULT_SEARCH_POLICY } from '../../src/constants/battle/ai.ts'
import { pairedGames } from '../ai-simulation/matches/fixtures.ts'
import { simulateMatch } from '../ai-simulation/matches/match.ts'
import { createRunDirectory, saveMatch, startLog } from '../ai-simulation/results/logs.ts'
import { comparisonPolicies, CONSERVATIVE, MAX_CORRECTION, POINTS_PER_LOGIT, studyPolicies, STUDY_VARIANT, VARIANT } from './inference.ts'
import { LEAGUE, leagueOptions, leaguePolicies, pairingSeeds } from './policy/league.ts'
import { isPolicy } from './policy/strategy.ts'
import { BENCHMARK as HELD_OUT } from './diversity/pool.ts'
import { teacherDeck } from './teacher.ts'

const TARGETS = [
  'npc-b01ae556-8191-475c-a6f8-c77a3dd76af1', 'hellfire-joshua', 'npc-empire',
  'hellfire-hanna', 'npc-krapadila', 'npc-bloodline',
]
const OPPONENTS = [
  'hellfire-abraham', 'npc-hanna-exile', 'npc-principia-automata',
  'npc-85b75421-7536-4564-8832-d5e1293fc9fc', 'npc-empire-arsenal', 'hellfire-engineer-heart',
]
const FIRST_SEED = 2940157019
const TURN_FIRST_SEED = 3781062451
const CAPACITY_FIRST_SEED = 1397130921
const POLICY_FIRST_SEED = 2419681739
const STUDY_FIRST_SEED = 3291102431
const MIXED_FIRST_SEED = 1706091137
const MIXED_FLAG = '--mixed'
const STUDY_SEEDS_PER_PAIR = 1
const SEEDS_PER_PAIR = 3
const WORKERS = 2
const OUTPUT_ROOT = 'temp/ai-model-comparisons'
const PHASE = 'independent'
const args: string[] = isMainThread ? process.argv.slice(2) : workerData.args
const league: ReturnType<typeof leagueOptions> | undefined = isMainThread
  ? args[0] === LEAGUE.FLAG ? leagueOptions(args.slice(1)) : undefined
  : workerData.league

function experiment() {
  if (league) {
    const { models, firstSeed, seedsPerPair, pilot, hellfire } = league

    return { policies: leaguePolicies(models), policy: true, metadata: { league: models, firstSeed, seedsPerPair, pilot, hellfire },
      firstSeed, seedsPerPair }
  }

  const [modelPath, residualPath, refinedPath, flag] = args
  const mixedStudy = flag === MIXED_FLAG
  if (!modelPath || (flag && !mixedStudy)) {
    throw new Error('Usage: npm run ai:compare -- <model> [second checkpoint] [third checkpoint] [--mixed]')
  }
  const model = readFileSync(modelPath, 'utf8')
  const residual = residualPath ? readFileSync(residualPath, 'utf8') : undefined
  const refined = refinedPath ? readFileSync(refinedPath, 'utf8') : undefined
  const primary = JSON.parse(model)
  const capacity = primary.featureVersion === TURN_FEATURE_VERSION
  const policy = isPolicy(primary)
  const policySeed = mixedStudy ? MIXED_FIRST_SEED : refined ? STUDY_FIRST_SEED : POLICY_FIRST_SEED
  const firstSeed = policy ? policySeed : capacity ? CAPACITY_FIRST_SEED : residual ? TURN_FIRST_SEED : FIRST_SEED
  const seedsPerPair = refined ? STUDY_SEEDS_PER_PAIR : SEEDS_PER_PAIR
  const policies = refined && residual
    ? studyPolicies(primary, JSON.parse(residual), JSON.parse(refined), mixedStudy)
    : comparisonPolicies(primary, residual === undefined ? undefined : JSON.parse(residual), MAX_CORRECTION, CONSERVATIVE)

  const metadata = {
    modelPath, hash: createHash('sha256').update(model).digest('hex'),
    mixedStudy,
    ...(refined && { refinedPath, refinedHash: createHash('sha256').update(refined).digest('hex') }),
    ...(residual === undefined ? { pointsPerLogit: POINTS_PER_LOGIT } : {
      residualPath, residualHash: createHash('sha256').update(residual).digest('hex'),
      ...(policy ? { policy: true } : { limit: MAX_CORRECTION, conservative: capacity ? undefined : CONSERVATIVE }),
    }),
  }

  return { firstSeed, seedsPerPair, policies, policy, metadata }
}

const { firstSeed, seedsPerPair, policy, policies, metadata } = experiment()
const variants = Object.keys(policies)

function findDeck(id: string) {
  const deck = decks.find(entry => entry.id === id)
  if (!deck) throw new Error('Unknown comparison deck: ' + id)

  return league?.hellfire ? teacherDeck(deck) : deck
}

const schedule = [...TARGETS, ...HELD_OUT].flatMap((id, index) => {
  const opponents = HELD_OUT.includes(id) ? OPPONENTS
    : league?.pilot ? [OPPONENTS[index % OPPONENTS.length], HELD_OUT[index % HELD_OUT.length]]
      : [...OPPONENTS, ...HELD_OUT]

  return opponents.map(opponent => ({ target: id, opponent }))
}).map((pair, index) => ({
  ...pair, seeds: pairingSeeds(firstSeed, seedsPerPair, index),
}))

function compare(root: string, worker: number) {
  for (const [index, entry] of schedule.entries()) {
    if (index % WORKERS !== worker) continue
    const target = findDeck(entry.target)
    const opponent = findDeck(entry.opponent)
    const directory = startLog([target, opponent], { target: target.id, opponents: [opponent.id], seeds: entry.seeds, first: FIRST.BOTH }, root)
    let matchId = 0
    let fixture = 0

    for (const { pair, owner, seed, startingPlayer } of pairedGames(target, [opponent], entry.seeds)) {
      // Rotate the timing order while keeping seat, opening player and seed identical.
      for (let i = 0; i < variants.length; i++) {
        const variant = variants[(i + fixture) % variants.length]
        const direct = policy && variant !== VARIANT.BASELINE && variant !== STUDY_VARIANT.GUIDED
        const trial = { owner, phase: PHASE, variant, weights: {},
          ...(direct ? { directPolicy: true } : { search: DEFAULT_SEARCH_POLICY }) }
        const samples: number[][] = []
        const { match, actions } = simulateMatch(pair, {
          matchId: ++matchId, deckIds: [pair[0].id, pair[1].id], trial, seed, startingPlayer,
        }, undefined, (ms, previews) => samples.push([ms, previews]), undefined, policies[variant])

        saveMatch(directory, match, actions)
        if (match.error || !match.result) throw new Error(directory + ' match ' + matchId + ': ' + match.error)
        appendFileSync(join(directory, 'timings.jsonl'), JSON.stringify({ matchId, samples }) + '\n')
      }
      fixture++
    }
    console.log('Completed pair', index + 1, target.id, opponent.id)
  }
}

if (isMainThread) {
  const root = createRunDirectory(OUTPUT_ROOT)
  const catalog = await catalogHash()
  writeFileSync(join(root, 'comparison.json'), JSON.stringify({ ...metadata, catalog, heldOut: HELD_OUT, schedule, variants, workers: WORKERS }, null, 2))
  console.log(root)

  const workers = Array.from({ length: WORKERS }, (_, worker) =>
    new Worker(new URL(import.meta.url), { workerData: { worker, args, league, root } }))
  try {
    await Promise.all(workers.map(async worker => {
      const [code] = await once(worker, 'exit')
      if (code !== 0) throw new Error('Comparison worker exited with code ' + code)
    }))
  } finally {
    await Promise.all(workers.map(worker => worker.terminate()))
  }
  if (league?.analyze) {
    const [before, after] = league.analyze
    const args = [join(import.meta.dirname, '../ai-analysis/index.ts'), before, after, '--league', root]
    const inputs = [['--before-model', before], ['--after-model', after]]
    for (const [option, id] of inputs) {
      const model = league.models.find(m => m.name === id)
      if (model) args.push(option, model.path)
    }
    execFileSync(process.execPath, args, { stdio: 'inherit', windowsHide: true })
  }
} else {
  compare(workerData.root, workerData.worker)
}
