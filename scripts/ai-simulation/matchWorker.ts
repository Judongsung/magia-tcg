import { parentPort, workerData } from 'node:worker_threads'
import { registerSimulationCatalog, type SimulationCatalog } from './catalog.ts'
import { simulateMatch } from './match.ts'
import type { MatchTask } from './series.ts'

const port = parentPort!

registerSimulationCatalog(workerData as SimulationCatalog | undefined)
port.on('message', ({ pair, setup }: MatchTask) => {
  port.postMessage(simulateMatch(pair, setup))
})
