import { execFileSync } from 'node:child_process'
import { appendFileSync, createReadStream, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { AI_SETTINGS, MULLIGAN_SCORE } from '../../../src/constants/battle/ai.ts'
import { BEAM_POLICIES, type BeamPolicy } from '../../../src/game/ai/strategies/beam/policies.ts'
import { strategyFor } from '../../../src/game/ai/strategy.ts'
import type { SimulationSchedule } from '../../../src/game/ai/simulationRun.ts'
import type { DeckDefinition } from '../../../src/game/decks/definition.ts'
import { registerSimulationHero, type SimulationCatalog } from '../matches/catalog.ts'
import { MAX_ACTIONS, replayMatch, type ActionRecord, type MatchRecord, type ReplayObserver } from '../matches/match.ts'

export const SIMULATION_LOG_ROOT = 'temp/ai-simulations'
const LOG_VERSION = 1
const FILE = { RUN: 'run.json', MATCHES: 'matches.jsonl', ACTIONS: 'actions.jsonl' } as const

type Schedule = Omit<SimulationSchedule, 'first'> & { first: string }

export function readRun(directory: string) {
  const manifest = JSON.parse(readFileSync(join(directory, FILE.RUN), 'utf8'))

  if (manifest.version !== LOG_VERSION) throw new Error(`Unsupported run format: ${manifest.version}`)

  return manifest as { version: number; commit: string; changes?: string; decks: DeckDefinition[]; schedule: Schedule; catalog?: SimulationCatalog }
}

export function createRunDirectory(parent = SIMULATION_LOG_ROOT) {
  mkdirSync(parent, { recursive: true })

  return mkdtempSync(join(parent, new Date().toISOString().replaceAll(':', '-') + '-'))
}

export function startLog(selectedDecks: DeckDefinition[], schedule: Schedule, parent?: string, catalog?: SimulationCatalog) {
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
  const changes = execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trimEnd()
  const strategies = Object.fromEntries(selectedDecks.map(deck => [deck.id, strategyFor(deck.strategyId ?? deck.id)]))
  const beamPolicies = Object.fromEntries(Object.entries(BEAM_POLICIES).map(([id, policy]: [string, BeamPolicy]) =>
    [id, { groupedFollowups: policy.followups.grouped, diverseSampling: policy.sampler.diverse,
      publicReply: Boolean(policy.reply), handUnlock: Boolean(policy.unlock) }]))
  const manifest = { beamPolicies, version: LOG_VERSION, commit, changes, ai: AI_SETTINGS, mulligan: MULLIGAN_SCORE,
    strategies, decks: selectedDecks, schedule, catalog, maxActions: MAX_ACTIONS }

  const directory = createRunDirectory(parent)

  writeFileSync(join(directory, FILE.RUN), JSON.stringify(manifest, null, 2) + '\n')
  writeFileSync(join(directory, FILE.ACTIONS), '')
  writeFileSync(join(directory, FILE.MATCHES), '')

  return directory
}

export function saveMatch(directory: string, match: MatchRecord, actions: ActionRecord[]) {
  // The summary is written last so each completed row points to a complete action sequence.
  if (actions.length) appendFileSync(join(directory, FILE.ACTIONS), actions.map(row => JSON.stringify(row)).join('\n') + '\n')
  appendFileSync(join(directory, FILE.MATCHES), JSON.stringify(match) + '\n')
}

async function* jsonLines<T>(path: string): AsyncGenerator<T> {
  const stream = createReadStream(path, { encoding: 'utf8' })
  const lines = createInterface({ input: stream, crlfDelay: Infinity })

  try {
    for await (const line of lines) yield JSON.parse(line) as T
  } finally {
    lines.close()
    stream.destroy()
  }
}

export function recordedMatches(directory: string) {
  return jsonLines<MatchRecord>(join(directory, FILE.MATCHES))
}

// saveMatch appends a complete block of actions before each match summary.
export async function* recordedGames(directory: string) {
  const stream = jsonLines<ActionRecord>(join(directory, FILE.ACTIONS))

  try {
    for await (const match of recordedMatches(directory)) {
      const actions: ActionRecord[] = []
      if (!Number.isSafeInteger(match.actionCount) || match.actionCount < 0 || match.actionCount > MAX_ACTIONS) {
        throw new Error(`Invalid action count for match ${match.matchId}`)
      }
      while (actions.length < match.actionCount) {
        const row = await stream.next()
        if (row.done || row.value.matchId !== match.matchId) throw new Error(`Incomplete action block for match ${match.matchId}`)
        actions.push(row.value)
      }

      yield { match, actions }
    }
    const extra = await stream.next()
    if (!extra.done) throw new Error(`Actions without a summary for match ${extra.value.matchId}`)
  } finally {
    await stream.return(undefined)
  }
}

export async function verifyLog(directory: string, matchId: number, compareAi: boolean, observe?: ReplayObserver) {
  const manifest = readRun(directory)

  for await (const match of jsonLines<MatchRecord>(join(directory, FILE.MATCHES))) {
    if (match.matchId !== matchId) continue

    const [left, right] = match.deckIds.map(id => manifest.decks.find(deck => deck.id === id))
    const actions: ActionRecord[] = []

    if (!left || !right) throw new Error('Missing deck snapshot in run.json')
    if (match.actionCount) {
      for await (const row of jsonLines<ActionRecord>(join(directory, FILE.ACTIONS))) {
        if (row.matchId === matchId) actions.push(row)
        if (actions.length === match.actionCount) break
      }
    }
    const removeHero = registerSimulationHero(manifest.catalog)

    try {
      replayMatch([left, right], match, actions, compareAi, observe, manifest.catalog?.cards)
    } finally {
      removeHero?.()
    }

    return match
  }

  throw new Error(`Match ${matchId} not found in ${directory}`)
}
