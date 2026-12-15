import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isMainThread, Worker, workerData } from 'node:worker_threads'
import { once } from 'node:events'
import { TRAINING_SPLIT } from '../../../src/constants/ai/learning.ts'
import { BATTLE_PHASE } from '../../../src/constants/battle/rules.ts'
import { randomIndex, shuffle } from '../../../src/game/battle/random.ts'
import type { BattleAction, BattleState } from '../../../src/game/battle/types.ts'
import { replayMatch } from '../../ai-simulation/matches/match.ts'
import { createRunDirectory, readRun, recordedGames } from '../../ai-simulation/results/logs.ts'
import { splitForSeed } from '../extract.ts'
import { policyScorer, policyStrategy } from './strategy.ts'
import { pairedOutcomes, PAIRED_SEEDS } from './rollout.ts'
import { competitive, confirmedPairs, promising, selectBranch } from './selection.ts'

const BRANCH_SEED = 168099241
const SEED_RANGE = 2 ** 32
const ROOT = 'temp/ai-policy'
const MANIFEST = 'manifest.json'
const WORKERS = 2
const TARGET = { train: 1000, validation: 140 }
const [dataset, path] = process.argv.slice(2)
if (!dataset || !path) throw new Error('Usage: npm run ai:policy:rollout -- <policy dataset> <model>')
const manifest = JSON.parse(readFileSync(join(dataset, MANIFEST), 'utf8'))
const data = readFileSync(path, 'utf8')
const model = JSON.parse(data)
const score = policyScorer(model)
const policy = policyStrategy(model)
assert.deepEqual(model.columns, manifest.columns)
assert.equal(model.featureVersion, manifest.version)
const { sources }: { sources: { directory: string }[] } = JSON.parse(readFileSync(join(manifest.source, MANIFEST), 'utf8'))
const file = (root: string, worker: number) => join(root, 'worker-' + worker + '.jsonl')

async function collect(output: string, worker: number) {
  const cover = worker === WORKERS
  const covered = new Set<string>()
  const rng = { randomState: BRANCH_SEED + worker }
  const hashes = new Set<string>()
  for (const split of Object.keys(TARGET)) {
    for (const line of readFileSync(join(dataset, split + '.jsonl'), 'utf8').trim().split('\n')) {
      hashes.add(JSON.parse(line).hash)
    }
  }
  shuffle({ randomState: BRANCH_SEED }, sources)
  const games = sources.map(({ directory }) => ({ iterator: recordedGames(directory), run: readRun(directory) }))
  const totals = { train: 0, validation: 0 }
  let count = 0
  let index = 0

  try {
    while (games.length && (cover || totals.train * WORKERS < TARGET.train || totals.validation * WORKERS < TARGET.validation)) {
      const game = games.shift()!
      const { value, done } = await game.iterator.next()
      if (done) continue
      games.push(game)
      const { match, actions } = value
      if (!cover && index++ % WORKERS !== worker) continue
      const split = splitForSeed(match.seed)
      const matchup = match.deckIds.toSorted().join('/')
      if (split === TRAINING_SPLIT.TEST) continue
      if (cover ? split !== TRAINING_SPLIT.TRAIN || covered.has(matchup) : totals[split] * WORKERS >= TARGET[split]) continue
      assert.ok(match.stateHash && hashes.delete(match.stateHash))
      const [left, right] = match.deckIds.map(id => game.run.decks.find(deck => deck.id === id))
      assert.ok(left && right)
      const choices: { state: BattleState; step: number; action: BattleAction }[] = []
      replayMatch([left, right], match, actions, false, (state, entry) => {
        if (state.phase === BATTLE_PHASE.PLAYING && entry.owner === state.active && !state.pendingChoice && !state.pendingSummon) {
          choices.push({ state, step: entry.step, action: entry.action })
        }
      })
      shuffle(rng, choices)
      for (const { state, step, action } of choices) {
        if (!competitive(state)) continue
        const branch = selectBranch(state, action, score)
        if (!branch) continue
        const seeds = Array.from({ length: PAIRED_SEEDS * 2 }, () => randomIndex(rng, SEED_RANGE))
        const first = pairedOutcomes(state, branch.actions, seeds.slice(0, PAIRED_SEEDS), policy)
        const fresh = promising(first) ? pairedOutcomes(state, branch.actions, seeds.slice(PAIRED_SEEDS), policy) : []
        const pairs = fresh.length ? confirmedPairs(first, fresh) : []
        const outcomes = [...first, ...fresh]
        appendFileSync(file(output, worker), JSON.stringify({ game: match.stateHash, seed: match.seed, step, owner: state.active,
          decks: match.deckIds, split, ...branch, seeds: seeds.slice(0, outcomes.length), outcomes, pairs }) + '\n')
        covered.add(matchup)
        totals[split] += pairs.length
        if (++count % 50 === 0) console.log({ worker, count, totals })
        break
      }
    }
  } finally {
    for (const game of games) await game.iterator.return(undefined)
  }
}

if (isMainThread) {
  const output = createRunDirectory(ROOT)
  console.log(output)
  const workers = Array.from({ length: WORKERS }, (_, worker) =>
    new Worker(new URL(import.meta.url), { argv: [dataset, path], workerData: { output, worker } }))
  try {
    await Promise.all(workers.map(async w => {
      const [code] = await once(w, 'exit')
      if (code !== 0) throw new Error('Rollout worker failed: ' + code)
    }))
  } finally {
    await Promise.all(workers.map(w => w.terminate()))
  }
  // Runs store many consecutive games against one opponent. Include every available training matchup.
  await collect(output, WORKERS)
  finish(output)
} else {
  await collect(workerData.output, workerData.worker)
}

function finish(output: string) {
  const logs = Array.from({ length: WORKERS }, (_, id) => readFileSync(file(output, id), 'utf8'))
  const key = (line: string) => JSON.parse(line).decks.sort().join('/')
  const seen = new Set(logs.flatMap(log => log.trim().split('\n')).filter(line =>
    JSON.parse(line).split === TRAINING_SPLIT.TRAIN).map(key))
  const supplement = readFileSync(file(output, WORKERS), 'utf8').trim().split('\n').filter(line => !seen.has(key(line)))
  if (supplement.length) logs.push(supplement.join('\n') + '\n')
  const count = logs.reduce((n, log) => n + log.trim().split('\n').length, 0)
  writeFileSync(join(output, 'branches.jsonl'), logs.join(''))
  writeFileSync(join(output, MANIFEST), JSON.stringify({ dataset, model: path, sha256: createHash('sha256').update(data).digest('hex'),
    count, pairedSeeds: PAIRED_SEEDS, seed: BRANCH_SEED, workers: WORKERS, target: TARGET, supplement: supplement.length }, null, 2))
}
