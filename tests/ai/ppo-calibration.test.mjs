import assert from 'node:assert/strict'
import test from 'node:test'
import { sampleAction, trainedEntities } from '../../scripts/ai-training/reinforcement/sampling.ts'
import { creditResult } from '../../scripts/ai-training/reinforcement/trajectory.ts'
import { decisionRandom } from '../../scripts/ai-training/selfplay/turn.ts'
import { pairedTraining, valueSchedule } from '../../scripts/ai-training/reinforcement/valueSchedule.ts'
import { splitForSeed } from '../../scripts/ai-training/extract.ts'
import { criticSchedule, OPPONENT, policySchedule } from '../../scripts/ai-training/reinforcement/policySchedule.ts'

test('가치 재학습 검증과 시험은 훈련 대진을 제외하고 네 상대에 새 시드를 사용한다', () => {
  const fixtures = criticSchedule(22, [], 17)
  const key = ({ a, b }) => [a, b].sort().join('/')
  const training = Array.from({ length: 20 }, (_, i) => policySchedule(22, [], i + 1, true)).flat()
  const trained = new Set(training.map(key))
  const used = new Set([...training, ...valueSchedule(22, []), ...valueSchedule(22, [], 0, true)].map(f => f.seed))
  assert.deepEqual(fixtures, criticSchedule(22, [], 17))
  assert.equal(fixtures.filter(f => f.split === 'validation').length, 64)
  assert.equal(fixtures.filter(f => f.split === 'test').length, 256)
  for (const f of fixtures) {
    assert.equal(splitForSeed(f.seed), f.split)
    assert.ok(!trained.has(key(f)) && !used.has(f.seed))
    used.add(f.seed)
  }
  for (const rows of Object.values(Object.groupBy(fixtures, key))) {
    assert.deepEqual(rows.map(f => f.opponent), Object.values(OPPONENT))
    assert.equal(new Set(rows.map(f => f.split)).size, 1)
    assert.equal(new Set(rows.map(f => f.owner)).size, 1)
  }
  assert.ok(!criticSchedule(22, [fixtures[0].seed], 17).some(f => f.seed === fixtures[0].seed))
  const reversed = criticSchedule(22, [], 17, true)
  const test = fixtures.filter(f => f.split === 'test')
  assert.equal(reversed.length, test.length)
  for (const [index, f] of reversed.entries()) {
    assert.deepEqual(f, { ...test[index], seed: f.seed, owner: 1 - test[index].owner })
    assert.equal(splitForSeed(f.seed), 'test')
    assert.ok(!used.has(f.seed))
    used.add(f.seed)
  }
})

test('PPO 수집은 가치 학습·시험과 시드를 분리하고 대진마다 상대 유형을 고정한다', () => {
  const used = new Set([
    ...[0, 1, 2, 3].flatMap(i => valueSchedule(22, [], i)),
    ...valueSchedule(22, [], 0, true),
  ].map(f => f.seed))
  const fixtures = policySchedule(22, [])
  assert.deepEqual(fixtures, policySchedule(22, []))
  assert.equal(new Set(fixtures.map(f => f.seed)).size, 64)
  assert.deepEqual(['self', 'frozen', 'beam'].map(k => fixtures.filter(f => f.opponent === k).length), [34, 20, 10])
  for (const f of fixtures) {
    assert.ok(!used.has(f.seed))
    assert.equal(splitForSeed(f.seed), 'train')
  }
})

test('PPO 후속 회차는 매번 고유 훈련 시드를 사용하고 네 유형의 상대와 대전한다', () => {
  const seen = new Set(policySchedule(22, []).map(f => f.seed))
  for (let generation = 2; generation <= 8; generation++) {
    const games = policySchedule(22, [], generation)
    assert.deepEqual(['self', 'frozen', 'prior', 'beam'].map(k => games.filter(f => f.opponent === k).length),
      [26, 12, 16, 10])
    for (const game of games) {
      assert.equal(splitForSeed(game.seed), 'train')
      assert.ok(!seen.has(game.seed))
      seen.add(game.seed)
    }
  }
  assert.equal(seen.size, 512)
  assert.throws(() => policySchedule(22, [], 0))
})

test('PPO 대진 순환은 평가 대진을 제외하고 상대 유형마다 학습 좌석을 균등하게 배분한다', () => {
  const key = ({ a, b }) => [a, b].sort().join('/')
  const blocked = new Set([...valueSchedule(22, []), ...valueSchedule(22, [], 0, true)]
    .filter(g => g.split !== 'train').map(key))
  const counts = new Map()
  for (let generation = 1; generation <= 8; generation++) {
    const fixtures = policySchedule(22, [], generation, true)
    assert.deepEqual(fixtures, policySchedule(22, [], generation, true))
    assert.deepEqual(fixtures.map(f => f.seed), policySchedule(22, [], generation).map(f => f.seed))
    assert.equal(new Set(fixtures.map(key)).size, 64)
    for (const group of Object.values(Object.groupBy(fixtures, f => f.opponent))) {
      assert.equal(group.filter(g => g.owner === 0).length, group.length / 2)
      assert.equal(group.filter(g => g.owner === 1).length, group.length / 2)
    }
    for (const f of fixtures) {
      assert.notEqual(f.a, f.b)
      assert(!blocked.has(key(f)))
      counts.set(key(f), (counts.get(key(f)) ?? 0) + 1)
    }
  }
  assert.equal(counts.size, 151)
  assert([...counts.values()].every(count => count === 3 || count === 4))
})

test('가치 학습은 시드와 덱 쌍을 분리하며 선후공을 같은 분할에 둔다', () => {
  const initial = valueSchedule(22, [])
  const excluded = initial.slice(0, 3).map(f => f.seed)
  const fixtures = valueSchedule(22, excluded)
  assert.deepEqual(valueSchedule(22, excluded), fixtures)
  assert.deepEqual(['train', 'validation', 'test'].map(split =>
    fixtures.filter(f => f.split === split).length * 2), [128, 32, 64])
  assert.equal(new Set(fixtures.map(f => f.seed)).size, fixtures.length)
  assert.equal(new Set(fixtures.map(f => [f.a, f.b].sort().join('/'))).size, fixtures.length)
  for (const f of fixtures) {
    assert.notEqual(f.a, f.b)
    assert.equal(splitForSeed(f.seed), f.split)
    assert.ok(!excluded.includes(f.seed))
  }
  assert.throws(() => valueSchedule(12, []))
})

test('512판 확장은 원래 학습 대진에만 새로운 시드를 배정한다', () => {
  const base = valueSchedule(22, [])
  const excluded = [valueSchedule(22, [], 1)[0].seed]
  const training = base.filter(f => f.split === 'train')
  const seeds = new Set([...excluded, ...base.map(f => f.seed)])
  for (const repeat of [1, 2, 3]) {
    const extra = valueSchedule(22, excluded, repeat)
    assert.equal(extra.length, training.length)
    for (const [i, f] of extra.entries()) {
      assert.deepEqual({ ...f, seed: training[i].seed }, training[i])
      assert.equal(splitForSeed(f.seed), 'train')
      assert.ok(!seeds.has(f.seed))
      seeds.add(f.seed)
    }
  }
  assert.throws(() => valueSchedule(22, [], -1))
  assert.throws(() => valueSchedule(22, [], 1.5))
})

test('추가 시험 대진은 이전 학습 및 평가와 조합과 시드가 모두 달라야 한다', () => {
  const earlier = [0, 1, 2, 3].flatMap(repeat => valueSchedule(22, [], repeat))
  const holdout = valueSchedule(22, [], 0, true)
  const key = ({ a, b }) => [a, b].sort().join('/')
  assert.equal(new Set(holdout.map(key)).size, 32)
  for (const game of holdout) {
    assert.equal(splitForSeed(game.seed), 'test')
    assert.ok(!earlier.some(row => key(row) === key(game) || row.seed === game.seed))
  }
  assert.throws(() => valueSchedule(22, [], 1, true))
})

test('다양화는 원본의 선후공과 시드를 유지하고 학습 대진의 한쪽만 6장 교체한다', () => {
  assert.throws(() => pairedTraining([], 0))
  const base = valueSchedule(22, [], 3)
  const { roster, fixtures } = pairedTraining([], 3)
  const used = new Set()
  for (const [index, fixture] of fixtures.entries()) {
    const { a, b, seed } = base[index]
    assert.deepEqual(fixture.parents, [a, b])
    assert.equal(fixture.seed, seed)
    assert.equal(fixture.split, 'train')
    assert.notEqual(fixture.a === a, fixture.b === b)
    const [original, changed] = fixture.a === a ? [b, fixture.b] : [a, fixture.a]
    const parent = roster[original]
    const variant = roster[changed]
    assert.equal(variant.heroId, parent.heroId)
    assert.equal(variant.faction, parent.faction)
    assert.equal(variant.strategyId, parent.strategyId ?? parent.id)
    const counts = new Map(parent.cards.map(c => [c.cardId, c.count]))
    assert.equal(variant.cards.reduce((n, c) => n + Math.min(c.count, counts.get(c.cardId) ?? 0), 0), 24)
    used.add(changed)
  }
  assert.equal(used.size, 44)
})

test('표집은 전투 난수를 변경하지 않고 같은 시드에서 같은 로그 확률과 선택을 재현한다', () => {
  const battle = { randomState: 1234 }
  const first = decisionRandom(battle.randomState, 0)
  const second = decisionRandom(battle.randomState, 0)
  const scores = [10000, 10000 - Math.log(3), -10000]
  const counts = [0, 0, 0]
  for (let i = 0; i < 1000; i++) {
    const row = sampleAction(scores, 1, first)
    assert.deepEqual(row, sampleAction(scores, 1, second))
    assert.equal(row.greedy, 0)
    assert.ok(Math.abs(row.probabilities[0] - .75) < 1e-10)
    assert.equal(row.oldLogProbability, Math.log(row.probabilities[row.selected]))
    counts[row.selected]++
  }
  assert.equal(counts[2], 0)
  assert.ok(counts[0] > 700 && counts[0] < 800)
  assert.equal(battle.randomState, 1234)
})

test('온도는 표집에만 영향을 주고 동점에서는 첫 최고점을 유지한다', () => {
  const draw = t => sampleAction([0, 0, -1], t, decisionRandom(42, 1))
  assert.equal(draw(1).greedy, 0)
  assert.ok(draw(.5).entropy < draw(1).entropy)
  for (const t of [0, -1, Infinity, NaN]) assert.throws(() => draw(t))
  for (const values of [[], [0, NaN], [Infinity]]) assert.throws(() => sampleAction(values, 1, decisionRandom(5, 0)))
})

test('관측 사전에 나중에 추가된 항목은 훈련 입력에서만 제외하고 이름을 남긴다', () => {
  const unknown = new Set()
  const data = { state: [[0, [0, 3, 2, 9]], [1, [2, 1]]], untrainedColumns: ['extra'] }
  assert.deepEqual(trainedEntities(data, 2, unknown), { state: [[0, [0, 3]]] })
  assert.deepEqual([...unknown], ['extra'])
  assert.equal(data.state.length, 2)
  assert.throws(() => trainedEntities(data, 1, unknown))
})

test('상대 턴 중 내 결정이 끼어도 좌석별 마지막 판단 한 번에만 승패를 부여한다', () => {
  const rows = [0, 1, 0, 1].map(owner => ({ owner, terminal: false, reward: 0 }))
  creditResult(rows, 0)
  assert.deepEqual(rows.map(r => [r.terminal, r.reward]), [[false, 0], [false, 0], [true, 1], [true, -1]])
  const only = [{ owner: 1, terminal: false, reward: 0 }]
  creditResult(only, null)
  assert.deepEqual(only, [{ owner: 1, terminal: true, reward: 0 }])
  creditResult([], 1)
})
