import assert from 'node:assert/strict'
import test from 'node:test'
import { addUnit, scenario } from '../helpers/scenario.mjs'
import { decks } from '../../src/catalog/decks/index.ts'
import { applyBattleAction } from '../../src/game/battle/index.ts'
import { refreshAuras } from '../../src/game/battle/board/auras.ts'
import { policyActions } from '../../scripts/ai-training/policy/actions.ts'
import { AURA_VERSION, encodeCandidates, policyColumns, POLICY_VERSION } from '../../scripts/ai-training/policy/features.ts'

function choices(state, type, version = POLICY_VERSION) {
  const candidates = policyActions(state, 0).candidates
  const rows = encodeCandidates(state, 0, candidates, version)
  const columns = policyColumns(version)
  const column = (i, name) => rows[i * columns.length + columns.indexOf(name)]

  return candidates.map(({ action }, i) => ({
    action, finish: column(i, 'heroKill'), damage: column(i, 'heroDamage'),
  })).filter(c => c.action.type === type)
}

function play(state, type, select = () => true) {
  const choice = choices(state, type).find(c => select(c.action))
  assert.ok(choice, 'Missing ' + type)

  return applyBattleAction(state, 0, choice.action)
}

test('변환 부활은 실제 공격력과 돌진을 반영하되 주문 자체의 피해를 부풀리지 않는다', () => {
  for (const zone of ['graveyard', 'exile']) {
    const state = scenario('emp-red-flower-field')
    state.players[0][zone].push({ cardId: 'emp-haran', instanceId: state.nextInstanceId++ })
    state.players[1].health = 15
    const original = structuredClone(state)
    assert.equal(choices(state, 'cast', AURA_VERSION)[0].finish, 0)
    const [cast] = choices(state, 'cast')
    assert.equal(cast.damage, 0)
    assert.equal(cast.finish, 1)
    assert.deepEqual(state, original)
    const summoned = play(play(state, 'cast'), 'place-summon')
    assert.equal(summoned.players[0].board.find(Boolean).attack, 15)
    assert.equal(play(summoned, 'attack', a => a.target === 'hero').result.winner, 0)
    state.players[1].health++
    assert.equal(choices(state, 'cast')[0].finish, 0)
  }
})

test('부활 대상 선택은 강화된 사본과 일반 사본을 구분한다', () => {
  const state = scenario('neutral-revival')
  const weak = { cardId: 'emp-rider', instanceId: state.nextInstanceId++ }
  const strong = { cardId: weak.cardId, instanceId: state.nextInstanceId++, statModifiers: [{ attack: 2, health: 1 }] }
  state.players[0].graveyard.push(weak, strong)
  state.players[1].health = 5
  const selection = play(state, 'cast')
  const options = choices(selection, 'select-effect')
  assert.equal(options.length, 2)
  for (const { action, finish } of options) {
    const next = play(applyBattleAction(selection, 0, action), 'place-summon')
    const winner = play(next, 'attack', a => a.target === 'hero').result?.winner
    assert.equal(finish, Number(winner === 0))
    assert.equal(finish, Number(Object.values(action.choices).includes(strong.instanceId)))
  }
})

test('전장에 있는 공격자와 새 돌진 하수인의 피해를 합산하고 도발과 영웅 보호를 반영한다', () => {
  const state = scenario('emp-rider')
  const ready = addUnit(state, 0, 'emp-recruit')
  state.players[1].health = 3 + ready.attack
  assert.equal(choices(state, 'summon')[0].finish, 1)
  ready.attacked = true
  assert.equal(choices(state, 'summon')[0].finish, 0)
  ready.attacked = false
  const defender = addUnit(state, 1, 'emp-recruit', ['taunt'])
  assert.equal(choices(state, 'summon')[0].finish, 0)
  defender.tags.push('stealth')
  assert.equal(choices(state, 'summon')[0].finish, 1)
  for (const hero of ['hero-joshua', 'hero-hanna']) {
    const protectedState = scenario('emp-rider', [decks[0], decks.find(d => d.heroId === hero)])
    protectedState.players[1].health = 3
    addUnit(protectedState, 1, 'emp-recruit')
    assert.equal(choices(protectedState, 'summon')[0].finish, 0)
  }
})

test('이번 턴 영웅 공격이 가능한 강화 대상에게만 추가 피해를 인정한다', () => {
  const state = scenario('cult-test-of-faith')
  const ready = addUnit(state, 0, 'emp-recruit')
  addUnit(state, 0, 'emp-recruit').attacked = true
  state.players[1].health = ready.attack + 5
  const spells = choices(state, 'cast')
  assert.equal(spells.length, 2)
  for (const { action, finish } of spells) {
    assert.equal(finish, Number(Object.values(action.choices).includes(ready.instanceId)))
    const after = applyBattleAction(state, 0, action)
    const result = play(after, 'attack', a => a.target === 'hero').result
    assert.equal(finish, Number(result?.winner === 0))
  }
})

test('단독 강화 해제와 이미 충분한 영웅 공격을 별도 처치 기회로 세지 않는다', () => {
  const state = scenario('emp-rider')
  const alone = addUnit(state, 0, 'emp-haran')
  refreshAuras(state)
  assert.equal(alone.attack, 8)
  state.players[1].health = 10
  assert.equal(choices(state, 'summon')[0].finish, 0)
  const after = play(state, 'summon')
  assert.deepEqual(after.players[0].board.filter(Boolean).map(u => u.attack), [1, 3])
  state.players[1].health = alone.attack
  assert.equal(choices(state, 'summon')[0].finish, 0)
})

test('공격 가능한 장착 대상의 장비 교체 차이와 장착 시 강화를 합산한다', () => {
  for (const id of ['emp-blade', 'emp-sheathed-momentum']) {
    const state = scenario(id)
    const host = addUnit(state, 0, 'emp-recruit')
    state.players[1].health = 3
    assert.equal(choices(state, 'equip')[0].finish, 1)
    assert.equal(play(play(state, 'equip'), 'attack', a => a.target === 'hero').result.winner, 0)

    host.equipment = [{ cardId: 'emp-blade', instanceId: state.nextInstanceId++ }]
    refreshAuras(state)
    state.players[1].health = host.attack + 1
    assert.equal(choices(state, 'equip')[0].finish, 0)
    assert.equal(play(state, 'equip').players[0].board[0].attack, 3)
  }
})

test('이전 효과를 참조하는 강화는 실제로 선택한 하수인 하나의 공격력만 증가시킨다', () => {
  const state = scenario('emp-bone-shattering')
  addUnit(state, 0, 'emp-recruit')
  addUnit(state, 0, 'emp-recruit')
  for (const hp of [3, 4]) {
    state.players[1].health = hp
    const spells = choices(state, 'cast')
    assert.equal(spells.length, 2)
    for (const { action, finish } of spells) {
      const after = applyBattleAction(state, 0, action)
      const damage = after.players[0].board.reduce((sum, unit) => sum + (unit?.attack ?? 0), 0)
      assert.equal(damage, 3)
      assert.equal(finish, Number(damage >= hp))
    }
  }
})

test('장착으로 손에서 마지막 장비가 사라지면 손패 조건으로 얻던 공격력을 제외한다', () => {
  const unit = { id: 'test-reserve', type: 'unit', tags: [], effects: [], attack: 1, health: 2, cost: 1,
    auras: [{ type: 'stat', target: 'self', attack: 2, conditions: [{ type: 'handCard', filter: { type: 'equipment' }, min: 1 }] }] }
  const state = scenario('emp-blade', undefined, [unit])
  const host = addUnit(state, 0, 'emp-recruit')
  host.cardId = unit.id
  refreshAuras(state)
  assert.equal(host.attack, 3)
  state.players[1].health = 5
  assert.equal(play(state, 'equip').players[0].board[0].attack, 3)
  assert.equal(choices(state, 'equip')[0].finish, 0)
})
