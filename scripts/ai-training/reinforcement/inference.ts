import { spawn, type ChildProcessByStdio } from 'node:child_process'
import type { Readable, Writable } from 'node:stream'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import type { BatchScore, InferenceInput } from './trajectory.ts'

export const MODEL = { CURRENT: 'policy', PRIOR: 'prior', REFERENCE: 'reference' } as const
type PolicyKey = typeof MODEL[keyof typeof MODEL]
type Query = {
  input: InferenceInput & { matchId?: number; step?: number; owner?: number }
  resolve: (scores: number[]) => void
  reject: (error: Error) => void
}

const PIPELINE = 2
const TIMEOUT_MS = 120_000
export const COMPARE_PREFERENCE = '--compare-preference'
const COMPARISON_SCORES = 3

export function directml(python: string, directory: string, batchSize: number, training: string[] = []) {
  const child = spawn(python, ['-B', join(import.meta.dirname, 'inference.py'), directory, ...training], {
    windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'],
  })

  return batchSession(child, batchSize, training.includes(COMPARE_PREFERENCE) ? COMPARISON_SCORES : 1)
}

export function batchSession(child: ChildProcessByStdio<Writable, Readable, null>, batchSize: number, scoreSets = 1) {
  const lines = createInterface({ input: child.stdout })
  const queues = new Map<PolicyKey, Query[]>()
  const pending = new Map<number, Query[]>()
  const stats = { adapter: '', batches: 0, decisions: 0, full: 0 }
  let failed: Error | undefined
  let closing = false
  let scheduled = false
  const timeout = setTimeout(() => abort(new Error('DirectML inference timeout')), TIMEOUT_MS)
  const closed = new Promise<void>(resolve => {
    child.once('close', code => {
      if (!closing || code !== 0) abort(new Error('DirectML process exited with status ' + code))
      clearTimeout(timeout)
      resolve()
    })
  })
  child.on('error', abort)
  child.stdin.on('error', abort)
  child.stdout.on('error', abort)

  function abort(error: Error) {
    if (failed) return
    failed = error
    clearTimeout(timeout)
    child.kill()
    for (const queries of [...pending.values(), ...queues.values()]) {
      for (const q of queries) q.reject(error)
    }
    queues.clear()
    pending.clear()
  }

  // Coalesce requests from independent games. Never wait for a full batch at the tail.
  function schedule() {
    if (scheduled || !stats.adapter || failed || closing) return
    scheduled = true
    setImmediate(() => {
      scheduled = false
      if (failed || closing) return
      while (pending.size < PIPELINE) {
        const entries = [...queues]
        const next = entries.find(([, queue]) => queue.length >= batchSize)
          ?? entries.sort((a, b) => b[1].length - a[1].length)[0]
        if (!next || (pending.size && next[1].length < batchSize)) break
        const [model, queue] = next
        const queries = queue.splice(0, batchSize)
        queues.delete(model)
        if (queue.length) queues.set(model, queue)
        const id = ++stats.batches
        stats.decisions += queries.length
        if (queries.length === batchSize) stats.full++
        pending.set(id, queries)
        timeout.refresh()
        try {
          child.stdin.write(JSON.stringify({ id, model, batch: queries.map(q => q.input) }) + '\n')
        } catch (error) {
          abort(error instanceof Error ? error : new Error(String(error)))
          return
        }
      }
    })
  }

  lines.on('line', line => {
    if (failed) return
    try {
      const message = JSON.parse(line)
      if (!stats.adapter) {
        if (typeof message.adapter !== 'string' || !message.adapter) throw new Error('Missing DirectML adapter')
        stats.adapter = message.adapter
        console.log('DirectML', stats.adapter)
      } else {
        const queries = pending.get(message.id)
        const scores: number[][] = message.scores
        if (!queries || !Array.isArray(scores) || scores.length !== queries.length ||
          scores.some((row, i) => !Array.isArray(row) || row.length !== scoreSets * queries[i].input.entities.refs.length ||
            !row.every(Number.isFinite))) throw new Error('Invalid DirectML reply ' + message.id)
        pending.delete(message.id)
        queries.forEach((q, i) => q.resolve(scores[i]))
      }
      timeout.refresh()
      schedule()
    } catch (error) {
      abort(error instanceof Error ? error : new Error(String(error)))
    }
  })

  function scorer(model: PolicyKey, matchId?: number): BatchScore {
    return (input, step, owner) => new Promise<number[]>((resolve, reject) => {
      if (failed || closing) return reject(failed ?? new Error('DirectML process already closed'))
      const queue = queues.get(model) ?? []
      queue.push({ input: matchId === undefined ? input : { ...input, matchId, step, owner }, resolve, reject })
      queues.set(model, queue)
      schedule()
    })
  }

  async function finish(records?: string[]) {
    if (pending.size || queues.size) throw new Error('Outstanding DirectML requests')
    closing = true
    // No inference replies are expected while Python finishes the PPO update.
    if (records) clearTimeout(timeout)
    else timeout.refresh()
    child.stdin.end(records?.join(''))
    await closed
    if (failed) throw failed

    return stats
  }

  return { scorer, finish, abort, stats }
}
