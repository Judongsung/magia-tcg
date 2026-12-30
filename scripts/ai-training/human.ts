import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TRAINING_SPLIT } from '../../src/constants/ai/learning.ts'
import { BATTLE_PHASE } from '../../src/constants/battle/rules.ts'
import { decisionOwner } from '../../src/game/ai/search.ts'
import { applyBattleAction } from '../../src/game/battle/index.ts'
import { setWorkshopHeroes, workshopHeroes } from '../../src/game/heroes/registry.ts'
import { battleRulesHash, catalogHash, finalHash, type HumanBattle } from '../../src/storage/battle/human.ts'
import { createRunDirectory } from '../ai-simulation/results/logs.ts'
import { HUMAN_BATTLE_ROOT, isHumanBattle } from '../development/humanBattles.node.ts'
import { replaceFile } from '../development/localApi.node.ts'
import { splitForSeed } from './extract.ts'
import { MAX_PER_SOURCE } from './policy/actions.ts'
import { decisionBatch, decisionStats, MANIFEST, POLICY_ROOT } from './policy/decisions.ts'
import { policyColumns, POLICY_VERSION } from './policy/features.ts'

const HOLDOUT_FILE = 'human-holdouts.json'
const START = { FIRST: 'first', SECOND: 'second' } as const
const { TRAIN, VALIDATION, TEST } = TRAINING_SPLIT
type Holdout = typeof VALIDATION | typeof TEST
type Start = typeof START[keyof typeof START]
type Game = Pick<Awaited<ReturnType<typeof replayHumanBattle>>, 'batch' | 'stats'> & {
  seed: number
  hash: string
  start: Start
}

function readHoldouts(file: string) {
  const assigned = new Map<number, Holdout>()
  if (!existsSync(file)) return assigned

  const entries = JSON.parse(readFileSync(file, 'utf8'))
  assert.ok(Array.isArray(entries), 'Invalid human holdout index')
  for (const [seed, split] of entries) {
    assert.ok(splitForSeed(seed) !== TRAIN && !assigned.has(seed), 'Invalid human holdout seed: ' + seed)
    assert.ok(split === VALIDATION || split === TEST, 'Invalid human holdout split: ' + split)
    assigned.set(seed, split)
  }

  return assigned
}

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
  const files = readdirSync(source).filter(file => file !== HOLDOUT_FILE && file.endsWith('.json')).sort()
  const index = join(output, HOLDOUT_FILE)
  const assigned = readHoldouts(index)
  const held = new Map<number, Game[]>()
  const directory = createRunDirectory(output)
  const version = POLICY_VERSION
  const currentHash = await catalogHash()
  const splits = Object.fromEntries(Object.values(TRAINING_SPLIT).map(split => [split, decisionStats()]))
  const starts = Object.fromEntries(Object.values(TRAINING_SPLIT).map(split => [split, { first: 0, second: 0 }]))
  const accepted = new Set<string>()
  const revalidated: string[] = []
  const skipped: { file: string; reason: string }[] = []

  function write(game: Game, split: ReturnType<typeof splitForSeed>) {
    game.batch.write(directory, game.seed, game.hash, split)
    starts[split][game.start]++
    for (const key of Object.keys(game.stats) as (keyof typeof game.stats)[]) splits[split][key] += game.stats[key]
  }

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

    const { seed, startingPlayer } = record.initial
    const start = record.player === startingPlayer ? START.FIRST : START.SECOND
    const game = { ...replay, seed, hash: record.finalHash, start }
    if (splitForSeed(seed) === TRAIN) write(game, TRAIN)
    else {
      const group = held.get(seed) ?? []
      group.push(game)
      held.set(seed, group)
    }
    accepted.add(record.finalHash)
    if (replay.revalidated) revalidated.push(file)
  }

  // The old held-out folds (8 and 9) encode initiative through seed parity.
  // Keep training membership intact and count previously assigned games before adding new seeds.
  for (const [seed, split] of assigned) {
    for (const game of held.get(seed) ?? []) write(game, split)
    held.delete(seed)
  }
  for (const [seed, games] of [...held].sort(([a], [b]) => a - b)) {
    const difference = games.reduce((sum, { start }) => sum + starts[VALIDATION][start] - starts[TEST][start], 0)
    const balance = difference || splits[VALIDATION].games - splits[TEST].games
    const split = balance <= 0 ? VALIDATION : TEST
    assigned.set(seed, split)
    for (const game of games) write(game, split)
  }
  if (held.size) replaceFile(index, JSON.stringify([...assigned]) + '\n')

  const manifest = {
    source, version, columns: policyColumns(version), limit: MAX_PER_SOURCE,
    catalogHash: currentHash, games: accepted.size, splits, starts, revalidated, skipped,
  }
  writeFileSync(join(directory, MANIFEST), JSON.stringify(manifest, null, 2))

  return { directory, manifest }
}

if (import.meta.main) {
  const { directory, manifest } = await extractHumanBattles(process.argv[2] ?? HUMAN_BATTLE_ROOT, POLICY_ROOT)
  console.log(directory, 'accepted', manifest.games, 'skipped', manifest.skipped.length)
  console.table(manifest.splits)
  console.table(manifest.starts)
  if (!manifest.games) process.exitCode = 1
}
