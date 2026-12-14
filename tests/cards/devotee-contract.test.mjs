import assert from 'node:assert/strict'
import test from 'node:test'
import { applyBattleAction, legalBattleActions, previewBattleAction } from '../../src/game/battle/index.ts'
import { refreshAuras } from '../../src/game/battle/board/auras.ts'
import { addUnit, scenario } from '../helpers/scenario.mjs'
import { pass, play } from '../helpers/actions.mjs'

const CONTRACT = 'cult-devotee-contract'

function setup(mana) {
  const state = scenario(CONTRACT)
  const player = state.players[0]
  const host = addUnit(state, 0, 'emp-guard')
  player.mana = mana

  return { state, player, host }
}

function stats(unit) {
  return [unit.attack, unit.health, unit.maxHealth]
}

test('신도의 계약은 장착 비용을 제외한 남은 마나만큼 강화하고 마나가 다시 차도 변하지 않는다', () => {
  for (const mana of [1, 2, 6, 10]) {
    const { state, player, host } = setup(mana)
    const ally = addUnit(state, 0, 'emp-recruit')
    const enemy = addUnit(state, 1, 'emp-guard')
    const actions = legalBattleActions(state, 0).filter(action => action.type === 'equip')
    assert.deepEqual(actions.map(action => action.choices.host), [host.instanceId, ally.instanceId])

    const next = applyBattleAction(state, 0, actions[0])
    const expected = stats(host).map(value => value + mana - 1)
    assert.deepEqual(previewBattleAction(state, 0, state.randomState, actions[0]), next)
    assert.equal(next.players[0].mana, 0)
    assert.equal(next.players[0].maxMana, player.maxMana)
    assert.deepEqual(stats(next.players[0].board[0]), expected)
    assert.deepEqual(stats(next.players[0].board[1]), stats(ally))
    assert.deepEqual(stats(next.players[1].board[0]), stats(enemy))

    const later = pass(pass(next))
    assert.ok(later.players[0].mana > 0)
    assert.deepEqual(stats(later.players[0].board[0]), expected)
  }
})

test('신도의 계약은 대상이 없거나 비용이 부족하면 사용할 수 없다', () => {
  const { state, player } = setup(0)
  const canEquip = () => legalBattleActions(state, 0).some(action => action.type === 'equip')
  assert.equal(canEquip(), false)
  player.board[0] = null
  player.mana = 6
  assert.equal(canEquip(), false)
})

test('신도의 계약을 회수하면 강화가 제거되고 다시 장착하면 할인된 실제 비용으로 새로 계산한다', () => {
  const { state, host } = setup(6)
  const equipped = play(state)
  const player = equipped.players[0]
  const recover = { cardId: 'neutral-dismantle', instanceId: equipped.nextInstanceId++ }
  player.hand.push(recover)
  player.mana = 5

  const pending = play(equipped)
  const [choice] = legalBattleActions(pending, 0)
  assert.equal(choice.type, 'select-effect')
  const returned = applyBattleAction(pending, 0, choice)
  assert.deepEqual(stats(returned.players[0].board[0]), stats(host))
  assert.equal(returned.players[0].hand[0].statModifiers, undefined)
  assert.equal(returned.players[0].mana, 3)

  const again = play(returned)
  assert.equal(again.players[0].mana, 0)
  assert.deepEqual(stats(again.players[0].board[0]), stats(host).map(value => value + 3))
})

test('신도의 계약을 교체하거나 파괴하면 장비 보너스만 사라지고 받은 피해는 유지된다', () => {
  const { state, host } = setup(5)
  host.health--
  const equipped = play(state)
  const player = equipped.players[0]
  player.hand.push({ cardId: 'emp-blade', instanceId: equipped.nextInstanceId++ })
  player.mana = 2

  const replaced = play(equipped)
  assert.deepEqual(stats(replaced.players[0].board[0]), [host.attack + 2, host.health, host.maxHealth])
  assert.equal(replaced.players[0].graveyard.at(-1).statModifiers, undefined)

  const enemyTurn = pass(equipped)
  const enemy = enemyTurn.players[1]
  const destroy = { cardId: 'neutral-disjunction', instanceId: enemyTurn.nextInstanceId++ }
  enemy.hand.push(destroy)
  enemy.mana = 3
  const action = legalBattleActions(enemyTurn, 1).find(candidate => candidate.instanceId === destroy.instanceId)
  const destroyed = applyBattleAction(enemyTurn, 1, action)
  assert.deepEqual(stats(destroyed.players[0].board[0]), stats(host))
  assert.equal(destroyed.players[0].graveyard.at(-1).cardId, CONTRACT)
})

test('흡수로 계승하는 능력치에는 신도의 계약의 실제 강화량이 한 번만 포함된다', () => {
  const { state, host } = setup(4)
  const equipped = play(state)
  const player = equipped.players[0]
  const priscilla = addUnit(equipped, 0, 'neutral-priscilla')
  player.hand.push({ cardId: 'neutral-noblesse-oblige', instanceId: equipped.nextInstanceId++ })
  player.mana = 5

  const absorbed = play(equipped)
  refreshAuras(absorbed)
  const unit = absorbed.players[0].board[1]
  assert.equal(unit.attack, priscilla.attack + host.attack + 3)
  assert.equal(unit.maxHealth, priscilla.maxHealth + host.maxHealth + 3)
})
