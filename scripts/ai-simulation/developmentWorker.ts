import { setImmediate } from 'node:timers/promises'
import { parentPort, workerData } from 'node:worker_threads'
import { SIMULATION_COMMAND, SIMULATION_MESSAGE } from '../../src/constants/aiSimulation.ts'
import { decks } from '../../src/data/decks/index.ts'
import type { SimulationMessage, SimulationSchedule } from '../../src/game/ai/simulationRun.ts'
import type { DeckDefinition } from '../../src/game/decks/definition.ts'
import { registerSimulationCatalog, type SimulationCatalog } from './catalog.ts'
import { saveMatch, startLog } from './logs.ts'
import { simulateSeries, summarizeMatch } from './series.ts'

export interface DevelopmentSimulationJob {
  schedule: SimulationSchedule
  target: DeckDefinition
  catalog?: SimulationCatalog
}

const port = parentPort!
const { schedule, target, catalog } = workerData as DevelopmentSimulationJob
const opponents = schedule.opponents.map(id => decks.find(deck => deck.id === id))

if (opponents.some(deck => !deck)) throw new Error('Simulation deck no longer exists')

registerSimulationCatalog(catalog)

const selected = opponents.filter(deck => deck !== undefined)
const directory = startLog([target, ...selected], schedule, undefined, catalog)
const send = (message: SimulationMessage) => port.postMessage(message)
let stopped = false

port.on('message', message => {
  if (message === SIMULATION_COMMAND.STOP) stopped = true
})
send({ type: SIMULATION_MESSAGE.LOG, directory })

const matches = simulateSeries(target, selected, schedule)

while (!stopped) {
  const next = matches.next()

  if (next.done) break

  const { match, actions, targetSlot } = next.value

  saveMatch(directory, match, actions)
  send({ type: SIMULATION_MESSAGE.MATCH, game: summarizeMatch(match, targetSlot) })
  await setImmediate()
}

send({ type: SIMULATION_MESSAGE.DONE, stopped })
port.close()
