import assert from 'node:assert/strict'
import test from 'node:test'
import { compileModel, evaluationPolicies } from '../../scripts/ai-training/inference.ts'
import { FEATURE_VERSION } from '../../src/constants/ai/learning.ts'
import { FEATURE_NAMES } from '../../src/game/ai/learning/features.ts'
import { chooseDefaultAction } from '../../src/game/ai/gameplay.ts'
import { addUnit, scenario } from '../helpers/scenario.mjs'

function exampleModel() {
  const width = FEATURE_NAMES.length
  const weights = Array(width * 2).fill(0)

  weights[0] = 2
  weights[width + 1] = -1

  return {
    modelVersion: 1, featureVersion: FEATURE_VERSION, columns: [...FEATURE_NAMES],
    mean: Array(width).fill(1), inverseStd: Array(width).fill(0.5), clip: 3,
    layers: [
      { inputs: width, outputs: 2, activation: 'relu', weights, bias: [-1, 0] },
      { inputs: 2, outputs: 1, activation: 'sigmoid', weights: [2, -3], bias: [1] },
    ],
  }
}

test('국면 평가 모델은 정규화와 범위 제한을 거쳐 출력 뉴런별로 저장한 가중치를 적용한다', () => {
  const score = compileModel(exampleModel())
  const x = new Float32Array(FEATURE_NAMES.length).fill(1)
  x[0] = 101
  x[1] = -3
  const original = x.slice()

  assert.equal(score(x), 2 * 5 - 3 * 2 + 1)
  assert.deepEqual(x, original)
  assert.equal(score(x.fill(1)), 1)
  assert.equal(score(original), 5)
})

test('특징 버전과 순서, 층별 차원, 숫자 범위가 잘못된 모델은 대전 전에 거부한다', () => {
  for (const alter of [
    m => m.featureVersion++, m => m.modelVersion++, m => m.columns.reverse(),
    m => m.layers[0].weights.pop(), m => m.layers[1].inputs++, m => m.layers[1].outputs++,
    m => m.mean[0] = Infinity, m => m.inverseStd[1] = -1, m => m.layers[0].bias[1] = Number.MAX_VALUE,
  ]) {
    const model = exampleModel()
    alter(model)
    assert.throws(() => compileModel(model))
  }
})

test('학습 평가를 쓰는 빔도 영웅 처치와 프리뷰 상한을 유지하고 기본 AI를 변경하지 않는다', () => {
  const policies = evaluationPolicies(exampleModel())
  const state = scenario('emp-guard')
  const attacker = addUnit(state, 0, 'emp-recruit')
  state.players[1].health = 1
  const original = structuredClone(state)

  assert.equal(policies.baseline, chooseDefaultAction)
  for (const policy of Object.values(policies)) {
    const budget = { used: 0, limit: 32 }
    const action = policy(state, 0, undefined, budget)
    assert.equal(action.type, 'attack')
    assert.equal(action.attackerId, attacker.instanceId)
    assert.ok(budget.used <= budget.limit)
    assert.deepEqual(state, original)
  }
})

test('실험 정책은 주입한 모델로 평가하고 실전 정책에는 영향을 주지 않는다', () => {
  const model = exampleModel()
  const state = scenario('emp-guard')
  state.players[0].powerUsed = true
  const original = chooseDefaultAction(state, 0)
  const weights = model.layers[0].weights

  weights.fill(0)
  weights[FEATURE_NAMES.indexOf('own.handSize')] = 10
  model.mean.fill(0)
  const policies = evaluationPolicies(model)

  assert.equal(original.type, 'summon')
  assert.equal(policies.learned(state, 0).type, 'end-turn')
  assert.equal(policies.mixed(state, 0).type, 'end-turn')
  assert.deepEqual(chooseDefaultAction(state, 0), original)
})
