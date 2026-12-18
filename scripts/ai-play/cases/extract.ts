import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TRAINING_SPLIT } from '../../../src/constants/ai/learning.ts'
import { BATTLE_PHASE, PLAYER_INDICES } from '../../../src/constants/battle/rules.ts'
import { randomIndex, shuffle } from '../../../src/game/battle/random.ts'
import type { BattleState } from '../../../src/game/battle/types.ts'
import { catalogHash } from '../../../src/storage/battle/human.ts'
import { replayMatch, type ReplayObserver } from '../../ai-simulation/matches/match.ts'
import { createRunDirectory, readRun, recordedGames } from '../../ai-simulation/results/logs.ts'
import { observeWinningTurn, verifyWitness } from '../../ai-simulation/pattern/tactics.ts'
import { finishTurn } from '../../ai-training/audit.ts'
import { splitForSeed } from '../../ai-training/extract.ts'
import type { Model } from '../../ai-training/model.ts'
import { POLICY_COLUMNS, POLICY_VERSION } from '../../ai-training/policy/features.ts'
import { policyScorer, policyStrategy } from '../../ai-training/policy/strategy.ts'
import { balanced, GROUP, mixedSelector, MODE, type Candidate } from './select.ts'
import { verifiedNearLethal } from './nearLethal.ts'

const OUTPUT = 'temp/ai-cases'
const DEFAULT_COUNT = 100
const SELECTION_SEED = 1532781
const RESOLUTION = 1_000_000
export const CASE_FILE = 'cases.json'
export type Puzzle = Omit<Candidate, 'priority'> & { state: BattleState }

export async function extractCases(source: string, modelFile: string, requestedMode: string, count = DEFAULT_COUNT, output = OUTPUT) {
  const mode = Object.values(MODE).find(value => value === requestedMode)
  if (!mode) throw new Error('Expected lethal, near-lethal or mixed')
  if (!Number.isSafeInteger(count) || count < 1) throw new Error('Invalid case count')
  const raw = readFileSync(modelFile)
  const model: Model = JSON.parse(raw.toString())
  assert.equal(model.featureVersion, POLICY_VERSION)
  assert.deepEqual(model.columns, POLICY_COLUMNS)
  const choose = policyStrategy(model)
  const rng = { randomState: SELECTION_SEED }
  const random = () => randomIndex(rng, RESOLUTION) / RESOLUTION
  const selector = mixedSelector(policyScorer(model), random)
  const tactical: Candidate[] = []
  const seen = new Set<string>()
  const { decks, catalog } = readRun(source)
  if (catalog) throw new Error('Cases require official decks')
  const byId = new Map(decks.map(deck => [deck.id, deck]))

  async function scan(visitor: (game: string) => ReplayObserver | undefined) {
    for await (const { match, actions } of recordedGames(source)) {
      if (splitForSeed(match.seed) !== TRAINING_SPLIT.TRAIN) continue
      assert.ok(match.stateHash && match.result && !match.error)
      const observe = visitor(match.stateHash)
      if (!observe) continue
      const [a, b] = match.deckIds.map(id => byId.get(id))
      assert.ok(a && b)
      replayMatch([a, b], match, actions, false, observe)
    }
  }

  await scan(game => {
    if (seen.has(game)) return
    seen.add(game)
    if (mode === MODE.NEAR_LETHAL) {
      let found = false

      return (state, entry) => {
        if (found || state.active !== entry.owner || !verifiedNearLethal(state)) return
        found = true
        tactical.push({ game, deck: state.players[entry.owner].deckId, step: entry.step, group: GROUP.NEAR_LETHAL, priority: random() })
      }
    }
    if (mode === MODE.LETHAL) {
      const watchers = PLAYER_INDICES.map(owner => observeWinningTurn(owner, example => {
        verifyWitness(example)
        const { state, firstStep } = example
        if (!finishTurn(state, choose).won) {
          tactical.push({ game, deck: state.players[owner].deckId, step: firstStep, group: GROUP.LETHAL, priority: random() })
        }
      }))

      return (...args) => watchers.forEach(watch => watch(...args))
    }

    return (state, entry, after) => {
      if (state.phase === BATTLE_PHASE.PLAYING && state.active === entry.owner && !state.pendingChoice && !state.pendingSummon) {
        selector.observe({ game, deck: state.players[entry.owner].deckId, step: entry.step }, state, entry.action)
      }
      if (after.result) selector.finishGame()
    }
  })

  const selected = mode === MODE.MIXED ? selector.select(count) : balanced(tactical, count, mode)
  if (!selected.length) throw new Error('No eligible training positions')
  shuffle(rng, selected)
  const wanted = new Map(selected.map(row => [row.game, row]))
  const cases = new Map<string, Puzzle>()
  // Only replay the selected games on the second pass. Never save future actions or a winning line.
  await scan(game => {
    const row = wanted.get(game)
    if (!row) return

    return (before, entry) => {
      if (entry.step !== row.step) return
      assert.equal(entry.owner, before.active)
      cases.set(game, { game, deck: row.deck, step: row.step, group: row.group, state: { ...before, history: [] } })
      wanted.delete(game)
    }
  })
  assert.equal(wanted.size, 0)

  const directory = createRunDirectory(output)
  const batch = {
    catalog: await catalogHash(), model: createHash('sha256').update(raw).digest('hex'), mode, games: seen.size,
    cases: selected.map(row => cases.get(row.game)!),
  }
  writeFileSync(join(directory, CASE_FILE), JSON.stringify(batch))

  return { directory, batch }
}

if (import.meta.main) {
  const [source, model, mode = MODE.MIXED, size] = process.argv.slice(2)
  if (!source || !model) throw new Error('Expected <run> <model.json> [mixed|lethal|near-lethal] [count]')
  const { directory, batch } = await extractCases(source, model, mode, size === undefined ? DEFAULT_COUNT : Number(size))
  console.log(directory, batch.games, 'training games', batch.cases.length, 'cases')
}
