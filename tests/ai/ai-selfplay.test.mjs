import assert from 'node:assert/strict'
import test from 'node:test'
import { addUnit, scenario } from '../helpers/scenario.mjs'
import { applyBattleAction, legalBattleActions } from '../../src/game/battle/index.ts'
import { alternatives, expandedOrder, nextOwnTurn, reward, rollout } from '../../scripts/ai-training/selfplay/turn.ts'
import { deriveSeed, rolloutSeeds } from '../../scripts/ai-training/policy/seeds.ts'
import { extendSchedule } from '../../scripts/ai-training/selfplay/schedule.ts'
import { splitForSeed } from '../../scripts/ai-training/extract.ts'
import { SIMULATION_SEED_STRIDE } from '../../src/constants/aiSimulation.ts'
import { randomIndex } from '../../src/game/battle/random.ts'

const pass = { type: 'end-turn' }
const passing = [() => pass, () => pass]

test('누적 학습은 보류한 시드와 기존 대진을 보존하고 적게 등장한 조합을 먼저 채운다', () => {
  const decks = ['a', 'b', 'c', 'd']
  const original = [
    { deckIds: ['b', 'a'], seed: 1, split: 'train' },
    { deckIds: ['a', 'b'], seed: 2, split: 'train' },
    { deckIds: ['d', 'c'], seed: 8, split: 'validation' },
    { deckIds: ['d', 'a'], seed: 9, split: 'test' },
  ]
  const before = structuredClone(original)
  const blocked = new Set([9 + SIMULATION_SEED_STRIDE])
  const extra = extendSchedule(original, decks, 24, blocked)
  assert.deepEqual(original, before)
  assert.deepEqual(extra, extendSchedule(original, decks, 24, blocked))
  assert.equal(extra.length, 10)
  assert.equal(new Set(extra.map(row => row.seed)).size, extra.length)
  const key = row => [...row.deckIds].sort().join('')
  for (const round of [extra.slice(0, 5), extra.slice(5)]) {
    assert.deepEqual(round.map(key).sort(), ['ac', 'ad', 'bc', 'bd', 'cd'])
  }
  assert.ok(extra.every(row => row.split === 'train' && splitForSeed(row.seed) === 'train' && !blocked.has(row.seed)))
  for (const count of [2, 4, 5, NaN]) assert.throws(() => extendSchedule(original, decks, count, blocked))
})

test('같은 실험의 분기 시드를 재현하되 난수열을 한 칸씩 밀어 쓰거나 사용한 시드를 재선택하지 않는다', () => {
  const create = () => ({ randomState: 44 })
  const seeds = rolloutSeeds(create(), 12)
  assert.throws(() => rolloutSeeds({ randomState: 0 }, 2), /Invalid rollout RNG state/)
  assert.deepEqual(seeds, rolloutSeeds(create(), 12))
  assert.deepEqual(seeds.slice(1), rolloutSeeds(create(), 11, new Set([seeds[0]])))
  assert.equal(new Set(seeds).size, seeds.length)
  for (const seed of seeds) {
    const state = { randomState: seed }
    for (let i = 0; i < 64; i++) assert.ok(!seeds.includes(randomIndex(state, 2 ** 32)))
  }
  const firstDraws = seeds.map((_, i) => randomIndex({ randomState: deriveSeed(3700200001, i) }, 20))
  assert.ok(new Set(firstDraws).size > 1)
})

test('후속 진행은 공격자의 관점에서 승패와 무승부를 구분하고 끝난 전장을 평가하지 않는다', () => {
  for (const side of [0, 1]) {
    assert.equal(reward(null, side), 0)
    assert.equal(reward(1 - side, side), -1)
    const state = scenario('emp-recruit')
    state.active = side
    state.players[1 - side].health = 1
    addUnit(state, side, 'emp-guard')
    const attack = legalBattleActions(state, side).find(a => a.type === 'attack' && a.target === 'hero')
    assert.ok(attack)
    assert.equal(nextOwnTurn(state, attack, passing, assert.fail), 1)
    assert.equal(nextOwnTurn(state, { type: 'surrender' }, passing, assert.fail), -1)
  }
})

test('다음 내 턴까지 진행하며 같은 난수 환경에서 대안을 비교하고 원본을 보존한다', () => {
  const state = scenario('emp-recruit')
  const original = structuredClone(state)
  const play = legalBattleActions(state, 0).find(a => a.type === 'summon')
  const inspect = position => [position.turn, position.active, position.players[0].board.filter(Boolean).length,
    position.players[0].hand.at(-1).instanceId, position.players[1].hand.at(-1).instanceId]
  const result = rollout(state, [play, pass], [4, 5, 6, 7], passing, inspect)

  for (const [a, b] of result) {
    assert.deepEqual(a.slice(0, 3), [state.turn + 2, 0, 1])
    assert.deepEqual(b.slice(0, 3), [state.turn + 2, 0, 0])
    assert.deepEqual(a.slice(3), b.slice(3))
  }
  assert.deepEqual(rollout(state, [pass, play], [4, 5, 6, 7], passing, inspect), result.map(([a, b]) => [b, a]))
  assert.deepEqual(state, original)
})

test('복귀 직후 강제 배치를 해소한 뒤에만 턴 가치를 평가한다', () => {
  const state = scenario('emp-recruit')
  state.players[0].exile.push({ instanceId: state.nextInstanceId++, cardId: 'emp-nagne-duo', returnTurn: state.turn + 2 })
  const follow = [s => legalBattleActions(s, 0).find(a => a.type === 'place-summon'), () => pass]
  const expected = applyBattleAction(applyBattleAction(state, 0, pass), 1, pass)
  assert.ok(expected.pendingSummon)
  const result = nextOwnTurn(state, pass, follow, s => [s.turn, Number(!!s.pendingSummon), s.players[0].board.filter(Boolean).length])
  assert.deepEqual(result, [state.turn + 2, 0, 2])
})

test('후보를 고를 때 같은 출처의 배치만 남지 않고 1순위와 탐색 슬롯이 유지된다', () => {
  const indices = alternatives([9, 10, 8, 7, 6, 5], [0, 0, 0, 3, 4, 5], 4, { randomState: 8 })
  assert.deepEqual(indices.slice(0, 3), [1, 3, 4])
  assert.equal(new Set(indices).size, 4)
})

test('후보 확장은 기존 탐색 결과를 앞에 유지하고 아직 없는 출처를 우선한다', () => {
  const scores = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1]
  const groups = [0, 0, 0, 3, 4, 5, 6, 7, 8, 9]
  const previous = [0, 3, 4, 9]
  const expand = () => expandedOrder(scores, groups, 8, { randomState: 31 }, previous)
  const selected = expand()
  assert.deepEqual(selected.slice(0, 7), [0, 3, 4, 9, 5, 6, 7])
  assert.deepEqual([...selected].sort((a, b) => a - b), [...scores.keys()])
  assert.deepEqual(selected.slice(0, 8), alternatives(scores, groups, 8, { randomState: 31 }, previous))
  assert.throws(() => expandedOrder(scores, groups, 8, { randomState: 31 }, [1, 1]), /Invalid candidate prefix/)
  assert.deepEqual(expand(), selected)
  assert.deepEqual(previous, [0, 3, 4, 9])
  assert.deepEqual(alternatives([1, 2], [0, 1], 8, { randomState: 7 }, [1, 0]), [1, 0])
})
