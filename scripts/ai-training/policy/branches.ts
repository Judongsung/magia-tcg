import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { closeSync, openSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { isMainThread, Worker, workerData } from 'node:worker_threads'
import { once } from 'node:events'
import { TRAINING_SPLIT } from '../../../src/constants/ai/learning.ts'
import { BATTLE_PHASE } from '../../../src/constants/battle/rules.ts'
import { isValidSeed, randomIndex, shuffle } from '../../../src/game/battle/random.ts'
import type { BattleAction, BattleState } from '../../../src/game/battle/types.ts'
import { replayMatch } from '../../ai-simulation/matches/match.ts'
import { createRunDirectory, readRun, recordedGames } from '../../ai-simulation/results/logs.ts'
import { splitForSeed } from '../extract.ts'
import { policyScorer, policyStrategy } from './strategy.ts'
import { MANIFEST, POLICY_ROOT } from './decisions.ts'
import { pairedOutcomes, PAIRED_SEEDS } from './rollout.ts'
import { ROLLOUT_SEED_SCHEME, rolloutSeeds } from './seeds.ts'
import { competitive, confirmedPairs, promising, selectBranch } from './selection.ts'

const BRANCH_SEED = 188704431
const WORKERS = 2
const TARGET = { train: 1000, validation: 100 }
const RANDOM_POSITION_INTERVAL = 4
const { values, positionals } = parseArgs({ allowPositionals: true, options: { seed: { type: 'string' } } })
const [dataset, path, previous] = positionals
const seed = Number(values.seed ?? BRANCH_SEED)
if (!dataset || !path || positionals.length > 3) {
  throw new Error('Usage: npm run ai:policy:rollout -- <policy dataset> <model> [previous branches] [--seed N]')
}
if (seed <= 0 || !isValidSeed(seed + WORKERS - 1)) throw new Error('Invalid rollout worker seed')
const manifest = JSON.parse(readFileSync(join(dataset, MANIFEST), 'utf8'))
const data = readFileSync(path, 'utf8')
const model = JSON.parse(data)
const score = policyScorer(model)
const policy = policyStrategy(model)
assert.deepEqual(model.columns, manifest.columns)
assert.equal(model.featureVersion, manifest.version)
const { sources }: { sources: { directory: string }[] } = JSON.parse(readFileSync(join(manifest.source, MANIFEST), 'utf8'))
const file = (root: string, worker: number) => join(root, 'worker-' + worker + '.jsonl')

const sha256 = createHash('sha256').update(data).digest('hex')
const previousGames = new Set<string>()
const retained = { train: 0, validation: 0 }
const LOG = 'branches.jsonl'
type Split = keyof typeof TARGET
const old = previous ? readFileSync(join(previous, LOG), 'utf8') : ''
if (previous) {
  const prior = JSON.parse(readFileSync(join(previous, MANIFEST), 'utf8'))
  assert.equal(resolve(prior.dataset), resolve(dataset), 'Cannot resume on another dataset')
  assert.equal(prior.sha256, sha256)
  assert.equal(prior.pairedSeeds, PAIRED_SEEDS)
  assert.equal(prior.seedScheme, ROLLOUT_SEED_SCHEME, 'Cannot combine different rollout seed schemes')
  for (const line of old.trim().split('\n')) {
    const row = JSON.parse(line)
    const split = splitForSeed(row.seed)
    assert.ok(split !== TRAINING_SPLIT.TEST && split === row.split && !previousGames.has(row.game))
    previousGames.add(row.game)
    if (row.pairs.length) retained[split]++
  }
  assert.equal(prior.count, previousGames.size)
}

async function collect(log: number, worker: number) {
  const rng = { randomState: seed + worker }
  const hashes = new Set<string>()
  for (const split of Object.keys(TARGET)) {
    for (const line of readFileSync(join(dataset, split + '.jsonl'), 'utf8').trim().split('\n')) {
      hashes.add(JSON.parse(line).hash)
    }
  }
  // Each worker sees a disjoint sample spread over the entire matchup schedule.
  const games = []
  let index = 0
  for (const { directory } of sources) {
    const run = readRun(directory)
    for await (const { match, actions } of recordedGames(directory)) {
      const split = splitForSeed(match.seed)
      if (split === TRAINING_SPLIT.TEST || !match.stateHash || previousGames.has(match.stateHash)) continue
      assert.ok(hashes.delete(match.stateHash))
      if (index++ % WORKERS === worker) games.push({ run, match, actions, split: split as Split })
    }
  }
  shuffle(rng, games)
  const totals = { train: 0, validation: 0 }
  const full = (key: Split) => totals[key] * WORKERS + worker + retained[key] >= TARGET[key]
  let count = 0

  for (const { run, match, actions, split } of games) {
    if (full(TRAINING_SPLIT.TRAIN) && full(TRAINING_SPLIT.VALIDATION)) break
    if (full(split)) continue
    const [left, right] = match.deckIds.map(id => run.decks.find(deck => deck.id === id))
    assert.ok(left && right)
    const choices: { state: BattleState; step: number; action: BattleAction }[] = []
    replayMatch([left, right], match, actions, false, (state, entry) => {
      if (state.phase === BATTLE_PHASE.PLAYING && entry.owner === state.active && !state.pendingChoice && !state.pendingSummon) {
        choices.push({ state, step: entry.step, action: entry.action })
      }
    })
    // Prefer later contested turns, but sample early setups too. Never filter by recorded outcome.
    if (randomIndex(rng, RANDOM_POSITION_INTERVAL)) choices.reverse()
    else shuffle(rng, choices)
    for (const { state, step, action } of choices) {
      if (!competitive(state)) continue
      const branch = selectBranch(state, action, score, model.featureVersion)
      if (!branch) continue
      const seeds = rolloutSeeds(rng, PAIRED_SEEDS * 2)
      const first = pairedOutcomes(state, branch.actions, seeds.slice(0, PAIRED_SEEDS), policy)
      const fresh = promising(first) ? pairedOutcomes(state, branch.actions, seeds.slice(PAIRED_SEEDS), policy) : []
      const pairs = fresh.length ? confirmedPairs(first, fresh) : []
      const outcomes = [...first, ...fresh]
      writeFileSync(log, JSON.stringify({ game: match.stateHash, seed: match.seed, step, owner: state.active,
        decks: match.deckIds, split, ...branch, seeds: seeds.slice(0, outcomes.length), outcomes, pairs }) + '\n')
      if (pairs.length) totals[split]++
      if (++count % 100 === 0) console.log({ worker, count, totals })
      break
    }
  }
  if (!full(TRAINING_SPLIT.TRAIN) || !full(TRAINING_SPLIT.VALIDATION)) {
    throw new Error('Not enough confirmed positions: ' + JSON.stringify(totals))
  }
}

if (isMainThread) {
  const output = createRunDirectory(POLICY_ROOT)
  console.log(output)
  const workers = Array.from({ length: WORKERS }, (_, worker) =>
    new Worker(new URL(import.meta.url), { argv: process.argv.slice(2), workerData: { output, worker } }))
  try {
    await Promise.all(workers.map(async w => {
      const [code] = await once(w, 'exit')
      if (code !== 0) throw new Error('Rollout worker failed: ' + code)
    }))
  } finally {
    await Promise.all(workers.map(w => w.terminate()))
  }
  const logs = [old, ...workers.map((_, id) => readFileSync(file(output, id), 'utf8'))].join('')
  writeFileSync(join(output, LOG), logs)
  writeFileSync(join(output, MANIFEST), JSON.stringify({ dataset, model: path, sha256,
    count: logs.trim().split('\n').length, pairedSeeds: PAIRED_SEEDS, seed, workers: WORKERS,
    positionTarget: TARGET, previous, retained, seedScheme: ROLLOUT_SEED_SCHEME }, null, 2))
} else {
  // Keep a single writer open so a progress reader cannot block a later reopen on Windows.
  const log = openSync(file(workerData.output, workerData.worker), 'wx')
  try {
    await collect(log, workerData.worker)
  } finally {
    closeSync(log)
  }
}
