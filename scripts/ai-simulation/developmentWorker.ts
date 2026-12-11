import { parentPort, workerData } from 'node:worker_threads'
import { SIMULATION_COMMAND, SIMULATION_MESSAGE } from '../../src/constants/aiSimulation.ts'
import { decks } from '../../src/catalog/decks/index.ts'
import type { SimulationMessage, SimulationSchedule } from '../../src/game/ai/simulationRun.ts'
import type { DeckDefinition } from '../../src/game/decks/definition.ts'
import type { SimulationCatalog } from './matches/catalog.ts'
import { saveMatch, startLog } from './results/logs.ts'
import { simulateSeries, summarizeMatch } from './matches/series.ts'

export interface DevelopmentSimulationJob {
  schedule: SimulationSchedule
  target: DeckDefinition
  catalog?: SimulationCatalog
}

const port = parentPort!
const { schedule, target, catalog } = workerData as DevelopmentSimulationJob
const opponents = schedule.opponents.map(id => decks.find(deck => deck.id === id))

if (opponents.some(deck => !deck)) throw new Error('Simulation deck no longer exists')

const selected = opponents.filter(deck => deck !== undefined)
const directory = startLog([target, ...selected], schedule, undefined, catalog)
const send = (message: SimulationMessage) => port.postMessage(message)
const stop = new AbortController()

port.on('message', message => {
  if (message === SIMULATION_COMMAND.STOP) stop.abort()
})
send({ type: SIMULATION_MESSAGE.LOG, directory })

const matches = simulateSeries(target, selected, schedule, { catalog, signal: stop.signal })

for await (const { match, actions, targetSlot } of matches) {
  saveMatch(directory, match, actions)
  send({ type: SIMULATION_MESSAGE.MATCH, game: summarizeMatch(match, targetSlot) })
}

send({ type: SIMULATION_MESSAGE.DONE, stopped: stop.signal.aborted })
port.close()
