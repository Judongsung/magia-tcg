import assert from 'node:assert/strict'
import test from 'node:test'
import { fixtures } from '../../scripts/ai-training/mistakes/source.ts'
import { actionKey } from '../../scripts/ai-training/mistakes/inputs.ts'
import { POLICY_COLUMNS } from '../../scripts/ai-training/policy/features.ts'
import { blockedSummons, CATEGORY, signals, unmet } from '../../scripts/ai-training/mistakes/signals.ts'
import { PROPOSALS, follow } from '../../scripts/ai-training/mistakes/proposals.ts'
import { judgeBatches, validate, VERDICT } from '../../scripts/ai-training/mistakes/validation.ts'
import { splitForSeed } from '../../scripts/ai-training/extract.ts'
import { applyBattleAction } from '../../src/game/battle/index.ts'
import { simulateMatch, replayMatch } from '../../scripts/ai-simulation/matches/match.ts'
import { chooseDefaultAction } from '../../src/game/ai/gameplay.ts'
import { decks } from '../../src/catalog/index.ts'
import { scenario, addUnit } from '../helpers/scenario.mjs'

const end = { type: 'end-turn' }
const config = { seed: 2378, games: 1000, current: ['a', 'b', 'c'], prior: ['d'] }

test('입력 중복 검사는 같은 수치의 카드와 대상 순서를 구분하지 않고 위치와 행동 특징은 구분한다', () => {
  const rows = new Int8Array(3 * POLICY_COLUMNS.length)
  const entities = { tokens: [[1], [1], [2], [3]], refs: [[0, -1, 2, 3], [1, -1, 3, 2], [0, 2, 2, 3]] }
  const input = { rows, entities }
  assert.equal(actionKey(input, 0), actionKey(input, 1))
  assert.notEqual(actionKey(input, 0), actionKey(input, 2))
  rows[0] = 1
  assert.notEqual(actionKey(input, 0), actionKey(input, 1))
})

function trace(state, actions) {
  return actions.map((action, i) => {
    const before = state
    state = applyBattleAction(state, 0, action)

    return { before, entry: { owner: 0, step: i + 1, action }, after: state }
  })
}

test('훈련 전용 시드와 상대 네 유형, 선후공을 균등 배정하고 이미 쓴 시드는 제외한다', () => {
  const ids = Array.from({ length: 22 }, (_, i) => String(i))
  const rows = fixtures(config, ids)
  const shards = [0, 1].flatMap(part => fixtures(config, ids, part, 2))
  assert.deepEqual(shards.sort((a, b) => a.setup.matchId - b.setup.matchId), rows)
  const seeds = rows.map(r => r.setup.seed)
  assert.equal(new Set(seeds).size, 1000)
  assert.ok(seeds.every(seed => splitForSeed(seed) === 'train'))
  assert.ok(rows.every(({ setup }) => setup.deckIds[0] !== setup.deckIds[1]))
  const byVariant = Object.groupBy(rows, row => row.setup.trial.variant)
  assert.equal(Object.keys(byVariant).length, 4)
  for (const games of Object.values(byVariant)) {
    assert.equal(games.length, 250)
    assert.equal(games.filter(x => x.setup.startingPlayer === 0).length, 125)
  }
  assert.ok(!fixtures({ ...config, exclude: seeds }, ids).some(row => seeds.includes(row.setup.seed)))
  assert.throws(() => fixtures({ ...config, games: 7 }, ids))
})

test('양측 직접 정책과 한쪽만 직접 정책인 대전을 같은 수순으로 다시 실행할 수 있다', () => {
  const pair = decks.slice(0, 2)
  const schedule = fixtures({ ...config, games: 8 }, pair.map(d => d.id))
  for (const i of [0, 2, 4, 6]) {
    const { setup } = schedule[i]
    const sides = new Set()
    const direct = (state, owner) => {
      sides.add(owner)
      if (state.phase === 'mulligan') return { type: 'mulligan', replace: [] }
      return { type: 'surrender' }
    }
    const { match, actions } = simulateMatch(pair, setup, undefined, undefined, undefined, direct)
    assert.ok(!match.error, match.error)
    assert.deepEqual(sides, new Set(i < 4 ? [0, 1] : [0]))
    replayMatch(pair, match, actions, true, undefined, undefined, direct)
  }
})

test('공격 후 강화는 실제로 순서를 바꿔 같은 두 행동이 합법이고 피해가 늘 때만 제안한다', () => {
  const state = scenario('emp-command')
  const attacker = addUnit(state, 0, 'emp-nagne')
  const chosen = { type: 'attack', attackerId: attacker.instanceId, target: 'hero' }
  const buff = { type: 'cast', instanceId: state.players[0].hand[0].instanceId }
  const sequence = [chosen, buff]
  const steps = trace(state, sequence)

  assert.ok(signals(steps, 0, {}).some(x => x.category === CATEGORY.ORDER && x.later === 2))
  const item = { state, chosen, sequence, alternatives: [buff] }
  const result = PROPOSALS.order(item)
  assert.deepEqual(result.line, [buff, chosen])
  assert.equal(follow(state, result.line).players[1].health, steps[1].after.players[1].health - 1)
  assert.equal(PROPOSALS.order({ ...item, alternatives: [] }), undefined)
  assert.equal(follow(state, [chosen, chosen]), undefined)
})

test('이번 턴 승리와 생존 기회를 구분하고 공격자 사망은 의심 사례로만 표시한다', () => {
  const state = scenario('emp-nagne')
  const attacker = addUnit(state, 0, 'emp-nagne')
  const enemy = addUnit(state, 1, 'emp-nagne')
  state.players[1].health = 2
  state.players[0].health = 1
  const chosen = { type: 'attack', attackerId: attacker.instanceId, target: enemy.instanceId }
  const alternative = { ...chosen, target: 'hero' }
  const match = { result: { winner: 1 }, turns: state.turn + 1 }
  const evidence = signals(trace(state, [chosen]), 0, match)
  assert.ok(evidence.some(x => x.category === CATEGORY.TRADE))
  assert.ok(evidence.some(x => x.category === CATEGORY.SURVIVAL))
  assert.deepEqual(signals(trace(state, [alternative]), 0, match), [])
  state.players[0].mana = 0
  const result = PROPOSALS.lethal({ state, chosen, alternatives: [alternative], policy: chooseDefaultAction })
  assert.deepEqual(result.proof, [alternative])
})

test('4쌍과 추가 12쌍이 모두 같은 대안을 지지해야 하며 동점과 역전은 보류한다', () => {
  const wins = n => Array.from({ length: n }, () => [0, 1])
  const ties = n => Array.from({ length: n }, () => [1, 1])
  assert.equal(judgeBatches(ties(4)), VERDICT.INCONCLUSIVE)
  assert.equal(judgeBatches(wins(4)), undefined)
  assert.equal(judgeBatches(wins(4), wins(12).map(([x, y]) => [y, x])), VERDICT.INCONCLUSIVE)
  assert.equal(judgeBatches(wins(4), wins(2).concat(ties(10))), VERDICT.INCONCLUSIVE)
  assert.equal(judgeBatches(wins(1).concat(ties(3)), wins(3).concat(ties(9))), VERDICT.PREFERRED)
})

test('공격 피해가 남는 대상과 전장 칸, 출전 조건 부족을 구분한다', () => {
  const state = scenario('emp-conscription')
  const summon = { type: 'cast', instanceId: state.players[0].hand[0].instanceId }
  const attacker = addUnit(state, 0, 'emp-nagne')
  attacker.attack = 4
  const small = addUnit(state, 1, 'emp-nagne')
  const other = addUnit(state, 1, 'emp-armorer')
  const chosen = { type: 'attack', attackerId: attacker.instanceId, target: small.instanceId }
  const better = { ...chosen, target: other.instanceId }
  assert.ok(signals(trace(state, [chosen]), 0, {}).some(x => x.category === CATEGORY.TARGET))
  assert.deepEqual(PROPOSALS.target({ state, chosen, alternatives: [better] }), { alternative: better })
  assert.equal(blockedSummons(state, summon), 0)
  for (let i = 0; i < 4; i++) addUnit(state, 0, 'emp-nagne')
  assert.equal(blockedSummons(state, summon), 2)

  const combo = scenario('cult-suspicious-bishop')
  const play = { type: 'summon', instanceId: combo.players[0].hand[0].instanceId, slot: 0 }
  assert.equal(unmet(combo, play), 1)
  combo.players[0].stats.cardsDiscarded = 5
  assert.equal(unmet(combo, play), 0)
})

test('마나 결정이 없어도 같은 수순을 수행할 수 있는지 재생한다', () => {
  const state = scenario('system-second-mana')
  const chosen = { type: 'mana-token', instanceId: state.players[0].hand[0].instanceId }
  const sequence = [chosen, end]
  state.players[0].mana = 0
  assert.ok(signals(trace(state, sequence), 0, {}).some(x => x.category === CATEGORY.MANA))
  assert.deepEqual(PROPOSALS.mana({ state, sequence, alternatives: [end] }), { alternative: end, line: [end] })
  const recruit = { cardId: 'emp-recruit', instanceId: state.nextInstanceId++ }
  state.players[0].hand.push(recruit)
  const second = { type: 'summon', instanceId: recruit.instanceId, slot: 0 }
  assert.equal(PROPOSALS.mana({ state, sequence: [chosen, second, end], alternatives: [second] }), undefined)
})

test('상대의 다음 공격을 막는 수를 다른 시드와 후속 정책에서 검증하고 원본은 보존한다', () => {
  const state = scenario('emp-nagne')
  const attacker = addUnit(state, 0, 'emp-nagne')
  const enemy = addUnit(state, 1, 'emp-nagne')
  state.players[0].health = 2
  const alternative = { type: 'attack', attackerId: attacker.instanceId, target: enemy.instanceId }
  const snapshot = structuredClone(state)
  const policy = (s, side) => side === 1 && s.players[1].board[0]
    ? { type: 'attack', attackerId: enemy.instanceId, target: 'hero' } : end
  const result = validate(state, { category: CATEGORY.SURVIVAL, chosen: end, alternative, seed: state.seed, step: 7 }, policy, policy)
  assert.equal(result.verdict, VERDICT.PREFERRED)
  assert.equal(new Set(result.batches.flatMap(b => b.seeds)).size, 16)
  assert.deepEqual(state, snapshot)
})

test('패를 먼저 비워 같은 드로우의 소실을 막을 수 있는 경우를 찾는다', () => {
  const state = scenario('neutral-insight')
  const player = state.players[0]
  while (player.hand.length < 10) player.hand.push({ cardId: 'emp-recruit', instanceId: state.nextInstanceId++ })
  const chosen = { type: 'cast', instanceId: player.hand[0].instanceId }
  const alternative = { type: 'summon', instanceId: player.hand[1].instanceId, slot: 0 }
  assert.ok(signals(trace(state, [chosen]), 0, {}).some(x => x.category === CATEGORY.HAND))
  assert.deepEqual(PROPOSALS.hand({ state, chosen, alternatives: [end, alternative] }), { alternative })
})
