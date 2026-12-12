import assert from 'node:assert/strict'
import test from 'node:test'
import { applyBattleAction, legalBattleActions } from '../../src/game/battle/index.ts'
import { applyStatBuff, refreshAuras } from '../../src/game/battle/board/auras.ts'
import { dealDamage } from '../../src/game/battle/combat/damage.ts'
import { BATTLE_ACTION } from '../../src/constants/battle/rules.ts'
import { cardsById } from '../../src/game/cards/registry.ts'
import { effectiveCardCost } from '../../src/game/battle/cards/cardCost.ts'
import { collectDeaths } from '../../src/game/battle/combat/deaths.ts'
import { runEffects } from '../../src/game/battle/resolution/runEffects.ts'
import { scenario, addUnit } from '../helpers/scenario.mjs'
import { pass, plays, place, play } from '../helpers/actions.mjs'

for (const spell of ['bloodline-reinvitation', 'bloodline-return']) {
  test(`${spell}은 유폐 공간의 나탈리아를 소환하고 임시 유폐 복귀를 중복 처리하지 않는다`, () => {
    const state = scenario(spell)
    const natalia = { cardId: 'bloodline-natalia', instanceId: state.nextInstanceId++, returnTurn: state.turn + 2, lastSlot: 1 }
    const offering = addUnit(state, 0, 'bloodline-rose-familiar', ['bloodline'])
    state.players[0].exile.push(natalia)

    const result = place(play(state), 0)
    const player = result.players[0]
    const summoned = player.board[0]
    const base = cardsById.get(natalia.cardId)
    const inherit = spell === 'bloodline-return'

    assert.equal(player.exile.length, 0)
    assert.equal(summoned.instanceId, natalia.instanceId)
    assert.equal(summoned.attack, base.attack + (inherit ? offering.attack : 0))
    assert.equal(summoned.health, base.health + (inherit ? offering.health : 0))
    const nextTurn = pass(pass(result))
    assert.deepEqual(nextTurn.players[0].board.filter(Boolean).map(unit => unit.instanceId), [natalia.instanceId])
  })
}

test('당주의 귀환은 희생한 혈족의 능력치를 나탈리아에게 부여하고 재초대장 비용을 1 감소시킨다', () => {
  const state = scenario('bloodline-return')
  const player = state.players[0]
  const natalia = { cardId: 'bloodline-natalia', instanceId: state.nextInstanceId++ }
  const existing = { cardId: 'bloodline-reinvitation', instanceId: state.nextInstanceId++ }
  const reinvitationCost = cardsById.get(existing.cardId).cost
  const anotherSpell = { cardId: 'bloodline-return', instanceId: state.nextInstanceId++ }
  const [source] = player.hand
  const sourceCost = effectiveCardCost(source, cardsById.get(source.cardId), state, 0)

  player.graveyard.push(natalia)
  player.hand.push(existing, anotherSpell)
  const offering = addUnit(state, 0, 'bloodline-rose-familiar', ['bloodline', 'lifesteal'])
  addUnit(state, 0, 'bloodline-rose-familiar', ['bloodline', 'lifesteal'])
  applyStatBuff(state, 0, offering, 3, 4, 1)
  refreshAuras(state)
  dealDamage(state, 1, 0, offering.instanceId, 1)

  const cast = plays(state).find(action => action.instanceId === source.instanceId && action.choices.offering === offering.instanceId)
  const pending = applyBattleAction(state, 0, cast)
  const result = place(pending, 0)
  const own = result.players[0]
  const cost = (entry, owner = 0) => effectiveCardCost(entry, cardsById.get(entry.cardId), result, owner)
  const revived = own.board[0]
  const printed = cardsById.get(natalia.cardId)

  assert.ok(own.graveyard.some(card => card.instanceId === offering.instanceId))
  assert.equal(revived.instanceId, natalia.instanceId)
  assert.deepEqual([revived.attack, revived.health, revived.maxHealth],
    [printed.attack + offering.attack, printed.health + offering.health, printed.health + offering.health])
  assert.equal(cost(existing), reinvitationCost - 1)
  assert.equal(cost(existing, 1), reinvitationCost)
  assert.equal(cost(anotherSpell), sourceCost)

  const heldIndex = own.hand.findIndex(card => card.instanceId === existing.instanceId)
  const [discarded] = own.hand.splice(heldIndex, 1)

  own.graveyard.push(discarded)
  revived.health = 0
  collectDeaths(result)
  runEffects(result)
  const created = own.hand.find(entry => entry.cardId === existing.cardId && entry.instanceId !== existing.instanceId)

  assert.ok(created)
  assert.equal(cost(created), reinvitationCost - 1)

  own.mana = reinvitationCost - 1
  const replay = plays(result).find(action => action.instanceId === created.instanceId)

  assert.ok(replay)
  assert.equal(applyBattleAction(result, 0, replay).players[0].mana, 0)
})

test('당주의 귀환은 덱에 있는 나탈리아를 그대로 두고 재초대장 할인을 누적한다', () => {
  const cardId = 'bloodline-return'
  let state = scenario(cardId)
  const natalia = { cardId: 'bloodline-natalia', instanceId: state.nextInstanceId++ }
  const entry = { cardId: 'bloodline-reinvitation', instanceId: state.nextInstanceId++ }
  const definition = cardsById.get(entry.cardId)

  state.players[0].deck = [natalia]
  state.players[0].hand = [entry]
  for (let discounts = 1; discounts <= definition.cost + 1; discounts++) {
    const player = state.players[0]
    const copy = { cardId, instanceId: state.nextInstanceId++ }

    player.hand.push(copy)
    player.mana = 10
    addUnit(state, 0, 'bloodline-rose-familiar', ['bloodline'])

    const cast = plays(state).find(action => action.instanceId === copy.instanceId)

    state = applyBattleAction(state, 0, cast)
    assert.deepEqual(state.players[0].deck, [natalia])
    assert.deepEqual(state.players[0].hand, [entry])
    assert.equal(effectiveCardCost(entry, definition, state, 0), Math.max(0, definition.cost - discounts))
  }
})

test('당주의 귀환은 아군 혈족이 필요하며 가득 찬 전장에서도 희생한 자리에 부활시킨다', () => {
  const state = scenario('bloodline-return')
  const player = state.players[0]
  const natalia = { cardId: 'bloodline-natalia', instanceId: state.nextInstanceId++ }
  const entry = { cardId: 'bloodline-reinvitation', instanceId: state.nextInstanceId++ }
  const definition = cardsById.get(entry.cardId)

  player.graveyard = [natalia]
  const offering = addUnit(state, 0, 'bloodline-rose-familiar', ['bloodline'])
  while (player.board.includes(null)) addUnit(state, 0, 'emp-recruit')

  const [cast, ...alternatives] = plays(state)
  assert.deepEqual(alternatives, [])
  assert.equal(cast.choices.offering, offering.instanceId)

  const pending = applyBattleAction(state, 0, cast)
  assert.deepEqual(legalBattleActions(pending, 0), [{ type: BATTLE_ACTION.PLACE_SUMMON, slot: 0 }])
  const result = place(pending, 0)
  const own = result.players[0]

  assert.equal(own.board[0].instanceId, natalia.instanceId)
  assert.deepEqual(own.board.slice(1), player.board.slice(1))
  assert.equal(effectiveCardCost(entry, definition, result, 0), definition.cost - 1)

  offering.tags = []
  assert.deepEqual(plays(state), [])

  offering.tags = ['bloodline', 'immune']
  assert.deepEqual(plays(state), [])

  offering.tags = ['bloodline']
  offering.equipment = [{ cardId: 'principia-engineer-heart-jacket', instanceId: state.nextInstanceId++ }]
  const survived = applyBattleAction(state, 0, cast)

  assert.equal(survived.players[0].board[0].instanceId, offering.instanceId)
  assert.deepEqual(survived.players[0].graveyard.filter(card => card.cardId === natalia.cardId), [natalia])
  assert.equal(survived.pendingSummon, null)
  assert.equal(effectiveCardCost(entry, definition, survived, 0), definition.cost - 1)
})

for (const order of [['bloodline-return', 'tower-miriam'], ['tower-miriam', 'bloodline-return']]) {
  test(`재초대장은 미리암이 전장을 떠날 때 미리암의 할인만 잃는다 (${order.join(' → ')})`, () => {
    let state = scenario(order[0])
    const reinvitation = { cardId: 'bloodline-reinvitation', instanceId: state.nextInstanceId++ }

    const definition = cardsById.get(reinvitation.cardId)
    const costWithoutMiriam = definition.cost - 1
    const costWithMiriam = Math.max(0, costWithoutMiriam - 1)

    state.players[0].hand.push({ cardId: order[1], instanceId: state.nextInstanceId++ }, reinvitation)
    addUnit(state, 0, 'bloodline-rose-familiar', ['bloodline'])
    addUnit(state, 0, 'bloodline-rose-familiar', ['bloodline'])
    for (const cardId of order) {
      const player = state.players[0]
      const entry = player.hand.find(card => card.cardId === cardId)

      player.mana = 10
      state = applyBattleAction(state, 0, plays(state).find(action => action.instanceId === entry.instanceId))
    }

    const player = state.players[0]
    const cost = () => effectiveCardCost(reinvitation, definition, state, 0)
    const cast = () => plays(state).find(action => action.instanceId === reinvitation.instanceId)

    player.graveyard.push({ cardId: 'bloodline-natalia', instanceId: state.nextInstanceId++ })
    player.mana = costWithMiriam
    assert.equal(cost(), costWithMiriam)
    assert.equal(applyBattleAction(state, 0, cast()).players[0].mana, 0)

    const miriam = player.board.find(unit => unit?.cardId === 'tower-miriam')

    miriam.health = 0
    collectDeaths(state)
    runEffects(state)
    assert.equal(cost(), costWithoutMiriam)
    assert.equal(cast(), undefined)
    player.mana = costWithoutMiriam
    assert.equal(applyBattleAction(state, 0, cast()).players[0].mana, 0)
  })
}
