import { on } from 'node:events'
import { availableParallelism } from 'node:os'
import { Worker } from 'node:worker_threads'
import { FIRST, SIMULATION_OUTCOME } from '../../../src/constants/aiSimulation.ts'
import type { SimulationGame, SimulationSchedule } from '../../../src/game/ai/simulationRun.ts'
import type { PlayerIndex } from '../../../src/game/battle/types.ts'
import type { DeckDefinition } from '../../../src/game/decks/definition.ts'
import type { SimulationCatalog } from './catalog.ts'
import type { simulateMatch, MatchRecord, MatchSetup } from './match.ts'
import { targetSlot } from './seating.ts'

const MAX_MATCH_WORKERS = 4
const MATCH_WORKER = new URL('./matchWorker.ts', import.meta.url)

export interface MatchTask {
  pair: readonly [DeckDefinition, DeckDefinition]
  setup: MatchSetup
  opponent: string
  targetSlot: PlayerIndex
}

export function summarizeMatch(match: MatchRecord, slot: PlayerIndex): SimulationGame {
  const { matchId, seed, startingPlayer, turns, result, error, deckIds } = match
  const outcome = !result ? SIMULATION_OUTCOME.FAILURE : result.winner === null ? SIMULATION_OUTCOME.DRAW
    : result.winner === slot ? SIMULATION_OUTCOME.WIN : SIMULATION_OUTCOME.LOSS

  return { matchId, seed, turns, outcome, opponent: deckIds[slot === 0 ? 1 : 0],
    targetStarts: startingPlayer === slot, reason: result?.reason, error }
}

function* scheduleMatches(target: DeckDefinition, opponents: DeckDefinition[], schedule: SimulationSchedule): Generator<MatchTask> {
  let matchId = 0

  for (const opponent of opponents) {
    const slot = targetSlot(target, opponent)
    const pair = slot === 0 ? [target, opponent] as const : [opponent, target] as const
    const otherSlot = slot === 0 ? 1 : 0
    const starters: PlayerIndex[] = schedule.first === FIRST.BOTH ? [slot, otherSlot]
      : [schedule.first === FIRST.TARGET ? slot : otherSlot]

    for (const seed of schedule.seeds) {
      for (const startingPlayer of starters) {
        const setup: MatchSetup = { matchId: ++matchId, deckIds: [pair[0].id, pair[1].id], seed, startingPlayer }

        yield { pair, setup, opponent: opponent.id, targetSlot: slot }
      }
    }
  }
}

export async function* simulateSeries(target: DeckDefinition, opponents: DeckDefinition[], schedule: SimulationSchedule,
  options: { catalog?: SimulationCatalog; signal?: AbortSignal; workers?: number } = {}) {
  const tasks = scheduleMatches(target, opponents, schedule)
  const requested = options.workers ?? MAX_MATCH_WORKERS
  if (!Number.isSafeInteger(requested) || requested < 1) throw new Error('Invalid worker count: ' + requested)
  const limit = Math.min(requested, MAX_MATCH_WORKERS, Math.max(1, availableParallelism() - 1))
  const workers: Worker[] = []
  const pending: { worker: Worker; replies: ReturnType<typeof on>; task: MatchTask }[] = []

  try {
    for (let index = 0; index < limit && !options.signal?.aborted; index++) {
      const next = tasks.next()

      if (next.done) break

      const worker = new Worker(MATCH_WORKER, { workerData: options.catalog })
      const replies = on(worker, 'message', { close: ['exit'] })

      workers.push(worker)
      worker.postMessage(next.value)
      pending.push({ worker, replies, task: next.value })
    }

    // Consume in schedule order. At most one action log per worker waits in memory.
    while (pending.length) {
      const { worker, replies, task } = pending.shift()!
      const reply = await replies.next()

      if (reply.done) throw new Error(`Simulation worker exited during match ${task.setup.matchId}`)

      const [result] = reply.value as [ReturnType<typeof simulateMatch>]

      yield { ...result, opponent: task.opponent, targetSlot: task.targetSlot }
      if (options.signal?.aborted) continue

      const next = tasks.next()

      if (!next.done) {
        worker.postMessage(next.value)
        pending.push({ worker, replies, task: next.value })
      }
    }
  } finally {
    await Promise.all(workers.map(worker => worker.terminate()))
  }
}
