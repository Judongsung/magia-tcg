import { appendFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { FEATURE_VERSION, TRAINING_FOLDS, TRAINING_SPLIT } from '../../src/constants/ai/learning.ts'
import { FEATURE_NAMES } from '../../src/game/ai/learning/features.ts'
import { registerSimulationHero } from '../ai-simulation/matches/catalog.ts'
import { createRunDirectory, readRun, recordedGames } from '../ai-simulation/results/logs.ts'
import { extractGame, splitForSeed } from './extract.ts'

const OUTPUT_ROOT = 'temp/ai-training'
const MANIFEST = 'manifest.json'
const REJECTED = 'rejected.jsonl'

function message(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

export async function buildDataset(directories: string[] | AsyncIterable<string>, parent = OUTPUT_ROOT) {
  if (Array.isArray(directories) && !directories.length) throw new Error('Provide at least one simulation directory')
  const output = createRunDirectory(parent)
  const seen = new Set<string>()
  const splits = Object.fromEntries(Object.values(TRAINING_SPLIT).map(split => [split, { games: 0, rows: 0 }]))
  const sources: { directory: string; commit: string; changes?: string }[] = []
  let rejected = 0
  let duplicates = 0

  for await (const directory of directories) {
    const run = readRun(directory)
    const source = sources.length
    sources.push({ directory, commit: run.commit, changes: run.changes })
    const removeHero = registerSimulationHero(run.catalog)

    try {
      for await (const { match, actions } of recordedGames(directory)) {
        const { matchId, seed } = match
        let game: ReturnType<typeof extractGame>
        let split: ReturnType<typeof splitForSeed>

        try {
          split = splitForSeed(seed)
          game = extractGame(run, match, actions)
        } catch (error) {
          appendFileSync(join(output, REJECTED), JSON.stringify({ directory, matchId, reason: message(error) }) + '\n')
          rejected++
          continue
        }

        const { positions, stateHash } = game
        if (seen.has(stateHash)) {
          duplicates++
          continue
        }
        seen.add(stateHash)
        const weight = 1 / positions.length
        const lines = positions.map(position => JSON.stringify({ source, matchId, seed, weight, ...position }))

        appendFileSync(join(output, split + '.jsonl'), lines.join('\n') + '\n')
        splits[split].games++
        splits[split].rows += positions.length
      }
    } catch (error) {
      throw new Error(`Failed to extract ${directory}: ${message(error)}`, { cause: error })
    } finally {
      removeHero?.()
    }
  }

  const report = {
    featureVersion: FEATURE_VERSION, columns: FEATURE_NAMES, dimension: FEATURE_NAMES.length,
    sources, folds: TRAINING_FOLDS, splits, games: seen.size, duplicates, rejected,
  }

  // A dataset is ready for training only when it has a final manifest.
  if (rejected || !seen.size) {
    throw new Error(`Incomplete dataset in ${output}: ${seen.size} verified, ${rejected} rejected`)
  }
  writeFileSync(join(output, MANIFEST), JSON.stringify(report, null, 2) + '\n')

  return { output, report }
}
