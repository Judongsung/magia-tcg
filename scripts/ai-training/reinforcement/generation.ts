import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { appendFileSync, copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'
import { DEFAULT_SEARCH_POLICY } from '../../../src/constants/battle/ai.ts'
import type { BattleDecks, DeckDefinition } from '../../../src/game/decks/definition.ts'
import { catalogHash } from '../../../src/storage/battle/human.ts'
import { replayMatch, simulateMatch } from '../../ai-simulation/matches/match.ts'
import { checkpoint } from '../selfplay/game.ts'
import { decisionRandom } from '../selfplay/turn.ts'
import { episodeSampler, VARIANT } from './trajectory.ts'
import { runBatched, type RecordedGame } from './batchedGames.ts'
import { directml } from './inference.ts'
import { compactRecord, COMPACT_FILE, REPLAY, replayIndices, TRAJECTORY_FILE } from './replay.ts'
import { criticSchedule, OPPONENT, policySchedule, PPO_PHASE } from './policySchedule.ts'

const { positionals, values } = parseArgs({ allowPositionals: true, options: {
  reverse: { type: 'boolean' }, directml: { type: 'string' }, batch: { type: 'string' },
  replay: { type: 'string' }, train: { type: 'string' }, epochs: { type: 'string' },
  'learning-rate': { type: 'string' }, 'gae-lambda': { type: 'string' }, refit: { type: 'boolean' },
} })
const [root, number, evaluation] = positionals
const training = values.train !== undefined
if (training && (!values.train || !values.directml || evaluation)) {
  throw new Error('In-memory PPO requires --directml <Python> --train <critic directory> on a training generation')
}
if (!training && (values.epochs || values['learning-rate'] || values['gae-lambda'] || values.refit)) {
  throw new Error('PPO update options require --train')
}
if (values.epochs !== undefined && !/^[1-9]\d*$/.test(values.epochs)) throw new Error('Expected positive --epochs')
const rate = Number(values['learning-rate'])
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
const generation = Number(number)
const SEATS = [0, 1] as const
const INTERVAL = 16
const WORKERS = 2
if (!root || !Number.isSafeInteger(generation) || generation < 2) throw new Error('Expected pilot root and generation >= 2')
const folder = (i: number) => i === 1 ? root : join(root, 'generation-' + i)
const directory = evaluation ?? folder(generation)
const previous = folder(generation - 1)
const update = join(previous, generation === 2 ? 'update-01' : 'update')
const read = (dir: string, name: string) => JSON.parse(readFileSync(join(dir, name), 'utf8'))
const base = read(root, 'schedule.json')
const report = read(update, 'actor-report.json')
const plan = read(previous, 'schedule.json')
const roster: DeckDefinition[] = base.roster
assert.equal(base.phase, PPO_PHASE)
assert.equal(base.search, DEFAULT_SEARCH_POLICY)
assert.equal(base.catalog, await catalogHash())
assert.equal(plan.generation ?? 1, generation - 1)
assert.equal(report.actor, plan.policy)
assert.equal(report.reference ?? report.actor, base.policy)
assert.equal(report.stable, true)
assert.equal(report.trajectories, read(previous, 'complete.json').sha256)
assert.deepEqual(plan.fixtures, policySchedule(roster.length, base.excluded, generation - 1, base.rotate))
const fixtures = evaluation
  ? criticSchedule(roster.length, base.excluded, generation, values.reverse)
  : policySchedule(roster.length, base.excluded, generation, base.rotate)
const games = fixtures.length * SEATS.length
const replay = values.replay ?? (evaluation ? REPLAY.FULL : REPLAY.OFF)
const selected = replayIndices(replay, generation, games)
const file = join(directory, training ? COMPACT_FILE : TRAJECTORY_FILE)
const hash = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')

function encodeGame({ index, match, actions, record }: RecordedGame) {
  const data = training ? compactRecord(record) : record
  const line = JSON.stringify({ match, actions, ...data }) + '\n'

  return { index, line, decisions: record.decisions.length }
}

function gameAt(index: number) {
  const { a, b, seed, opponent, owner = 0 } = fixtures[Math.floor(index / SEATS.length)]
  const decks: BattleDecks = [roster[a], roster[b]]
  const startingPlayer = SEATS[index % SEATS.length]
  const trial = { phase: PPO_PHASE, variant: VARIANT.SAMPLE, owner, weights: {},
    directPolicy: true, directOpponent: opponent !== OPPONENT.BEAM }
  const deckIds: [string, string] = [decks[0].id, decks[1].id]

  return { decks, opponent, setup: { matchId: index + 1, deckIds, seed, startingPlayer, trial } }
}

if (isMainThread) {
  if (values.train) {
    assert.equal(hash(readFileSync(join(update, 'adam.npz'))), report.optimizer.sha256, 'Invalid previous optimizer')
    const critic = read(values.train, 'report.json')
    assert.ok(critic.passed && critic.actor === base.policy && critic.temperature === base.temperature, 'Invalid critic')
    assert.equal(hash(readFileSync(join(values.train, 'critic.npz'))), critic.critic)
    if (values.refit) {
      assert.equal(critic.checkpoint, report.sha256, 'Refit belongs to another actor')
      assert.equal(critic.previousCritic, report.critic, 'Refit does not match previous critic')
    } else assert.equal(critic.critic, report.critic, 'Critic changed without --refit')
  }
  mkdirSync(directory)
  for (const [source, name, expected] of [
    [join(update, 'actor.json'), 'policy.json', report.sha256],
    [join(root, 'policy.json'), 'reference.json', base.policy],
    [join(previous, 'policy.json'), 'prior.json', plan.policy],
  ]) {
    assert.equal(hash(readFileSync(source)), expected)
    copyFileSync(source, join(directory, name))
  }
  const manifest = JSON.stringify({ ...base, fixtures, generation, reference: base.policy,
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
  const args = values.train ? ['--train', values.train, '--previous', update] : []
  for (const key of ['epochs', 'learning-rate', 'gae-lambda'] as const) {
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
    const { decks, opponent, setup } = gameAt(index)
    const { seed, startingPlayer, trial } = setup
    const opponentPolicy = opponent === OPPONENT.PRIOR ? prior.policy : frozen.policy
    const episode = start(decisionRandom(seed, startingPlayer))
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
    const { decks, opponent, setup: { seed, startingPlayer, trial } } = gameAt(index)
    const opponentPolicy = opponent === OPPONENT.PRIOR ? prior.policy : frozen.policy
    assert.ok(match.result)
    const check = start(decisionRandom(seed, startingPlayer), values.directml ? record.decisions.map(r => r.scores) : undefined)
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
