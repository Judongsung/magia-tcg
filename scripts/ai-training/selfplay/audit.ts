import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TRAINING_SPLIT } from '../../../src/constants/ai/learning.ts'
import { BATTLE_PHASE, PLAYER_INDICES } from '../../../src/constants/battle/rules.ts'
import { decisionOwner } from '../../../src/game/ai/search.ts'
import { applyBattleAction, type BattleAction, type BattleState, type PlayerIndex } from '../../../src/game/battle/index.ts'
import { isValidSeed, shuffle } from '../../../src/game/battle/random.ts'
import { createSimulationBattle } from '../../../src/game/battle/setup/setup.ts'
import type { Member } from '../diversity/pool.ts'
import { compile, type Model } from '../model.ts'
import { policyActions } from '../policy/actions.ts'
import { pairedOutcomes } from '../policy/rollout.ts'
import { deriveSeed } from '../policy/seeds.ts'
import { policyScorer, policyStrategy } from '../policy/strategy.ts'
import { decisionRandom, rollout, turnBoundary, valueEncoder, type Outcome } from './turn.ts'

const VALUE_VERSION = 1
const EXTRA_WORLDS = 12
const PROGRESS = 5
const TEST = TRAINING_SPLIT.TEST
interface Branch {
  turn: number; owner: PlayerIndex; seeds: number[]; outcomes: Outcome[][]
  rows: number[]; actions: BattleAction[]; indices: number[]; scores: number[]
}
interface Game {
  seed: number; split: string; deckIds: string[]; startingPlayer: PlayerIndex
  steps: number; explored: number; frozenSide: PlayerIndex | null; winner: PlayerIndex | null; branches: Branch[]
}

const [directory, output, seed] = process.argv.slice(2)
const auditSeed = Number(seed)
if (!directory || !output || !auditSeed || !isValidSeed(auditSeed)) throw new Error('Expected run directory, new output file and audit seed')
const read = (name: string) => readFileSync(join(directory, name), 'utf8')
const meta = JSON.parse(read('manifest.json'))
const report = JSON.parse(read('report.json'))
assert.equal(report.sourceHash, meta.hash)
const pool: Member[] = meta.pool
const decks = new Map(pool.map(({ deck }) => [deck.id, deck]))
const used = new Set<number>()

function checkedModel(text: string, hash: string): Model {
  assert.equal(createHash('sha256').update(text).digest('hex'), hash, 'Checkpoint changed')

  return JSON.parse(text)
}

const actor = checkedModel(readFileSync(meta.path, 'utf8'), meta.hash)
const choose = policyStrategy(actor)
const score = policyScorer(actor)
const encoder = valueEncoder(actor)
const predict = compile(checkedModel(read('value.json'), report.value.sha256), VALUE_VERSION, encoder.columns)
const expected = new Map<string, string[]>()
for (const split of Object.values(TRAINING_SPLIT)) {
  for (const line of read(split + '.jsonl').trim().split('\n')) {
    const game: Game = JSON.parse(line)
    used.add(game.seed)
    for (const branch of game.branches) for (const world of branch.seeds) used.add(world)
  }
}
for (const row of meta.schedule) {
  if (row.split === TEST) for (const side of PLAYER_INDICES) expected.set(row.seed + '/' + side, row.deckIds)
}

// Test games use greedy actions and the same checkpoint on both seats. Their
// first sampling RNG call is the position shuffle after the game ends.
function replay(game: Game) {
  const key = game.seed + '/' + game.startingPlayer
  assert.equal(game.split, TEST)
  assert.deepEqual(game.deckIds, expected.get(key))
  assert.ok(expected.delete(key) && !game.explored && game.frozenSide === null)
  const [left, right] = game.deckIds.map(id => decks.get(id))
  assert.ok(left && right)
  let state = createSimulationBattle([left, right], game.seed, game.startingPlayer)
  const positions: BattleState[] = []
  for (let i = 0; i < game.steps; i++) {
    const mulligan = state.phase === BATTLE_PHASE.MULLIGAN
    const owner = mulligan ? (state.players[0].mulliganDone ? 1 : 0) : decisionOwner(state)
    if (!mulligan && turnBoundary(state) && policyActions(state, owner, undefined, false, actor.featureVersion).candidates.length > 1) positions.push(state)
    const move = choose(state, owner)
    assert.ok(move)
    state = applyBattleAction(state, owner, move)
  }
  assert.equal(state.result?.winner, game.winner)
  shuffle(decisionRandom(game.seed, game.startingPlayer), positions)
  assert.equal(game.branches.length, Math.min(positions.length, meta.settings.positionsPerGame))

  return positions
}

function probability(value: Outcome) {
  return Array.isArray(value) ? 1 / (1 + Math.exp(-predict(Float32Array.from(value)))) : (value + 1) / 2
}

function compare(position: BattleState, branch: Branch) {
  const { actions, indices, outcomes, seeds, turn, owner } = branch
  const { candidates } = policyActions(position, owner, undefined, false, actor.featureVersion)
  const { rows, scores } = score(position, owner, candidates)
  assert.equal(position.turn, turn)
  assert.equal(position.active, owner)
  assert.deepEqual([...rows], branch.rows)
  assert.equal(indices[0], scores.indexOf(Math.max(...scores)))
  assert.deepEqual(JSON.parse(JSON.stringify(indices.map(i => candidates[i].action))), actions)
  assert.deepEqual(rollout(position, actions, seeds, [choose, choose], encoder.features), outcomes)
  // Consecutive xorshift seeds often produce the same first draw. Derive
  // each replicate separately, independent of the order games are processed.
  const fresh = Array.from({ length: EXTRA_WORLDS }, (_, i) => {
    const id = deriveSeed(auditSeed, ...seeds, i)
    assert.ok(id && !used.has(id), 'Overlapping audit seed ' + id)
    used.add(id)

    return id
  })
  const same = pairedOutcomes(position, actions, seeds, choose)
  const independent = pairedOutcomes(position, actions, fresh, choose)
  const resampled = rollout(position, actions, fresh.slice(0, seeds.length), [choose, choose], encoder.features)
  const newEstimates = resampled.map(world => world.map(probability))
  const newTerminal = resampled.map(world => world.map(v => !Array.isArray(v)))
  const predicted = outcomes.map(world => world.map(probability))
  const terminal = outcomes.map(world => world.map(v => !Array.isArray(v)))
  for (const [i, world] of terminal.entries()) {
    world.forEach((done, j) => { if (done) assert.equal(predicted[i][j], same[i][j]) })
  }

  return { turn, owner, actions, seeds, fresh, predicted, terminal, same, independent, newEstimates, newTerminal }
}

writeFileSync(output, '', { flag: 'wx' })
let completed = 0
for (const line of read(TEST + '.jsonl').trim().split('\n')) {
  const game: Game = JSON.parse(line)
  const positions = replay(game)
  const branches = game.branches.map((branch, i) => compare(positions[i], branch))
  appendFileSync(output, JSON.stringify({ seed: game.seed, starter: game.startingPlayer, decks: game.deckIds, branches }) + '\n')
  if (++completed % PROGRESS === 0) console.log('Audited games', completed)
}
assert.equal(expected.size, 0)
