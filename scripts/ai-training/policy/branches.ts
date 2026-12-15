import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TRAINING_SPLIT } from '../../../src/constants/ai/learning.ts'
import { BATTLE_PHASE } from '../../../src/constants/battle/rules.ts'
import { chooseDefaultAction, decisionBudget } from '../../../src/game/ai/gameplay.ts'
import { randomIndex, shuffle } from '../../../src/game/battle/random.ts'
import type { BattleAction, BattleState } from '../../../src/game/battle/types.ts'
import { replayMatch } from '../../ai-simulation/matches/match.ts'
import { createRunDirectory, readRun, recordedGames } from '../../ai-simulation/results/logs.ts'
import { splitForSeed } from '../extract.ts'
import { policyActions } from './actions.ts'
import { policyScorer, policyStrategy } from './strategy.ts'
import { pairedOutcomes, PAIRED_SEEDS } from './rollout.ts'

const POSITIONS = 160
const CROSS_CHECKS = 8
const BRANCH_SEED = 168099241
const SEED_RANGE = 2 ** 32
const ROOT = 'temp/ai-policy'
const MANIFEST = 'manifest.json'
const [dataset, path] = process.argv.slice(2)
if (!dataset || !path) throw new Error('Usage: npm run ai:policy:rollout -- <policy dataset> <model>')
const manifest = JSON.parse(readFileSync(join(dataset, MANIFEST), 'utf8'))
const data = readFileSync(path, 'utf8')
const model = JSON.parse(data)
const score = policyScorer(model)
const policy = policyStrategy(model)
assert.deepEqual(model.columns, manifest.columns)
assert.equal(model.featureVersion, manifest.version)
const trainHashes = new Set<string>(readFileSync(join(dataset, TRAINING_SPLIT.TRAIN + '.jsonl'), 'utf8').trim().split('\n')
  .map(line => JSON.parse(line).hash))
const { sources }: { sources: { directory: string }[] } = JSON.parse(readFileSync(join(manifest.source, MANIFEST), 'utf8'))
const output = createRunDirectory(ROOT)
const rng = { randomState: BRANCH_SEED }
const samples = join(output, 'branches.jsonl')
console.log(output)
shuffle(rng, sources)
const seen = new Set<number>()
const width = model.columns.length

function options(state: BattleState, recorded: BattleAction) {
  const owner = state.active
  const { candidates, selected } = policyActions(state, owner, recorded)
  if (selected < 0 || candidates.length < 2) return
  const { rows, scores } = score(state, owner, candidates)
  const chosen = scores.indexOf(Math.max(...scores))
  const row = (i: number) => rows.subarray(i * width, (i + 1) * width)
  const same = (a: number, b: number) => row(a).every((v, i) => v === rows[b * width + i])
  if (same(chosen, selected)) return

  const indices = [selected, chosen]
  const alternative = scores.map((_, i) => i).sort((a, b) => scores[b] - scores[a])
    .find(i => indices.every(j => !same(i, j)))
  if (alternative !== undefined) indices.push(alternative)

  return { actions: indices.map(i => candidates[i].action), features: indices.map(i => [...row(i)]) }
}

// One disagreement per training game. Rotate through matchups before taking another game.
const games = sources.map(({ directory }) => ({ directory, iterator: recordedGames(directory), run: readRun(directory) }))
let count = 0

try {
  while (count < POSITIONS && games.length) {
    const game = games.shift()!
    const { value, done } = await game.iterator.next()
    if (done) continue
    games.push(game)
    const { match, actions } = value
    if (splitForSeed(match.seed) !== TRAINING_SPLIT.TRAIN || seen.has(match.seed)) continue
    assert.ok(match.stateHash && trainHashes.has(match.stateHash))
    const [left, right] = match.deckIds.map(id => game.run.decks.find(deck => deck.id === id))
    assert.ok(left && right)
    const choices: { state: BattleState; step: number; action: BattleAction }[] = []
    replayMatch([left, right], match, actions, false, (state, entry) => {
      if (state.phase === BATTLE_PHASE.PLAYING && entry.owner === state.active && !state.pendingChoice && !state.pendingSummon) {
        choices.push({ state, step: entry.step, action: entry.action })
      }
    })
    shuffle(rng, choices)
    for (const { state, step, action } of choices) {
      const branch = options(state, action)
      if (!branch) continue
      const seeds = Array.from({ length: PAIRED_SEEDS }, () => randomIndex(rng, SEED_RANGE))
      const outcomes = pairedOutcomes(state, branch.actions, seeds, policy)
      const cross = count < CROSS_CHECKS ? pairedOutcomes(state, branch.actions, seeds, (s, side) =>
        chooseDefaultAction(s, side, undefined, decisionBudget((side ? right : left).difficulty))) : undefined
      appendFileSync(samples, JSON.stringify({ game: match.stateHash, seed: match.seed, step, owner: state.active,
        decks: match.deckIds, ...branch, seeds, outcomes, cross }) + '\n')
      seen.add(match.seed)
      count++
      break
    }
  }
} finally {
  for (const game of games) await game.iterator.return(undefined)
}
assert.equal(count, POSITIONS)
writeFileSync(join(output, MANIFEST), JSON.stringify({ dataset, model: path, sha256: createHash('sha256').update(data).digest('hex'),
  count, pairedSeeds: PAIRED_SEEDS, crossChecks: CROSS_CHECKS, seed: BRANCH_SEED }, null, 2))
console.log('Paired decisions', count)
