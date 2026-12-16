import assert from 'node:assert/strict'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TRAINING_SPLIT } from '../../src/constants/ai/learning.ts'
import { BATTLE_PHASE } from '../../src/constants/battle/rules.ts'
import { decisionOwner } from '../../src/game/ai/search.ts'
import { applyBattleAction } from '../../src/game/battle/index.ts'
import { setWorkshopHeroes, workshopHeroes } from '../../src/game/heroes/registry.ts'
import { battleRulesHash, catalogHash, finalHash, type HumanBattle } from '../../src/storage/battle/human.ts'
import { createRunDirectory } from '../ai-simulation/results/logs.ts'
import { HUMAN_BATTLE_ROOT, isHumanBattle } from '../development/humanBattles.node.ts'
import { splitForSeed } from './extract.ts'
import { MAX_PER_SOURCE } from './policy/actions.ts'
import { decisionBatch, decisionStats, MANIFEST, POLICY_ROOT } from './policy/decisions.ts'
import { policyColumns, POLICY_VERSION } from './policy/features.ts'

export async function replayHumanBattle(record: HumanBattle, currentHash: string) {
  assert.ok(isHumanBattle(record), 'Invalid battle recording')
  const previous = workshopHeroes()
  const stats = decisionStats()
  const batch = decisionBatch(stats, POLICY_VERSION, { retainRecorded: true })
  let state = record.initial

  setWorkshopHeroes(record.customHeroes)
  try {
    for (const [index, input] of record.inputs.entries()) {
      const { owner, turn, action } = input
      const step = index + 1
      assert.ok(!state.result && turn === state.turn, 'Unexpected turn at step ' + step)
      if (state.phase === BATTLE_PHASE.PLAYING) {
        assert.equal(owner, decisionOwner(state), 'Unexpected owner at step ' + step)
        if (owner === record.player) batch.add(state, { ...input, step })
      }
      state = applyBattleAction(state, owner, action)
    }
    assert.deepEqual(state.result, record.result, 'Result mismatch')
    assert.equal(await battleRulesHash(record.initial, state), record.battleRulesHash, 'Battle rules changed')
    assert.equal(await finalHash(state), record.finalHash, 'Final state mismatch')
  } finally {
    setWorkshopHeroes(previous)
  }

  return { batch, stats, revalidated: record.catalogHash !== currentHash }
}

export async function extractHumanBattles(source: string, output: string) {
  const files = readdirSync(source).filter(file => file.endsWith('.json')).sort()
  const directory = createRunDirectory(output)
  const version = POLICY_VERSION
  const currentHash = await catalogHash()
  const splits = Object.fromEntries(Object.values(TRAINING_SPLIT).map(split => [split, decisionStats()]))
  const accepted = new Set<string>()
  const revalidated: string[] = []
  const skipped: { file: string; reason: string }[] = []

  for (const file of files) {
    let record: HumanBattle
    let replay
    try {
      record = JSON.parse(readFileSync(join(source, file), 'utf8'))
      replay = await replayHumanBattle(record, currentHash)
      assert.ok(replay.batch.labels.length, 'No human decisions')
      assert.ok(!accepted.has(record.finalHash), 'Duplicate battle')
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      skipped.push({ file, reason })
      console.error(file, reason)
      continue
    }

    const seed = record.initial.seed
    replay.batch.write(directory, seed, record.finalHash)
    const totals = splits[splitForSeed(seed)]
    for (const key of Object.keys(replay.stats) as (keyof typeof totals)[]) totals[key] += replay.stats[key]
    accepted.add(record.finalHash)
    if (replay.revalidated) revalidated.push(file)
  }

  const manifest = {
    source, version, columns: policyColumns(version), limit: MAX_PER_SOURCE,
    catalogHash: currentHash, games: accepted.size, splits, revalidated, skipped,
  }
  writeFileSync(join(directory, MANIFEST), JSON.stringify(manifest, null, 2))

  return { directory, manifest }
}

if (import.meta.main) {
  const { directory, manifest } = await extractHumanBattles(process.argv[2] ?? HUMAN_BATTLE_ROOT, POLICY_ROOT)
  console.log(directory, 'accepted', manifest.games, 'skipped', manifest.skipped.length)
  console.table(manifest.splits)
  if (!manifest.games) process.exitCode = 1
}
