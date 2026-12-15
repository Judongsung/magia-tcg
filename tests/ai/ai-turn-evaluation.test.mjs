import assert from 'node:assert/strict'
import test from 'node:test'
import { DATASETS, extractGame } from '../../scripts/ai-training/extract.ts'
import { comparisonPolicies, CONSERVATIVE, compileResidual, turnPolicies } from '../../scripts/ai-training/inference.ts'
import { simulateMatch, replayMatch } from '../../scripts/ai-simulation/matches/match.ts'
import { decks } from '../../src/catalog/decks/index.ts'
import { evaluatePosition } from '../../src/game/ai/evaluate.ts'
import { planningPosition } from '../../src/game/ai/planning.ts'
import { strategyFor } from '../../src/game/ai/strategy.ts'
import { positionFeatures, positionFeaturesFromView } from '../../src/game/ai/learning/features.ts'
import { turnFeaturesFromView, TURN_FEATURE_NAMES } from '../../src/game/ai/learning/turnFeatures.ts'
import { addUnit, scenario } from '../helpers/scenario.mjs'

function model(dataset) {
  const width = dataset.columns.length

  return {
    ...dataset, modelVersion: 1, calibration: { scale: 0.1, bias: 0.2 },
    mean: Array(width).fill(0), inverseStd: Array(width).fill(1), clip: 8,
    layers: [{ inputs: width, outputs: 1, weights: Array(width).fill(0), bias: [9], activation: 'sigmoid' }],
  }
}

test('턴 종료 특징은 공개 전장과 자신의 패만 집계하고 상대 비공개 정보를 가린다', () => {
  const state = scenario('emp-guard')
  const own = addUnit(state, 0, 'emp-guard', ['taunt', 'shield'])
  const enemy = addUnit(state, 1, 'emp-recruit')
  state.active = 1
  state.players[0].hand[0].handCostReduction = 2
  enemy.concealedCost = 3
  const profile = strategyFor('npc-empire')
  const { view } = planningPosition(state, 0)
  const original = structuredClone(view)
  const x = turnFeaturesFromView(view, 0, profile)
  const value = key => x[TURN_FEATURE_NAMES.indexOf(key)]

  assert.equal(new Set(TURN_FEATURE_NAMES).size, x.length)
  assert.equal(value('own.shields'), 1)
  assert.equal(value('own.tauntHealth'), own.health)
  assert.equal(value('difference.attack'), own.attack - 3)
  assert.equal(value('own.discounts'), 2)
  assert.equal(value('profile.control'), profile.control)
  assert.deepEqual(positionFeaturesFromView(view, 0), positionFeatures(state, 0))
  assert.deepEqual(view, original)
  enemy.attack = 30
  enemy.tags = ['immune']
  state.players[1].hand[0].cardId = 'cult-false-god'
  assert.deepEqual(turnFeaturesFromView(planningPosition(state, 0).view, 0, profile), x)
})

test('완료된 턴을 넘긴 측만 학습하며 기존 점수와 관찰 시점이 일치한다', () => {
  const pair = ['npc-empire', 'npc-principia-automata'].map(id => decks.find(deck => deck.id === id))
  const setup = { matchId: 1, seed: 44, deckIds: pair.map(d => d.id), startingPlayer: 0 }
  const { match, actions } = simulateMatch(pair, setup)
  const { positions } = extractGame({ decks: pair }, match, actions, DATASETS.TURN)
  const byStep = new Map(positions.map(p => [p.step, p]))

  assert.ok(positions.length > 1)
  assert.equal(byStep.size, positions.length)
  assert.equal(positions[0].turn, 2)
  replayMatch(pair, match, actions, false, (before, entry, after) => {
    const p = byStep.get(entry.step)
    if (!p) return
    assert.equal(before.active, p.owner)
    assert.notEqual(after.active, p.owner)
    assert.equal(after.turn, p.turn)
    assert.ok(!after.result && !after.pendingChoice && !after.pendingSummon)
    const { view } = planningPosition(after, p.owner)
    const actor = view.players[p.owner]
    assert.equal(p.heuristic, evaluatePosition(view, p.owner, strategyFor(actor.strategyId ?? actor.deckId)))
  })
})

test('잔차 모델의 척도와 열을 검증하고 보정 한도가 0이면 기본 행동을 유지한다', () => {
  const old = model(DATASETS.ALL)
  const delta = model(DATASETS.TURN)

  assert.throws(() => compileResidual(old), /schema/)
  assert.throws(() => compileResidual({ ...delta, calibration: { scale: 0, bias: 1 } }), /calibration/)
  assert.throws(() => turnPolicies(old, delta, -1), /limit/)
  assert.throws(() => turnPolicies(old, delta, 1, 0), /temperature/)
  assert.deepEqual(Object.keys(comparisonPolicies(old, delta, 2, CONSERVATIVE)), ['baseline', 'bounded', 'residual', 'conservative'])
  const sizes = comparisonPolicies(delta, delta)
  assert.deepEqual(Object.keys(sizes), ['baseline', 'reference', 'challenger'])
  assert.throws(() => comparisonPolicies(delta, old), /Invalid residual candidate/)
  const policies = turnPolicies(old, delta, 0)
  const state = scenario('emp-guard')
  assert.deepEqual(sizes.reference(state, 0), sizes.challenger(state, 0))
  const expected = policies.baseline(state, 0)
  assert.deepEqual(policies.residual(state, 0), expected)
  assert.deepEqual(policies.bounded(state, 0), expected)
})
