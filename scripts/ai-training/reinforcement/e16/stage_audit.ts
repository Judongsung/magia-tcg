import assert from 'node:assert/strict'
import { appendFileSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TRAINING_SPLIT } from '../../../../src/constants/ai/learning.ts'
import type { BattleAction } from '../../../../src/game/battle/types.ts'
import { replayMatch } from '../../../ai-simulation/matches/match.ts'
import { observeWinningTurn, verifyWitness, type TacticalCase } from '../../../ai-simulation/pattern/tactics.ts'
import type { Model } from '../../model.ts'
import { groupIndices } from '../../policy/actions.ts'
import { continueRollout } from '../../policy/rollout.ts'
import { compileDecision, policyScorer, policyStrategy } from '../../policy/strategy.ts'
import { hash } from '../planGeneration.ts'
import { pilot, replay } from './replay.ts'
import { frozenEncoder, loadHead, loadStrategy } from './score.ts'

const CASES = 'scripts/ai-simulation/pattern/cases'
const EPOCHS = [1, 2, 3]
const [root, base, run] = process.argv.slice(2)
const { games, plan, model } = await pilot(root, base)
const encode = frozenEncoder(model)
const original = policyScorer(model)
const choose = policyStrategy(model)
const zero = loadHead(join(run, 'initial-regions.json'), plan.policy)
const control = (path: string): Model => JSON.parse(readFileSync(path, 'utf8'))
const initial = compileDecision(control(join(run, 'initial-control.json')))
const heads = EPOCHS.map(epoch => {
  const path = join(run, 'regions', 'epoch-' + epoch + '.json')
  const small = control(join(run, 'control', 'epoch-' + epoch + '.json'))

  return { epoch, regions: loadHead(path, plan.policy), control: compileDecision(small),
    regionalAgent: loadStrategy(base, path), smallAgent: policyStrategy(small) }
})
const agents = new Map([['base', choose]])
for (const head of heads) {
  agents.set('regions' + head.epoch, head.regionalAgent)
  agents.set('control' + head.epoch, head.smallAgent)
}
const validation = games.filter(game => game.split === TRAINING_SPLIT.VALIDATION)
const output = join(run, 'validation.jsonl')
const tactics: object[] = []
let decisions = 0
writeFileSync(output, '')

function tactic(id: string, example: TacticalCase) {
  verifyWitness(example)
  const { state } = example
  const side = state.active
  const results = Object.fromEntries(Array.from(agents, ([name, agent]) => {
    const line: { owner: number; move: BattleAction }[] = []
    const end = continueRollout(state, (position, owner) => {
      const move = (owner === side ? agent : choose)(position, owner)
      assert.ok(move)
      line.push({ owner, move })

      return move
    }, state.turn + 1)

    return [name, { won: end.result?.winner === side, line }]
  }))
  tactics.push({ id, side, turn: state.turn, results })
}

for (const game of validation) {
  const id = game.record.hash
  replay(game, (state, owner, candidates, label) => {
    const features = encode(state, owner, candidates)
    const { rows, entities } = features
    const groups = groupIndices(candidates)
    const scores: Record<string, number[]> = { base: features.scores }
    assert.deepEqual(original(state, owner, candidates).scores, scores.base)
    assert.deepEqual(zero(features), scores.base)
    assert.deepEqual(initial(rows, groups, undefined, entities), scores.base)
    for (const head of heads) {
      scores['regions' + head.epoch] = head.regions(features)
      scores['control' + head.epoch] = head.control(rows, groups, undefined, entities)
    }
    const actions = candidates.map(c => c.action)
    const order = hash(JSON.stringify(actions))
    const picks = new Set(Object.values(scores).map(values => values.indexOf(Math.max(...values))))
    const changed = picks.size > 1 ? Object.fromEntries([...picks].map(i => [i, actions[i]])) : undefined
    appendFileSync(output, JSON.stringify({ id, order, step: label[3], target: label[1], scores, changed }) + '\n')
    decisions++
  })
  const winner = game.match.result?.winner
  assert.ok(winner !== null && winner !== undefined)
  replayMatch(game.decks, game.match, game.actions, false, observeWinningTurn(winner, example => tactic(id, example)))
  console.log('checked', tactics.length, decisions)
}
assert.equal(tactics.length, validation.length)
for (const file of readdirSync(CASES).filter(f => f.endsWith('.json')).sort()) {
  tactic('fixed/' + file, JSON.parse(readFileSync(join(CASES, file), 'utf8')))
}
writeFileSync(join(run, 'tactics.json'), JSON.stringify(tactics))
console.log({ decisions, tactics: tactics.length })
