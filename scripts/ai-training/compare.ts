import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isMainThread, Worker, workerData } from 'node:worker_threads'
import { decks } from '../../src/catalog/decks/index.ts'
import { FIRST, SIMULATION_SEED_STRIDE } from '../../src/constants/aiSimulation.ts'
import { DEFAULT_SEARCH_POLICY } from '../../src/constants/battle/ai.ts'
import { pairedGames } from '../ai-simulation/matches/fixtures.ts'
import { simulateMatch } from '../ai-simulation/matches/match.ts'
import { createRunDirectory, saveMatch, startLog } from '../ai-simulation/results/logs.ts'
import { evaluationPolicies, POINTS_PER_LOGIT, VARIANT } from './inference.ts'

const TARGETS = [
  'npc-b01ae556-8191-475c-a6f8-c77a3dd76af1', 'hellfire-joshua', 'npc-empire',
  'hellfire-hanna', 'npc-krapadila', 'npc-bloodline',
]
const OPPONENTS = [
  'hellfire-abraham', 'npc-hanna-exile', 'npc-principia-automata',
  'npc-85b75421-7536-4564-8832-d5e1293fc9fc', 'npc-empire-arsenal', 'hellfire-engineer-heart',
]
const HELD_OUT = ['npc-haran-duel', 'npc-principia-engineers']
const FIRST_SEED = 2940157019
const SEEDS_PER_PAIR = 3
const WORKERS = 2
const OUTPUT_ROOT = 'temp/ai-model-comparisons'
const PHASE = 'independent'
const VARIANTS = Object.values(VARIANT)
const modelPath = isMainThread ? process.argv[2] : workerData.modelPath
const model = readFileSync(modelPath, 'utf8')
const policies = evaluationPolicies(JSON.parse(model))

function findDeck(id: string) {
  const deck = decks.find(entry => entry.id === id)
  if (!deck) throw new Error('Unknown comparison deck: ' + id)

  return deck
}

const schedule = [...TARGETS, ...HELD_OUT].flatMap(id => {
  const opponents = HELD_OUT.includes(id) ? OPPONENTS : [...OPPONENTS, ...HELD_OUT]

  return opponents.map(opponent => ({ target: id, opponent }))
}).map((pair, index) => ({
  ...pair, seeds: Array.from({ length: SEEDS_PER_PAIR }, (_, i) => FIRST_SEED + (index * SEEDS_PER_PAIR + i) * SIMULATION_SEED_STRIDE),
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
      for (let i = 0; i < VARIANTS.length; i++) {
        const variant = VARIANTS[(i + fixture) % VARIANTS.length]
        const trial = { owner, phase: PHASE, variant, weights: {}, search: DEFAULT_SEARCH_POLICY }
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
  const metadata = {
    modelPath, hash: createHash('sha256').update(model).digest('hex'), heldOut: HELD_OUT, schedule,
    variants: VARIANTS, pointsPerLogit: POINTS_PER_LOGIT, workers: WORKERS,
  }
  writeFileSync(join(root, 'comparison.json'), JSON.stringify(metadata, null, 2))
  console.log(root)

  const workers = Array.from({ length: WORKERS }, (_, worker) =>
    new Worker(new URL(import.meta.url), { workerData: { worker, modelPath, root } }))
  try {
    await Promise.all(workers.map(async worker => {
      const [code] = await once(worker, 'exit')
      if (code !== 0) throw new Error('Comparison worker exited with code ' + code)
    }))
  } finally {
    await Promise.all(workers.map(worker => worker.terminate()))
  }
} else {
  compare(workerData.root, workerData.worker)
}
