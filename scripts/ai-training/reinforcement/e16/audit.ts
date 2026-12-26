import assert from 'node:assert/strict'
import { appendFileSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TRAINING_SPLIT } from '../../../../src/constants/ai/learning.ts'
import type { BattleAction, BattleState, PlayerIndex } from '../../../../src/game/battle/types.ts'
import { replayMatch } from '../../../ai-simulation/matches/match.ts'
import { observeWinningTurn, verifyWitness, type TacticalCase } from '../../../ai-simulation/pattern/tactics.ts'
import { policyActions, type Candidate } from '../../policy/actions.ts'
import { continueRollout } from '../../policy/rollout.ts'
import { policyScorer, policyStrategy } from '../../policy/strategy.ts'
import { hash } from '../planGeneration.ts'
import { pilot, replay } from './replay.ts'
import { frozenEncoder, loadHead, loadStrategy } from './score.ts'

const SAMPLES = 145
const HIDDEN = 32
const CASES = 'scripts/ai-simulation/pattern/cases'
const [root, base, run] = process.argv.slice(2)
const { games, plan, model } = await pilot(root, base)
const output = join(run, 'audit.jsonl')
const validationFile = join(run, 'validation.jsonl')
const path = (name: string) => join(run, 'model', name + '.json')
const encode = frozenEncoder(model)
const baseline = policyScorer(model)
const initial = loadHead(path('initial'), plan.policy)
const trained = loadHead(path('epoch-1'), plan.policy)
const choose = policyStrategy(model)
const zero = loadStrategy(base, path('initial'))
const updated = loadStrategy(base, path('epoch-1'))
const results: { id: string; before: boolean; after: boolean }[] = []
const timings: number[] = []
let hidden = 0
writeFileSync(output, '')
writeFileSync(validationFile, '')

function checkHidden(state: BattleState, owner: PlayerIndex, candidates: Candidate[], scores: number[]) {
  const copy = structuredClone({ ...state, history: [] })
  const player = copy.players[owner]
  const other = copy.players[1 - owner]
  if (player.opponentHandRevealed || !other.hand.length || !other.deck.length || state.pendingSummon || state.pendingChoice) return
  const different = other.deck.find(card => card.cardId !== other.hand[0].cardId)
  if (!different) return
  const saved = other.hand[0].cardId
  other.hand[0].cardId = different.cardId
  different.cardId = saved
  other.deck.reverse()
  player.deck.reverse()
  copy.randomState ^= 1
  const alternate = policyActions(copy, owner).candidates
  assert.deepEqual(alternate, candidates)
  assert.deepEqual(trained(encode(copy, owner, alternate)), scores)
  hidden++
}

function compare(id: string, state: BattleState, owner: PlayerIndex, candidates: Candidate[], step: number, sample: boolean) {
  const start = performance.now()
  const features = encode(state, owner, candidates)
  const after = trained(features)
  const elapsed = performance.now() - start
  const order = hash(JSON.stringify(candidates.map(c => c.action)))
  if (!id.startsWith('fixed/')) {
    appendFileSync(validationFile, JSON.stringify({ id, step, order, before: features.scores, after }) + '\n')
  }
  if (!sample) return
  const expected = baseline(state, owner, candidates).scores
  timings.push(elapsed)
  assert.deepEqual(features.scores, expected)
  assert.deepEqual(initial(features), expected)
  if (hidden < HIDDEN && !id.startsWith('fixed/')) checkHidden(state, owner, candidates, after)
  const { rows, entities, actions, context, regions } = features
  appendFileSync(output, JSON.stringify({ id, step, rows: [...rows], entities, order,
    regions: regions.flatMap(r => [...r]), actions: actions.flatMap(r => [...r]), context: [...context], expected, after }) + '\n')
}

function tactic(id: string, example: TacticalCase) {
  verifyWitness(example)
  const { state } = example
  const side = state.active
  const play = (agent: typeof choose) => {
    const line: BattleAction[] = []
    const end = continueRollout(state, (position, owner) => {
      const move = (owner === side ? agent : choose)(position, owner)
      assert.ok(move)
      line.push(move)
      return move
    }, state.turn + 1)
    return { won: end.result?.winner === side, line }
  }
  const before = play(choose)
  assert.deepEqual(play(zero), before)
  results.push({ id, before: before.won, after: play(updated).won })
}

const validation = games.filter(game => game.split === TRAINING_SPLIT.VALIDATION)
const total = validation.reduce((sum, game) => sum + game.record.labels.length, 0)
const positions = new Set(Array.from({ length: SAMPLES }, (_, i) => Math.floor((i + .5) * total / SAMPLES)))
let index = 0
for (const game of validation) {
  replay(game, (state, owner, candidates, label) => {
    compare(game.record.hash, state, owner, candidates, label[3], positions.has(index++))
  })
  const winner = game.match.result?.winner
  if (winner === undefined || winner === null) continue
  replayMatch(game.decks, game.match, game.actions, false, observeWinningTurn(winner, example => {
    tactic(game.record.hash, example)
  }))
}
assert.equal(index, total)
assert.equal(timings.length, SAMPLES)
assert.equal(hidden, HIDDEN)
for (const file of readdirSync(CASES).filter(f => f.endsWith('.json')).sort()) {
  const example: TacticalCase = JSON.parse(readFileSync(join(CASES, file), 'utf8'))
  const { state } = example
  const id = 'fixed/' + file
  compare(id, state, state.active, policyActions(state, state.active).candidates, example.firstStep, true)
  tactic(id, example)
}
const sorted = timings.slice(0, SAMPLES).sort((a, b) => a - b)
const report = { validation: index, samples: SAMPLES, hidden, medianMs: sorted[Math.floor(SAMPLES / 2)], p95Ms: sorted[Math.ceil(SAMPLES * .95) - 1],
  tactics: results, regressions: results.filter(r => r.before && !r.after).map(r => r.id) }
writeFileSync(join(run, 'tactics.json'), JSON.stringify(report))
console.log({ samples: SAMPLES, hidden, cases: results.length, regressions: report.regressions.length })
