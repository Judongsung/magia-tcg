import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import type { Plugin } from 'vite'
import {
  AI_SIMULATION_ENDPOINT, AI_SIMULATION_HISTORY_ENDPOINT, FIRST, MAX_SIMULATION_SEEDS, SIMULATION_COMMAND,
  SIMULATION_HISTORY_ID_PARAM, SIMULATION_MESSAGE, SIMULATION_STATUS,
} from '../../src/constants/aiSimulation.ts'
import { isDeckDifficulty } from '../../src/game/decks/definition.ts'
import { DEVELOPMENT_ERROR, DEVELOPMENT_HTTP } from '../../src/constants/development.ts'
import { decks } from '../../src/catalog/decks/index.ts'
import type { SimulationMessage, SimulationRun, SimulationSchedule } from '../../src/game/ai/simulationRun.ts'
import { isValidSeed } from '../../src/game/battle/random.ts'
import type { DevelopmentSimulationJob } from '../ai-simulation/developmentWorker.ts'
import { listSimulationHistory, readSimulationHistory } from '../ai-simulation/results/history.ts'
import { allowedHost, isRecord, readRequest, sendJson } from './localApi.node.ts'
import { parseLocalSimulationTarget } from './simulationTarget.node.ts'

const REQUEST_LIMIT = 2 * 1024 * 1024
const WORKER_PATH = 'scripts/ai-simulation/developmentWorker.ts'
const DECKS_BY_ID = new Map(decks.map(deck => [deck.id, deck]))

function parseJob(data: Record<string, unknown>): DevelopmentSimulationJob | undefined {
  const { target, targetDifficulty, opponents, seeds, first, localTarget } = data
  const starter = Object.values(FIRST).find(value => value === first)

  if (typeof target !== 'string' || !target.trim() || !starter) return
  if (targetDifficulty !== undefined && !isDeckDifficulty(targetDifficulty)) return
  if (!Array.isArray(opponents) || !opponents.length || new Set(opponents).size !== opponents.length
    || !opponents.every(id => typeof id === 'string' && id !== target && DECKS_BY_ID.has(id))) return
  if (!Array.isArray(seeds) || !seeds.length || seeds.length > MAX_SIMULATION_SEEDS || new Set(seeds).size !== seeds.length
    || !seeds.every(seed => typeof seed === 'number' && isValidSeed(seed))) return

  const preset = DECKS_BY_ID.get(target)
  const local = preset ? undefined : parseLocalSimulationTarget(target, localTarget)
  const deck = preset ?? local?.deck

  if (!deck || (preset && localTarget !== undefined)) return

  const difficulty = targetDifficulty ?? deck.difficulty
  const schedule: SimulationSchedule = { target, targetDifficulty: difficulty, opponents, seeds, first: starter,
    ...(local && { targetName: local.deck.userName }) }

  return { schedule, target: { ...deck, difficulty }, catalog: local?.catalog }
}

export function developAiSimulation(): Plugin {
  return {
    name: 'develop-ai-simulation',
    apply: 'serve',
    configureServer(server) {
      const secure = Boolean(server.config.server.https)
      let run: SimulationRun | null = null
      let worker: Worker | null = null

      server.httpServer?.once('close', () => void worker?.terminate())
      server.middlewares.use(AI_SIMULATION_HISTORY_ENDPOINT, async (request, response) => {
        if (!allowedHost(request, secure) || request.method !== DEVELOPMENT_HTTP.READ) {
          sendJson(response, 403, { error: DEVELOPMENT_ERROR.INVALID })
          return
        }

        function logError(error: unknown) {
          server.config.logger.error('Could not read simulation history', {
            error: error instanceof Error ? error : new Error(String(error)),
          })
        }

        try {
          const id = new URL(request.url ?? '', 'http://localhost').searchParams.get(SIMULATION_HISTORY_ID_PARAM)
          const result = id === null ? listSimulationHistory(logError) : await readSimulationHistory(id)

          if (result === undefined) {
            sendJson(response, 404, { error: DEVELOPMENT_ERROR.INVALID })
            return
          }
          sendJson(response, 200, result)
        } catch (error) {
          logError(error)
          sendJson(response, 500, { error: DEVELOPMENT_ERROR.FAILED })
        }
      })
      server.middlewares.use(AI_SIMULATION_ENDPOINT, async (request, response) => {
        if (!allowedHost(request, secure)) {
          sendJson(response, 403, { error: DEVELOPMENT_ERROR.INVALID })
          return
        }
        if (request.method === DEVELOPMENT_HTTP.READ) {
          sendJson(response, 200, run)
          return
        }
        if (request.method !== DEVELOPMENT_HTTP.UPDATE || request.headers['content-type'] !== DEVELOPMENT_HTTP.CONTENT_TYPE) {
          sendJson(response, 400, { error: DEVELOPMENT_ERROR.INVALID })
          return
        }

        const data = await readRequest(request, REQUEST_LIMIT)

        if (isRecord(data) && data.command === SIMULATION_COMMAND.STOP && run && run.id === data.id) {
          if (worker && run.status === SIMULATION_STATUS.RUNNING) {
            run.status = SIMULATION_STATUS.STOPPING
            worker.postMessage(SIMULATION_COMMAND.STOP)
          }
          sendJson(response, 200, run)
          return
        }
        let input: DevelopmentSimulationJob | undefined

        try {
          if (isRecord(data) && data.command === SIMULATION_COMMAND.START) input = parseJob(data)
        } catch (error) {
          server.config.logger.error('Could not validate the simulation setup', {
            error: error instanceof Error ? error : new Error(String(error)),
          })
        }

        if (!input || worker) {
          sendJson(response, input ? 409 : 400, { error: input ? DEVELOPMENT_ERROR.CONFLICT : DEVELOPMENT_ERROR.INVALID })
          return
        }

        const current: SimulationRun = { id: randomUUID(), status: SIMULATION_STATUS.RUNNING, schedule: input.schedule, games: [] }
        run = current

        function fail(error: Error) {
          current.status = SIMULATION_STATUS.FAILED
          current.error = error.message
          server.config.logger.error(error.message, { error })
        }

        try {
          const job = new Worker(join(server.config.root, WORKER_PATH), { workerData: input })
          worker = job
          job.on('message', (message: SimulationMessage) => {
            if (message.type === SIMULATION_MESSAGE.LOG) current.directory = message.directory
            if (message.type === SIMULATION_MESSAGE.MATCH) current.games.push(message.game)
            if (message.type === SIMULATION_MESSAGE.DONE) {
              current.status = message.stopped ? SIMULATION_STATUS.STOPPED : SIMULATION_STATUS.COMPLETE
              if (worker === job) worker = null
            }
          })
          job.once('error', fail)
          job.once('exit', code => {
            if (worker === job) worker = null
            if (current.status === SIMULATION_STATUS.RUNNING || current.status === SIMULATION_STATUS.STOPPING) {
              fail(new Error(`AI simulation worker exited before finishing (${code})`))
            }
          })
          sendJson(response, 200, current)
        } catch (error) {
          fail(error instanceof Error ? error : new Error(String(error)))
          sendJson(response, 500, current)
        }
      })
    },
  }
}
