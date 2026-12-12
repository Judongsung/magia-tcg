import { BEAM_POLICIES } from '../../src/game/ai/strategies/beam/policies.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { decks } from '../../src/catalog/decks/index.ts'
import { cardsById } from '../../src/game/cards/registry.ts'
import { SEARCH_POLICY } from '../../src/constants/battle/ai.ts'
import { chooseBeamAction } from '../../src/game/ai/strategies/beam/index.ts'
import { sampleCandidates } from '../../src/game/ai/strategies/beam/sampleCandidates.ts'
import { actionAt, actionGroupSize, battleActionGroups } from '../../src/game/battle/actions.ts'
import { choiceOptions } from '../../src/game/battle/resolution/choicePlan.ts'
import { addUnit, scenario } from '../helpers/scenario.mjs'

function inspect(state, policy, owner = 0) {
  const visits = []
  const budget = { limit: 128, used: 0 }
  const action = chooseBeamAction(state, owner, undefined, budget, BEAM_POLICIES[policy],
    (first, move, depth, leaf, score) => visits.push({ first, move, depth, leaf, score }))

  assert.ok(budget.used <= budget.limit)

  return { action, visits }
}

test('지정 자리가 후보 하나에도 남고 실제 최고 점수의 소환 위치로 선택된다', () => {
  for (const owner of [0, 1]) {
    const state = scenario('principia-engineer-heart-spark')
    const player = state.players[owner]

    state.active = owner
    player.hand = state.players[0].hand
    player.mana = 2
    player.powerUsed = true
    const group = [...battleActionGroups(state, owner)].find(group => group.actions[0]?.type === 'summon')
    const slot = owner === 0 ? 1 : 4
    const candidate = sampleCandidates(state, owner, [group], 1)[0]

    assert.equal(candidate.slot, slot)
    const { action, visits } = inspect(state, SEARCH_POLICY.SAMPLING, owner)
    const finished = visits.filter(entry => entry.leaf === 'complete')

    assert.equal(action.slot, slot)
    assert.equal(Math.max(...finished.filter(entry => entry.first.slot === slot).map(entry => entry.score)),
      Math.max(...finished.map(entry => entry.score)))
  }
})

test('슬롯과 효과 대상을 제한된 수로 분산하고 예산이 충분하면 모든 조합을 복원한다', () => {
  const state = scenario('emp-recruit')
  const group = [...battleActionGroups(state, 0)].find(group => group.actions[0]?.type === 'summon')

  group.choices = choiceOptions('target', [11, 12, 13, 14])
  const limited = sampleCandidates(state, 0, [group], 6)
  const size = Number(actionGroupSize(group))
  const expected = Array.from({ length: size }, (_, index) => JSON.stringify(actionAt(group, BigInt(index))))
  const all = sampleCandidates(state, 0, [group], size + 10)

  assert.equal(new Set(limited.map(action => action.slot)).size, 6)
  assert.equal(new Set(limited.map(action => action.choices.target)).size, 4)
  assert.deepEqual(all.map(action => JSON.stringify(action)).sort(), expected.sort())
})

test('소환 주문 뒤 세 번의 배치를 같은 깊이에서 해결하고 같은 최초 행동으로 턴 종료까지 비교한다', () => {
  const card = { ...cardsById.get('principia-mass-automata'), id: 'test-triple-summon' }
  card.effects = [{ ...card.effects[0], amount: 3 }, card.effects[1]]
  const state = scenario(card.id, undefined, [card])

  state.players[0].mana = 5
  state.players[0].powerUsed = true
  const { visits, action } = inspect(state, SEARCH_POLICY.FOLLOWUPS)
  const placements = visits.filter(entry => entry.move.type === 'place-summon')

  assert.ok(placements.length >= 3)
  assert.ok(placements.every(entry => entry.depth === 1 && entry.first.type === 'cast'))
  assert.ok(visits.some(entry => entry.first.type === 'cast' && entry.move.type === 'end-turn' && entry.leaf === 'complete'))
  assert.equal(action.type, 'cast')
})

test('단서 기록의 발견 선택을 사용 행동과 같은 깊이에서 해소한다', () => {
  const state = scenario('neutral-clue-record')

  state.players[0].mana = 1
  state.players[0].powerUsed = true
  const { visits } = inspect(state, SEARCH_POLICY.FOLLOWUPS)
  const choices = visits.filter(entry => entry.move.type === 'select-effect')

  assert.ok(choices.length)
  assert.ok(choices.every(entry => entry.first.type === 'cast' && entry.depth === 1))
  assert.ok(visits.some(entry => entry.first.type === 'cast' && entry.move.type === 'end-turn' && entry.depth === 1))
})

test('상대 죽음 효과의 자리를 선택하는 동안은 미완료이며, 선택이 끝난 뒤 내 턴 종료까지 탐색한다', () => {
  const state = scenario('emp-recruit')
  const attacker = addUnit(state, 0, 'emp-recruit')
  const defender = addUnit(state, 1, 'seria-cocoon-sentinel')

  state.deferOpponentChoices = true
  state.players[0].hand = []
  state.players[0].mana = 0
  defender.health = attacker.attack
  const { visits } = inspect(state, SEARCH_POLICY.FOLLOWUPS)
  const exchange = visits.filter(entry => entry.first.type === 'attack' && entry.first.target === defender.instanceId)

  assert.ok(exchange.some(entry => entry.move === entry.first && entry.leaf === 'interrupted'))
  assert.ok(exchange.some(entry => entry.move.type === 'end-turn' && entry.leaf === 'complete'))
})

test('만화경을 소형 공격으로 소모하고 큰 공격까지 연결한 완료 경로를 평가한다', () => {
  const pair = [decks.find(deck => deck.id === 'deck-empire'), decks.find(deck => deck.id === 'hellfire-hanna')]
  const state = scenario('emp-recruit', pair)
  const small = addUnit(state, 0, 'emp-recruit')
  const large = addUnit(state, 0, 'emp-guard')

  state.players[0].hand = []
  state.players[0].mana = 0
  large.attack = 5
  for (const policy of [SEARCH_POLICY.FOLLOWUPS, SEARCH_POLICY.SAMPLING]) {
    const { action, visits } = inspect(state, policy)
    const completed = visits.filter(entry => entry.move.type === 'end-turn' && entry.leaf === 'complete')
    const best = id => Math.max(...completed.filter(entry => entry.first.attackerId === id).map(entry => entry.score))

    assert.ok(completed.some(entry => entry.first.attackerId === large.instanceId))
    assert.ok(best(small.instanceId) > best(large.instanceId))
    assert.equal(action.attackerId, small.instanceId)
  }
})
