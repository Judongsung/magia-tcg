import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { appendFileSync, copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'
import type { BattleDecks } from '../../../src/game/decks/definition.ts'
import { replayMatch, simulateMatch } from '../../ai-simulation/matches/match.ts'
import { checkpoint } from '../selfplay/game.ts'
import { decisionRandom } from '../selfplay/turn.ts'
import { episodeSampler, VARIANT } from './trajectory.ts'
import { runBatched, type RecordedGame } from './batchedGames.ts'
import { directml } from './inference.ts'
import { compactRecord, COMPACT_FILE, REPLAY, replayIndices, TRAJECTORY_FILE } from './replay.ts'
import { OPPONENT, PPO_PHASE } from './policySchedule.ts'
import { hash, planGeneration } from './planGeneration.ts'
import { gamePosition, sampleSeed, STARTS } from './strategies/schedule.ts'

const { positionals, values } = parseArgs({ allowPositionals: true, options: {
  strategy: { type: 'string' }, model: { type: 'string' }, decks: { type: 'string' }, pairs: { type: 'string' },
  temperature: { type: 'string' }, exclude: { type: 'string' },
  reverse: { type: 'boolean' }, directml: { type: 'string' }, batch: { type: 'string' },
  replay: { type: 'string' }, train: { type: 'string' }, epochs: { type: 'string' },
  'learning-rate': { type: 'string' }, 'gae-lambda': { type: 'string' }, refit: { type: 'boolean' },
  'reference-weight': { type: 'string' },
} })
const [root, number, evaluation] = positionals
const generation = Number(number)
const read = (dir: string, name: string) => JSON.parse(readFileSync(join(dir, name), 'utf8'))
const { directory, base, plan, report, update, training, files, fixtures, roster } =
  await planGeneration(root, generation, evaluation, values)
const UPDATE_OPTIONS = ['epochs', 'learning-rate', 'reference-weight', 'gae-lambda'] as const
if (!training && (UPDATE_OPTIONS.some(key => values[key] !== undefined) || values.refit)) {
  throw new Error('PPO update options require --train')
}
if (values.epochs !== undefined && !/^[1-9]\d*$/.test(values.epochs)) throw new Error('Expected positive --epochs')
const rate = Number(values['learning-rate'])
const weight = values['reference-weight']
if (weight !== undefined && (!weight.trim() || !Number.isFinite(Number(weight)) || Number(weight) < 0)) {
  throw new Error('Expected a nonnegative --reference-weight')
}
const decay = Number(values['gae-lambda'])
if (values['learning-rate'] !== undefined && !(Number.isFinite(rate) && rate > 0)) throw new Error('Invalid --learning-rate')
if (values['gae-lambda'] !== undefined && (!values['gae-lambda'].trim() || !(decay >= 0 && decay <= 1))) {
  throw new Error('Expected --gae-lambda in [0, 1]')
}
const DEFAULT_BATCH = 16
const MAX_BATCH = 64
const batch = Number(values.batch ?? DEFAULT_BATCH)
if (positionals.length > 3 || (values.reverse && !evaluation)) throw new Error('Expected evaluation folder before --reverse')
if (values.directml === '' || (values.batch && !values.directml) || !Number.isInteger(batch) || batch < 1 || batch > MAX_BATCH) {
  throw new Error('Expected --directml <Python executable> [--batch 1..64]')
}
const INTERVAL = 16
const WORKERS = 2
const groupSize = base.groupSize ?? 1
const games = fixtures.length * STARTS.length * groupSize
const replay = values.replay ?? (evaluation ? REPLAY.FULL : REPLAY.OFF)
const selected = replayIndices(replay, generation, games)
const file = join(directory, training ? COMPACT_FILE : TRAJECTORY_FILE)

function encodeGame({ index, match, actions, record }: RecordedGame) {
  const data = training ? compactRecord(record) : record
  const line = JSON.stringify({ match, actions, ...data }) + '\n'

  return { index, line, decisions: record.decisions.length }
}

function gameAt(index: number) {
  const { fixture, replica, startingPlayer } = gamePosition(index, groupSize)
  const { a, b, seed, opponent, owner = 0 } = fixtures[fixture]
  const decks: BattleDecks = [roster[a], roster[b]]
  const trial = { phase: PPO_PHASE, variant: VARIANT.SAMPLE, owner, weights: {},
    directPolicy: true, directOpponent: opponent !== OPPONENT.BEAM }
  const deckIds: [string, string] = [decks[0].id, decks[1].id]

  return { decks, opponent, samplingSeed: sampleSeed(seed, replica), setup: { matchId: index + 1, deckIds, seed, startingPlayer, trial } }
}

if (isMainThread) {
  mkdirSync(directory)
  for (const [source, name, expected] of files) {
    assert.equal(hash(readFileSync(source)), expected)
    copyFileSync(source, join(directory, name))
  }
  const manifest = JSON.stringify({ ...base, roster, fixtures, generation, reference: base.policy,
    prior: plan.policy, policy: report.sha256, directmlBatch: values.directml ? batch : undefined,
    compact: training || undefined })
  writeFileSync(join(directory, 'schedule.json'), manifest)
  const digest = createHash('sha256')
  const pending = new Map<number, string>()
  let next = 0
  let count = 0
  let finished = 0
  const records: string[] = []
  const workerCount = values.directml ? Math.min(WORKERS, selected.size) : WORKERS
  const workers = Array.from({ length: workerCount }, (_, id) => new Worker(new URL(import.meta.url), {
    workerData: id, argv: process.argv.slice(2),
  }))
  function accept({ index, line, decisions }: ReturnType<typeof encodeGame>) {
    assert.ok(index >= next && index < games && !pending.has(index))
    pending.set(index, line)
    count += decisions
    finished++
    if (finished % INTERVAL === 0) console.log(new Date(), generation, finished, '/', games)
    while (pending.has(next)) {
      const entry = pending.get(next)!
      if (training) records.push(entry)
      appendFileSync(file, entry)
      digest.update(entry)
      pending.delete(next++)
    }
  }

  const completed = workers.map(worker => new Promise<void>((resolve, reject) => {
    worker.on('message', game => {
      try { accept(game) } catch (error) { reject(error) }
    })
    worker.on('error', reject)
    worker.on('exit', code => code ? reject(new Error('Rollout worker exited ' + code)) : resolve())
  }))
  const args = values.train ? ['--train', values.train] : []
  if (training && update) args.push('--previous', update)
  for (const key of UPDATE_OPTIONS) {
    if (values[key] !== undefined) args.push('--' + key, values[key])
  }
  if (values.refit) args.push('--refit')
  const server = values.directml ? directml(values.directml, directory, batch, args) : undefined
  let sent = 0
  function dispatch(game: RecordedGame) {
    if (selected.has(game.index)) workers[sent++ % workers.length].postMessage(game)
    else accept(encodeGame(game))
  }

  try {
    const collection = server && runBatched(directory, server, batch, games, gameAt, dispatch, base.temperature)
      .then(stats => {
        for (const worker of workers) worker.postMessage(null)
        return stats
      })
    const [inference] = await Promise.all([collection, ...completed])
    assert.equal(next, games)
    const sha256 = digest.digest('hex')
    writeFileSync(join(directory, 'complete.json'), JSON.stringify({ matches: games, sha256 }))
    writeFileSync(join(directory, 'audit.json'), JSON.stringify({
      sha256, schedule: hash(manifest), summary: { games, count }, inference,
      replay: { mode: replay, matches: [...selected].map(i => i + 1) },
    }))
    console.log(new Date(), 'Collected', games, 'games, replayed', selected.size)
    await server?.finish(training ? records : undefined)
    if (training) {
      const result = read(join(directory, 'update'), 'actor-report.json')
      assert.equal(result.trajectories, sha256)
      assert.equal(result.games, games)
      assert.equal(result.decisions, count)
      assert.equal(result.stable, true, 'Unstable PPO update')
    }
  } catch (error) {
    server?.abort(error instanceof Error ? error : new Error(String(error)))
    await Promise.all(workers.map(worker => worker.terminate()))
    throw error
  }
} else {
  const current = checkpoint(join(directory, 'policy.json'))
  const frozen = checkpoint(join(directory, 'reference.json'))
  const prior = checkpoint(join(directory, 'prior.json'))
  assert.equal(current.hash, report.sha256)
  assert.equal(frozen.hash, base.policy)
  assert.equal(prior.hash, plan.policy)
  const start = episodeSampler(current.model, base.temperature)

  function play(index: number) {
    const { decks, opponent, samplingSeed, setup } = gameAt(index)
    const { startingPlayer, trial } = setup
    const opponentPolicy = opponent === OPPONENT.PRIOR ? prior.policy : frozen.policy
    const episode = start(decisionRandom(samplingSeed, startingPlayer))
    let step = 1
    const { match, actions } = simulateMatch(decks, setup, undefined, undefined, () => { step++ }, (state, owner) => {
      if (owner === trial.owner || opponent === OPPONENT.SELF) return episode.choose(state, owner, step)
      assert.ok(trial.directOpponent)

      return opponentPolicy(state, owner)
    })
    if (match.error || !match.result) throw new Error(match.error ?? 'Unfinished game ' + index)

    return { index, match, actions, record: episode.finish(match.result.winner) }
  }

  function verify({ index, match, actions, record }: RecordedGame) {
    const { decks, opponent, samplingSeed, setup: { startingPlayer, trial } } = gameAt(index)
    const opponentPolicy = opponent === OPPONENT.PRIOR ? prior.policy : frozen.policy
    assert.ok(match.result)
    const check = start(decisionRandom(samplingSeed, startingPlayer), values.directml ? record.decisions.map(r => r.scores) : undefined)
    replayMatch(decks, match, actions, false, (state, entry) => {
      if (entry.owner === trial.owner || opponent === OPPONENT.SELF) {
        assert.deepEqual(check.choose(state, entry.owner, entry.step), entry.action)
      } else if (trial.directOpponent) assert.deepEqual(opponentPolicy(state, entry.owner), entry.action)
    })
    assert.deepEqual(check.finish(match.result.winner), record)
  }

  if (values.directml) {
    parentPort!.on('message', (game: RecordedGame | null) => {
      if (!game) return parentPort!.close()
      verify(game)
      parentPort!.postMessage(encodeGame(game))
    })
  } else {
    for (let index = workerData; index < games; index += WORKERS) {
      const game = play(index)
      if (selected.has(index)) verify(game)
      parentPort!.postMessage(encodeGame(game))
    }
  }
}
