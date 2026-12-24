import assert from 'node:assert/strict'
import test from 'node:test'
import { correction } from '../../scripts/ai-training/reinforcement/preference/policy.ts'
import { difference, informative, pairedStarts, repetitions } from '../../scripts/ai-training/reinforcement/preference/replicates.ts'
import { contenders, distinguishable, sources } from '../../scripts/ai-training/reinforcement/preference/selection.ts'

test('대안 선택은 원래 학습 대진당 한 번만 허용하고 선후공과 내부 분할을 재현한다', () => {
  const fixtures = Array.from({ length: 120 }, (_, i) => ({
    split: i < 100 ? 'train' : (i % 2 ? 'test' : 'validation'), seed: 217 + i,
  }))
  const rows = sources(fixtures)
  assert.deepEqual(rows, sources(fixtures))
  assert.equal(rows.length, 100)
  assert.equal(new Set(rows.map(r => r.fixture.seed)).size, 100)
  assert.deepEqual(new Set(rows.map(r => r.split)), new Set(['train', 'validation']))
  for (const row of rows) {
    assert.equal(row.fixture.split, 'train')
    assert.equal((row.matchId - 1) % 2, row.start)
    assert.equal(fixtures[Math.floor((row.matchId - 1) / 2)], row.fixture)
  }
  assert.throws(() => sources([...fixtures, fixtures[0]]))
})

test('접전에서 같은 카드의 서로 다른 대상·배치는 유지하고 표현이 같은 후보는 건너뛴다', () => {
  const row = { turn: 5, selected: 1, sampled: false, outOfTurn: false }
  const source = { turn: 5, explore: false }
  const scores = [.48, .36, .13, .03]
  const others = contenders(row, scores, source)
  assert.deepEqual(others, [0, 2])
  assert.deepEqual(contenders(row, scores, { ...source, explore: true }), [2, 0])
  assert.equal(distinguishable([[0, 1], [0, 1], [0, 2]], 1, others), 2)
  assert.equal(distinguishable([[1], [1], [1]], 1, others), undefined)
  for (const change of [{ turn: 4 }, { sampled: true }, { outOfTurn: true }]) {
    assert.deepEqual(contenders({ ...row, ...change }, scores, source), [])
  }
  assert.deepEqual(contenders(row, [.9, .1], source), [])
  assert.deepEqual(contenders(row, [.3, .25, .23, .22], source), [])
})

test('모든 후보에 같은 보정을 적용하고 문맥에 따라 순위를 바꿀 수 있다', () => {
  const layer = { mean: [0, 0], inverse: [1, 1], weights: [1, -1] }
  const head = { version: 1, rank: 1, clip: 4, layers: [layer, layer], bias: [0] }
  const score = correction(head)
  const actions = [[1, 0], [0, 0], [0, 1]]
  const base = [-.2, .1, -.2]
  assert.deepEqual(score(base, actions, [0, 0]), base)
  assert.deepEqual(score(base, actions, [1, 0]), [.8, .1, -1.2])
  assert.deepEqual(score(base, actions, [0, 1]), [-1.2, .1, .8])
  assert.deepEqual(score(base, actions.toReversed(), [1, 0]), [-1.2, .1, .8])
  assert.throws(() => score(base, actions, [0]))
  assert.throws(() => correction({ ...head, bias: [NaN] }))
})

test('재검증은 승점이 갈린 학습 국면만 고르고 원래 수와 대안의 승점 방향을 구분한다', () => {
  const a = { winner: 1 }, b = { winner: 0 }, draw = { winner: null }
  const row = { split: 'train', owner: 1, points: -1, result: a, replay: { result: b } }
  assert.equal(informative(row), true)
  assert.equal(informative({ ...row, split: 'validation' }), false)
  assert.equal(informative({ ...row, result: b, points: 0 }), false)
  assert.throws(() => informative({ ...row, points: 1 }))
  assert.equal(difference(0, a, b), 1)
  assert.equal(difference(1, a, draw), -.5)
  assert.equal(difference(1, draw, a), .5)
})

test('같은 반복의 두 수는 동일한 난수를 쓰며 원본과 덱 순서를 보존한다', () => {
  const state = { randomState: 13, players: [{ deck: [2, 1] }, { deck: [4, 3] }] }
  const evidence = { seed: 500, matchId: 4, step: 15, original: 0, alternative: 2, randomState: 17 }
  const root = { state, evidence }
  const snapshot = structuredClone(root)
  const seeds = repetitions(root, 8)
  assert.deepEqual(seeds.slice(0, 4), repetitions(root, 4))
  assert.equal(new Set([13, 17, ...seeds.flatMap(s => [s.battle, s.policy])]).size, 18)
  for (const pair of seeds) {
    const starts = pairedStarts(root, pair)
    assert.deepEqual(starts.map(s => s.evidence.alternative), [0, 2])
    for (const start of starts) {
      assert.deepEqual(start.state, { ...state, randomState: pair.battle })
      assert.equal(start.evidence.randomState, pair.policy)
    }
  }
  assert.deepEqual(root, snapshot)
})
