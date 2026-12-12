import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { PATTERN, nextStep } from '../../scripts/ai-simulation/pattern/search.ts'
import { TacticalSuite, observeWinningTurn } from '../../scripts/ai-simulation/pattern/tactics.ts'
import { ACTION_STRATEGIES } from '../../src/game/ai/strategies/index.ts'
import { decisionOwner } from '../../src/game/ai/search.ts'
import { applyBattleAction } from '../../src/game/battle/index.ts'
import { addUnit, scenario } from '../helpers/scenario.mjs'

function fixture(name) {
  const path = new URL(`../../scripts/ai-simulation/pattern/cases/${name}.json`, import.meta.url)

  return JSON.parse(readFileSync(path, 'utf8'))
}

test('승리 턴 수집과 회귀 원장 재사용은 다른 승리 수순을 허용하고 홀드아웃을 분리한다', t => {
  const directory = mkdtempSync(join(tmpdir(), 'pattern-tactics-'))
  const log = join(directory, 'training.jsonl')
  const suite = new TacticalSuite('standard', log, true)
  const { state, winningLine, firstStep } = fixture('spell-finish')
  const strong = { FACE_DAMAGE: 8 }
  const observe = observeWinningTurn(state.active, example => suite.add(example, state.seed))
  let position = state

  t.after(() => rmSync(directory, { recursive: true, force: true }))
  for (const [i, action] of winningLine.entries()) {
    const next = applyBattleAction(position, state.active, action)

    observe(position, { owner: state.active, step: firstStep + i, action }, next)
    position = next
  }
  assert.equal(suite.compare(strong, {}, []).tested, 0)

  const alternative = suite.compare({}, strong, [state.seed])
  const failure = suite.compare(strong, {}, [state.seed])

  assert.deepEqual(alternative, { tested: 1, baselineWins: 0, candidateWins: 1, regressions: [] })
  assert.equal(failure.regressions.length, 1)
  assert.deepEqual(suite.compare(strong, {}, [state.seed]), failure)

  const saved = JSON.parse(readFileSync(log, 'utf8'))

  assert.equal(saved.id, failure.regressions[0])
  assert.equal(saved.example.firstStep, firstStep)
  assert.equal(saved.example.state.seed, state.seed)
  assert.notDeepEqual(saved.example.winningLine, winningLine)
  assert.notDeepEqual(saved.missedLine, saved.example.winningLine)

  const later = new TacticalSuite('standard', join(directory, 'later.jsonl'), true)

  later.loadTrainingCases([], log)
  assert.equal(later.compare(strong, {}, []).tested, 2)
  assert.deepEqual(later.compare(strong, {}, []).regressions, failure.regressions)
  const isolated = new TacticalSuite('standard', join(directory, 'isolated.jsonl'), true)

  assert.deepEqual(isolated.loadTrainingCases([state.seed], log), [state.seed])
  assert.equal(isolated.compare(strong, {}, []).tested, 1)

  const holdoutLog = join(directory, 'holdout.jsonl')
  const holdout = new TacticalSuite('standard', holdoutLog, false)

  holdout.add({ state, winningLine, firstStep })
  holdout.compare(strong, {}, [])
  assert.throws(() => later.loadTrainingCases([], holdoutLog), /Only a training tactical log/)
  assert.throws(() => holdout.add({ state: { ...state, seed: 0 }, winningLine: [{ type: 'end-turn' }], firstStep }), /no longer wins/)
})

test('패턴 탐색은 승점이 높은 후보도 기존 승리 턴을 놓치면 채택하지 않는다', () => {
  const row = { delta: 4, better: 4, worse: 0, changed: 8, games: 16 }
  const regression = { ...row, delta: 10, tacticalRegressions: 1 }

  assert.deepEqual(nextStep([regression, row], false, false), { decision: PATTERN.MOVE, index: 1 })
  assert.notEqual(nextStep([regression], false, true).decision, PATTERN.MOVE)
})

test('자기 턴에 상대에게 두 번의 소환 선택권이 넘어가도 같은 국면의 승리로 인정한다', t => {
  const directory = mkdtempSync(join(tmpdir(), 'forced-choice-tactics-'))
  const suite = new TacticalSuite('standard', join(directory, 'cases.jsonl'), true)
  const state = scenario('emp-recruit')
  const blocker = addUnit(state, 1, 'seria-cocoon-sentinel', ['taunt'])
  const actors = []
  const observed = observeWinningTurn(0, example => suite.add(example))
  let position = state

  t.after(() => rmSync(directory, { recursive: true, force: true }))
  state.deferOpponentChoices = true
  state.players[0].hand = []
  state.players[0].mana = 0
  state.players[0].powerUsed = true
  state.players[1].health = 5
  blocker.attack = 0
  blocker.health = 1
  addUnit(state, 0, 'emp-recruit')
  addUnit(state, 0, 'emp-recruit').attack = 5

  while (!position.result && position.turn === state.turn) {
    const actor = decisionOwner(position)
    const action = ACTION_STRATEGIES.standard(position, actor)
    const next = applyBattleAction(position, actor, action)

    actors.push(actor)
    observed(position, { owner: actor, step: actors.length, action }, next)
    position = next
  }
  assert.deepEqual(actors, [0, 1, 1, 0])
  assert.deepEqual(suite.compare({}, {}, []), { tested: 1, baselineWins: 1, candidateWins: 1, regressions: [] })
})
