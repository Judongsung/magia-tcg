import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { FIRST, SIMULATION_STATUS } from '../../../src/constants/aiSimulation.ts'
import type { ArchivedSimulationRun, SimulationGame, SimulationHistoryEntry } from '../../../src/game/ai/simulationRun.ts'
import { readRun, recordedMatches, SIMULATION_LOG_ROOT } from './logs.ts'
import { summarizeMatch } from '../matches/series.ts'
import { targetSlot } from '../matches/seating.ts'

const RUN_ID = /^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2}\.\d{3}Z)-[a-z\d]+$/i

function historyEntry(root: string, id: string): SimulationHistoryEntry | undefined {
  const match = RUN_ID.exec(id)

  if (!match) return

  const directory = join(root, id)
  const { schedule, commit } = readRun(directory)
  const first = Object.values(FIRST).find(value => value === schedule?.first)

  if (!first || typeof schedule.target !== 'string' || !Array.isArray(schedule.opponents) || !Array.isArray(schedule.seeds)) {
    throw new Error(`Invalid schedule in ${directory}`)
  }

  const [, date, hours, minutes, seconds] = match

  return { id, startedAt: `${date}T${hours}:${minutes}:${seconds}`, commit, schedule: { ...schedule, first } }
}

function directories(root: string) {
  try {
    return readdirSync(root, { withFileTypes: true }).filter(entry => entry.isDirectory() && RUN_ID.test(entry.name))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []

    throw error
  }
}

export function listSimulationHistory(reportError: (error: unknown) => void, root = SIMULATION_LOG_ROOT) {
  return directories(root).sort((a, b) => b.name.localeCompare(a.name)).flatMap(({ name }) => {
    try {
      const entry = historyEntry(root, name)

      return entry ? [entry] : []
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') reportError(error)

      return []
    }
  })
}

export async function readSimulationHistory(id: string, root = SIMULATION_LOG_ROOT): Promise<ArchivedSimulationRun | undefined> {
  if (!RUN_ID.test(id) || !directories(root).some(entry => entry.name === id)) return

  const entry = historyEntry(root, id)!
  const directory = join(root, id)
  const { decks } = readRun(directory)
  const target = decks.find(deck => deck.id === entry.schedule.target)
  const games: SimulationGame[] = []

  if (!target) throw new Error(`Missing target deck in ${directory}`)

  for await (const match of recordedMatches(directory)) {
    const left = match.deckIds[0] === target.id
    const right = match.deckIds[1] === target.id

    if (!left && !right) throw new Error(`Missing target deck in match ${match.matchId}`)

    const slot = left && right ? targetSlot(target, target) : left ? 0 : 1

    games.push(summarizeMatch(match, slot))
  }
  const { opponents, seeds, first } = entry.schedule
  const expected = opponents.length * seeds.length * (first === FIRST.BOTH ? 2 : 1)
  const status = games.length === expected ? SIMULATION_STATUS.COMPLETE : SIMULATION_STATUS.PARTIAL

  return { ...entry, directory, games, status }
}
