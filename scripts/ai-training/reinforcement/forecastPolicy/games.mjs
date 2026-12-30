import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads'
import { gzipSync } from 'node:zlib'
import { constants, setPriority } from 'node:os'
import { matchSteps, replayMatch } from '../../../ai-simulation/matches/match.ts'
import { hash } from '../planGeneration.ts'
import { frozen } from './frozen.mjs'

const PRIORITY = constants.priority.PRIORITY_BELOW_NORMAL
const WORKER_LIMIT = 2
const LOG_EVERY = 8

export function play(pair, setup, choose) {
  const game = matchSteps(pair, setup)
  let next = game.next()
  while (!next.done) next = game.next(choose(next.value))
  const { match, actions } = next.value
  assert.ok(!match.error && match.result, match.error)
  replayMatch(pair, match, actions)

  return { match, actions }
}

function verify(root, file, plan, batch) {
  const meta = JSON.parse(readFileSync(file))
  assert.equal(meta.plan, plan)
  assert.equal(meta.batch, batch)
  assert.equal(meta.sha, hash(readFileSync(join(root, meta.file))))

  return meta
}

export async function launch(url, mode, createGame) {
  const [root] = process.argv.slice(2)
  const frames = join(root, mode)
  const data = readFileSync(join(root, mode + '.json'))
  const plan = JSON.parse(data)
  assert.equal(hash(readFileSync(join(root, 'inputs.json'))), plan.inputs)
  assert.equal(mode, plan.split)
  const digest = hash(data)
  const count = plan.schedule.length * 2
  const jobs = Math.ceil(count / plan.shard)
  if (isMainThread) {
    setPriority(0, PRIORITY)
    mkdirSync(frames, { recursive: true })
    const start = performance.now()
    let finished = 0
    const results = []
    const workers = plan.smoke ? 1 : WORKER_LIMIT
    await Promise.all(Array.from({ length: workers }, (_, slot) => new Promise((resolve, reject) => {
      const worker = new Worker(new URL(url), { workerData: { slot, workers }, argv: [root] })
      worker.on('message', item => {
        results[item.batch] = item
        finished += item.games
        if (results.filter(Boolean).length % LOG_EVERY === 0 || finished <= plan.shard * 2 || finished === count) {
          const seconds = (performance.now() - start) / 1000
          console.log(mode, finished, '/', count, 'elapsed', seconds.toFixed(1), 'ETA', Math.round(seconds*(count/finished-1)))
        }
      })
      worker.on('error', reject)
      worker.on('exit', code => code ? reject(new Error('Worker exited ' + code)) : resolve())
    })))
    assert.equal(finished, count)
    assert.equal(results.filter(Boolean).length, jobs)
    const summary = JSON.stringify({ plan: digest, count, results, seconds: (performance.now() - start) / 1000 })
    writeFileSync(join(frames, 'manifest.json'), summary, { flag: 'wx' })

    return
  }
  const policy = await frozen(root, plan.smoke)
  const runGame = await createGame(root, policy, plan)
  const decks = new Map(plan.pool.map(m => [m.deck.id, m.deck]))
  for (let i = workerData.slot; i < jobs; i += workerData.workers) {
    const name = String(i).padStart(4, '0')
    const path = join(frames, name + '.json')
    if (existsSync(path)) {
      parentPort.postMessage(verify(frames, path, digest, i))
      continue
    }
    const records = []
    for (let j = i * plan.shard; j < Math.min(count, (i+1)*plan.shard); j++) {
      const { deckIds, seed } = plan.schedule[Math.floor(j / 2)]
      const setup = { seed, deckIds, matchId: j + 1, startingPlayer: j % 2 }
      records.push(runGame(deckIds.map(id => decks.get(id)), setup))
    }
    const value = gzipSync(JSON.stringify(records), { level: 1 })
    const record = { batch: i, plan: digest, games: records.length, file: name + '.json.gz', sha: hash(value) }
    const output = join(frames, record.file)
    writeFileSync(output + '.part', value)
    renameSync(output + '.part', output)
    writeFileSync(path + '.part', JSON.stringify(record))
    renameSync(path + '.part', path)
    parentPort.postMessage(record)
  }
}
