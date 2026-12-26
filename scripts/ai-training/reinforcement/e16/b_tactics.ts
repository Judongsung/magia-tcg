import assert from 'node:assert/strict'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TRAINING_SPLIT } from '../../../../src/constants/ai/learning.ts'
import type { BattleAction } from '../../../../src/game/battle/types.ts'
import { replayMatch } from '../../../ai-simulation/matches/match.ts'
import { observeWinningTurn, verifyWitness, type TacticalCase } from '../../../ai-simulation/pattern/tactics.ts'
import { continueRollout } from '../../policy/rollout.ts'
import { policyStrategy } from '../../policy/strategy.ts'
import { pilot } from './replay.ts'
import { loadStrategy } from './score.ts'

const CASES = 'scripts/ai-simulation/pattern/cases'
const [root, base, stage, run] = process.argv.slice(2)
const { games, model } = await pilot(root, base)
const prior = JSON.parse(readFileSync(join(stage, 'tactics.json'), 'utf8'))
const choose = policyStrategy(model)
const a = loadStrategy(base, join(stage, 'regions/epoch-1.json'))
const b = loadStrategy(base, join(run, 'model/epoch-1.json'))
const results: object[] = []

function check(id: string, example: TacticalCase) {
  verifyWitness(example)
  const { state } = example
  const side = state.active
  function play(agent: typeof choose) {
    const line: { owner: number; move: BattleAction }[] = []
    const end = continueRollout(state, (position, owner) => {
      const move = (owner === side ? agent : choose)(position, owner)
      assert.ok(move)
      line.push({ owner, move })

      return move
    }, state.turn + 1)

    return { won: end.result?.winner === side, line }
  }
  const before = play(a), after = play(b)
  const previous = prior[results.length]
  assert.equal(previous.id, id)
  assert.deepEqual(JSON.parse(JSON.stringify(before)), previous.results.regions1)
  results.push({ id, turn: state.turn, side, before, after, missed: before.won && !after.won,
    changed: JSON.stringify(before.line) !== JSON.stringify(after.line) })
}

for (const game of games.filter(g => g.split === TRAINING_SPLIT.VALIDATION)) {
  const winner = game.match.result?.winner
  assert.ok(winner !== null && winner !== undefined)
  replayMatch(game.decks, game.match, game.actions, false, observeWinningTurn(winner, example => {
    check(game.record.hash, example)
  }))
}
for (const file of readdirSync(CASES).filter(f => f.endsWith('.json')).sort()) {
  check('fixed/' + file, JSON.parse(readFileSync(join(CASES, file), 'utf8')))
}
assert.equal(results.length, prior.length)
writeFileSync(join(run, 'tactics.json'), JSON.stringify(results), { flag: 'wx' })
console.log(results.length)
