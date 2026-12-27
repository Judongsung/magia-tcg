import assert from 'node:assert/strict'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { hash } from '../planGeneration.ts'
import { compare, type Comparison } from './compare.ts'
import { play, type Game } from './play.ts'
import { loadPool, type Config, type Pool } from './pool.ts'
import type { Offer, Plan } from './schedule.ts'

export type Run = { plan: Plan; catalog: string; config: Config; players: Pool['entries']; rotate: boolean }
type Match = { matchId: number; collect: boolean }
type Pair = { game: Game; offer: Offer; check: boolean }
type Task = Match | Pair
type Answer<T> = T extends Match ? Game : Comparison
const PREFIX = { MATCH: 'game-', PAIR: 'pair-' } as const

function execute(run: Run) {
  const pool = loadPool(run.config)
  assert.deepEqual(pool.entries, run.players, 'Policy files changed')

  return async (task: Task) => 'offer' in task
    ? compare(pool, run.plan, run.catalog, task.game, task.offer, run.rotate, task.check)
    : play(pool, run.plan, task.matchId, task.collect)
}

if (!isMainThread && workerData?.league) {
  const perform = execute(workerData.league)
  parentPort!.on('message', async task => {
    try {
      parentPort!.postMessage(await perform(task))
    } catch (error) {
      parentPort!.postMessage(error instanceof Error ? error : new Error(String(error)))
    }
  })
}

function lane(run: Run) {
  const worker = new Worker(new URL(import.meta.url), { workerData: { league: run } })
  let pending: { resolve: (v: Game | Comparison) => void; reject: (error: Error) => void } | undefined
  let failure: Error | undefined
  function fail(error: Error) {
    failure ??= error
    pending?.reject(failure)
    pending = undefined
  }
  worker.on('error', fail)
  worker.on('exit', code => {
    if (code || pending) fail(new Error('League worker exited with ' + code))
  })
  worker.on('message', answer => {
    if (answer instanceof Error) return fail(answer)
    pending!.resolve(answer)
    pending = undefined
  })

  return {
    perform: (task: Task) => new Promise<Game | Comparison>((resolve, reject) => {
      if (failure) return reject(failure)
      pending = { resolve, reject }
      worker.postMessage(task)
    }),
    stop: () => worker.terminate(),
  }
}

export function commit(path: string, data: string | Buffer) {
  if (existsSync(path)) {
    assert.equal(hash(readFileSync(path)), hash(data), 'Existing output differs: ' + path)
  } else {
    writeFileSync(path + '.part', data)
    renameSync(path + '.part', path)
  }

  return hash(data)
}

// One checkpoint per game or comparison. Scheduling never changes RNGs or output order.
export async function workers(run: Run, count: number, folder: string | undefined, digest: string,
  collect: (send: <T extends Task>(tasks: T[]) => Promise<Answer<T>[]>) => Promise<void>) {
  const lanes = count === 1 ? [{ perform: execute(run), stop: () => {} }] :
    Array.from({ length: count }, () => lane(run))
  try {
    await collect(async <T extends Task>(tasks: T[]) => {
      let next = 0
      const results: Answer<T>[] = []
      await Promise.all(lanes.map(async worker => {
        while (next < tasks.length) {
          const i = next++
          const task = tasks[i]
          if (!folder) {
            results[i] = await worker.perform(task) as Answer<T>
            continue
          }
          const key = 'offer' in task ? PREFIX.PAIR + task.offer.matchId : PREFIX.MATCH + task.matchId
          const request = hash(digest + JSON.stringify(task))
          const path = join(folder, key + '.json')
          if (!existsSync(path)) {
            const result = await worker.perform(task)
            commit(path, JSON.stringify({ request, result, checksum: hash(JSON.stringify(result)) }))
          }
          const saved = JSON.parse(readFileSync(path, 'utf8'))
          assert.equal(saved.request, request, 'Changed input: ' + key)
          assert.equal(saved.checksum, hash(JSON.stringify(saved.result)), 'Corrupt result: ' + key)
          results[i] = saved.result
        }
      }))

      return results
    })
  } finally {
    await Promise.all(lanes.map(worker => worker.stop()))
  }
}
