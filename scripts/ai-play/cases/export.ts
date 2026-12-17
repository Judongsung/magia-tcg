import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TRAINING_SPLIT } from '../../../src/constants/ai/learning.ts'
import { createRunDirectory } from '../../ai-simulation/results/logs.ts'
import { MAX_PER_SOURCE } from '../../ai-training/policy/actions.ts'
import { decisionBatch, decisionStats, MANIFEST } from '../../ai-training/policy/decisions.ts'
import { ENTITY_COLUMNS, entityInputs } from '../../ai-training/policy/entities.ts'
import { POLICY_COLUMNS, POLICY_VERSION } from '../../ai-training/policy/features.ts'
import { loadCases, replayAnswer } from './session.ts'

const SOURCE = 'llm-lethal'
const DATASETS = 'datasets'
const ENTITIES = 'entities'

// A legal first move alone does not establish a win. Only export full, reproducible winning turns.
export async function exportWins(folder: string) {
  const { cases, progress } = await loadCases(folder)
  const directory = createRunDirectory(join(folder, DATASETS))
  const entities = join(directory, ENTITIES)
  mkdirSync(entities)
  const stats = decisionStats()
  const accepted: number[] = []
  for (const [i, answer] of progress.answers.entries()) {
    if (answer.skipped) continue
    const start = cases[i].state
    const end = replayAnswer(start, answer.inputs)
    // replayAnswer rejects any input on a later turn. End-turn itself can win during automatic upkeep.
    if (end.result?.winner !== start.active) continue

    const batch = decisionBatch(stats, POLICY_VERSION, { retainRecorded: true })
    const tokens: string[] = []
    let step = answer.step
    replayAnswer(start, answer.inputs, (state, input) => {
      const entry = { ...input, step: step++ }
      if (input.owner !== start.active) return
      const candidates = batch.add(state, entry)
      if (candidates) tokens.push(JSON.stringify(entityInputs(state, input.owner, candidates).entities))
    })
    assert.equal(stats.missing, 0)
    if (!batch.labels.length) continue
    batch.write(directory, start.seed, answer.game)
    appendFileSync(join(entities, TRAINING_SPLIT.TRAIN + '.jsonl'), tokens.join('\n') + '\n')
    accepted.push(i + 1)
  }
  const manifest = {
    source: SOURCE, cases: progress.digest, accepted, version: POLICY_VERSION, columns: POLICY_COLUMNS,
    limit: MAX_PER_SOURCE, splits: { [TRAINING_SPLIT.TRAIN]: stats },
  }
  writeFileSync(join(directory, MANIFEST), JSON.stringify(manifest, null, 2))
  writeFileSync(join(entities, MANIFEST), JSON.stringify({ columns: ENTITY_COLUMNS }))

  return { directory, stats, accepted }
}

if (import.meta.main) {
  const { directory, stats } = await exportWins(process.argv[2])
  console.log(directory, stats)
  if (!stats.games) process.exitCode = 1
}
