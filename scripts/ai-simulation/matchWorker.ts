import { parentPort, workerData } from 'node:worker_threads'
import { registerSimulationHero, type SimulationCatalog } from './catalog.ts'
import { simulateMatch } from './match.ts'
import type { MatchTask } from './series.ts'

const port = parentPort!

const catalog = workerData as SimulationCatalog | undefined

registerSimulationHero(catalog)
port.on('message', ({ pair, setup }: MatchTask) => {
  port.postMessage(simulateMatch(pair, { ...setup, customCards: catalog?.cards }))
})
