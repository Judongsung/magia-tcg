import { competitive, confirmedPairs, selectBranch } from '../../scripts/ai-training/policy/selection.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { scenario, addUnit } from '../helpers/scenario.mjs'
import { policyActions, MAX_PER_SOURCE } from '../../scripts/ai-training/policy/actions.ts'
import { encodeCandidates, POLICY_COLUMNS, POLICY_VERSION } from '../../scripts/ai-training/policy/features.ts'
import { compilePolicy, policyScorer, policyStrategy } from '../../scripts/ai-training/policy/strategy.ts'
import { comparisonPolicies } from '../../scripts/ai-training/inference.ts'
import { legalBattleActions, matchingActionGroup } from '../../src/game/battle/actions.ts'
import { applyBattleAction } from '../../src/game/battle/index.ts'
import { guidedPolicy, GUIDED_LIMIT } from '../../scripts/ai-training/policy/guided.ts'
import { pairedOutcomes } from '../../scripts/ai-training/policy/rollout.ts'

function prefer(feature) {
  const columns = [...POLICY_COLUMNS]
  const inputs = columns.length
  assert.ok(columns.includes(feature))

  return {
    columns, featureVersion: POLICY_VERSION, modelVersion: 1, clip: 8,
    mean: Array(inputs).fill(0), inverseStd: Array(inputs).fill(1),
    layers: [{ inputs, outputs: 1, weights: columns.map(key => Number(key === feature)), bias: [0], activation: 'linear' }],
  }
}

test('정책 모델은 합법 행동 중 점수가 높은 대상을 선택하며 빔 예산과 전장 원본을 변경하지 않는다', () => {
  const state = scenario('emp-guard')
  const mine = addUnit(state, 0, 'emp-guard')
  const foe = addUnit(state, 1, 'emp-recruit')
  const original = structuredClone(state)
  const budget = { used: 0, limit: 0 }
  const policies = comparisonPolicies(prefer('action.end-turn'), prefer('cleanKill'))

  assert.deepEqual(policies.first(state, 0, undefined, budget), { type: 'end-turn' })
  assert.deepEqual(policies.best(state, 0, undefined, budget), { type: 'attack', attackerId: mine.instanceId, target: foe.instanceId })
  assert.equal(policies.best(state, 1), undefined)
  assert.equal(budget.used, 0)
  assert.deepEqual(state, original)
  assert.equal(new Set(POLICY_COLUMNS).size, POLICY_COLUMNS.length)
})

test('정책 입력에는 상대 패, 덱 순서, 정체불명 하수인의 실제 스탯과 시드가 노출되지 않는다', () => {
  const state = scenario('emp-guard')
  addUnit(state, 0, 'emp-recruit')
  const target = addUnit(state, 1, 'emp-guard')
  target.concealedCost = 2
  const encode = () => encodeCandidates(state, 0, policyActions(state, 0).candidates)
  const x = encode()

  state.seed++
  state.randomState++
  state.players[0].deck.reverse()
  state.players[1].hand[0].cardId = 'cult-false-god'
  target.cardId = 'emp-recruit'
  target.attack += 12
  target.health += 10
  assert.deepEqual(encode(), x)
  delete target.concealedCost
  assert.notDeepEqual(encode(), x)
})

test('작은 선택은 엔진과 일치하며 큰 복수 선택은 교사 수를 보지 않고 같은 표본을 추출한다', () => {
  const state = scenario('cult-confession')
  const hand = state.players[0].hand
  hand.push({ cardId: 'cult-special-offering', instanceId: state.nextInstanceId++ })
  const legal = legalBattleActions(state, 0).filter(a => a.type !== 'surrender')
  const small = policyActions(state, 0)

  assert.deepEqual(small.candidates.map(c => c.action), legal)
  for (const [index, action] of legal.entries()) assert.equal(policyActions(state, 0, action).selected, index)
  // Distinguish each copy so this still exercises the per-source sampling limit.
  while (hand.length < 10) hand.push({ cardId: 'emp-guard', instanceId: state.nextInstanceId++, statModifiers: [{ attack: hand.length, health: 0 }] })
  const all = policyActions(state, 0)
  const selected = all.candidates.filter(c => c.action.type === 'cast')
  assert.equal(all.sampled, true)
  assert.equal(selected.length, MAX_PER_SOURCE)
  const offered = new Set(selected.map(c => JSON.stringify(c.action)))
  const omitted = legalBattleActions(state, 0).find(a => a.type === 'cast' && !offered.has(JSON.stringify(a)))
  assert.ok(omitted)
  const result = policyActions(state, 0, omitted)
  assert.equal(result.selected, -1)
  assert.deepEqual(all.candidates, result.candidates)
  const human = policyActions(state, 0, omitted, true)
  assert.equal(human.restored, true)
  assert.equal(result.restored, false)
  assert.deepEqual(human.candidates[human.selected].action, omitted)
  assert.equal(human.candidates.length, all.candidates.length)
  assert.equal(human.candidates.filter((c, i) => JSON.stringify(c) !== JSON.stringify(all.candidates[i])).length, 1)
  const action = policyStrategy(prefer('chosenDiscardReward'))(state, 0)
  assert.ok(matchingActionGroup(state, 0, action))
  assert.equal(action.type, 'cast')
  assert.ok(Object.values(action.choices).includes(hand[1].instanceId))
  assert.doesNotThrow(() => applyBattleAction(state, 0, action))
})

test('정책 모델은 열 순서와 출력층을 확인하고 가치 모델의 출력을 거부한다', () => {
  const model = prefer('hero')
  model.layers[0].activation = 'sigmoid'
  assert.throws(() => compilePolicy(model), /layer/)
  model.columns.reverse()
  assert.throws(() => compilePolicy(model), /schema/)
})

function signals(state, action) {
  const { candidates, selected } = policyActions(state, 0, action)
  assert.ok(selected >= 0)
  const rows = encodeCandidates(state, 0, candidates)

  return Object.fromEntries(POLICY_COLUMNS.map((key, i) => [key, rows[selected * POLICY_COLUMNS.length + i]]))
}

test('고정 영웅 능력과 선택 주문의 대상 및 보정 피해를 구분한다', () => {
  const state = scenario('suwume-drop')
  const [own, enemy] = state.players
  own.heroId = 'hero-serpentia'
  enemy.health = 1
  const power = signals(state, { type: 'hero-power' })
  assert.equal(power.targetsEnemyHero, 1)
  assert.equal(power.heroDamage, 1)
  assert.equal(power.heroKill, 1)
  const target = addUnit(state, 1, 'emp-guard')
  target.health = 2
  enemy.health = 2
  const cast = victim => signals(state, { type: 'cast', instanceId: own.hand[0].instanceId, choices: { victim } })
  assert.equal(cast('hero').heroKill, 0)
  assert.equal(cast(target.instanceId).unitKill, 0)
  state.valueModifiers = [{ owner: 0, modifier: { side: 'friendly', value: 'effectDamage', amount: 1 } }]
  assert.equal(cast('hero').heroKill, 1)
  assert.equal(cast('hero').heroDamage, 2)
  assert.equal(cast(target.instanceId).unitKill, 1)
  assert.equal(cast(target.instanceId).heroKill, 0)
  target.tags.push('shield')
  assert.equal(cast(target.instanceId).unitKill, 0)
})

test('같은 하수인에 대한 두 자세 선택의 강화 수치가 다르게 입력된다', () => {
  const state = scenario('emp-stance-transition')
  const unit = addUnit(state, 0, 'emp-guard')
  const select = mode => signals(state, { type: 'cast', instanceId: state.players[0].hand[0].instanceId,
    choices: { 'emp-stance-transition': mode, stanceTarget: unit.instanceId } })
  const attack = select('attack')
  const defense = select('defense')

  assert.deepEqual([attack.chosenAttackBuff, attack.chosenHealthBuff], [2, 0])
  assert.deepEqual([defense.chosenAttackBuff, defense.chosenHealthBuff], [0, 3])
})

test('정책 후보로 탐색하는 경우 외부 상한과 자체 상한을 모두 지킨다', () => {
  const state = scenario('emp-guard')
  addUnit(state, 0, 'emp-guard')
  addUnit(state, 1, 'emp-guard')
  const choose = guidedPolicy(prefer('hero'))
  for (const limit of [5, 12, 128]) {
    const budget = { limit, used: 2 }
    const action = choose(state, 0, undefined, budget)
    assert.ok(matchingActionGroup(state, 0, action))
    assert.ok(budget.used > 2 && budget.used <= Math.min(limit, 2 + GUIDED_LIMIT))
  }
})

test('후속 대전은 같은 시드의 행동 순서를 바꿔도 대응하는 승점과 원본 전장을 보존한다', () => {
  const state = scenario('suwume-drop')
  state.players[1].health = 1
  state.players[0].health = 1
  const enemy = addUnit(state, 1, 'emp-guard')
  const power = { type: 'cast', instanceId: state.players[0].hand[0].instanceId, choices: { victim: 'hero' } }
  const pass = { type: 'end-turn' }
  const choose = () => ({ type: 'attack', attackerId: enemy.instanceId, target: 'hero' })
  const original = structuredClone(state)
  const seeds = [12, 13, 14, 15]
  assert.deepEqual(pairedOutcomes(state, [power, pass], seeds, choose), seeds.map(() => [1, 0]))
  assert.deepEqual(pairedOutcomes(state, [pass, power], seeds, choose), seeds.map(() => [0, 1]))
  assert.deepEqual(state, original)
})

test('접전 판정은 비공개 적의 실제 스탯을 모르며 극단적인 생명력 차이를 거른다', () => {
  const state = scenario('emp-guard')
  const target = addUnit(state, 1, 'emp-guard')
  for (const player of state.players) player.maxMana = 6
  target.concealedCost = 2
  target.attack = 100
  target.maxHealth = target.health = 100
  const before = structuredClone(state)

  assert.ok(competitive(state))
  assert.deepEqual(state, before)
  delete target.concealedCost
  assert.ok(!competitive(state))
  state.players[1].board.fill(null)
  state.players[1].health = 1
  assert.ok(!competitive(state))
})

test('분기 제안은 같은 배치만으로 갈린 수를 건너뛰고 다른 공격 대상은 보존한다', () => {
  const state = scenario('emp-guard')
  const unit = addUnit(state, 0, 'emp-guard')
  const foe = addUnit(state, 1, 'emp-guard')
  const candidates = policyActions(state, 0).candidates
  const summons = candidates.filter(c => c.action.type === 'summon')
  const attacker = { type: 'attack', attackerId: unit.instanceId }
  const strike = { ...attacker, target: foe.instanceId }
  const score = policyScorer(prefer('hero'))

  assert.equal(selectBranch(state, summons[0].action, policyScorer(prefer('position'))), undefined)
  const selected = selectBranch(state, strike, score)
  assert.ok(selected)
  assert.deepEqual(selected.actions.slice(0, 2), [strike, { ...attacker, target: 'hero' }])
  assert.equal(selected.actions.filter(a => a.type === 'summon').length, 1)
  assert.equal(selected.groups.length, candidates.length)
  assert.deepEqual(selected.indices.map(i => candidates[i].action), selected.actions)
})

test('새 시드에서도 같은 방향으로 앞선 행동 쌍만 보존한다', () => {
  const win = [[1, 0], [1, 1], [0, 0], [0, 0]]
  const loss = win.map(([x, y]) => [y, x])
  const tie = win.map(([x]) => [x, x])
  assert.deepEqual(confirmedPairs(win, win), [[0, 1]])
  assert.deepEqual(confirmedPairs(win, loss), [])
  assert.deepEqual(confirmedPairs(win, tie), [])
  assert.deepEqual(confirmedPairs(tie, win), [])
})
