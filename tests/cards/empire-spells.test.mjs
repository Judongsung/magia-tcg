import assert from 'node:assert/strict'
import test from 'node:test'
import { cardsById } from '../../src/game/cards/registry.ts'
import { applyBattleAction, previewBattleAction } from '../../src/game/battle/index.ts'
import { effectiveCardCost } from '../../src/game/battle/cards/cardCost.ts'
import { collectDeaths, markUnitForDeath } from '../../src/game/battle/combat/deaths.ts'
import { moveCard } from '../../src/game/battle/board/zones.ts'
import { addUnit, scenario } from '../helpers/scenario.mjs'
import { pass, play, plays } from '../helpers/actions.mjs'

const ATTRITION = 'emp-war-of-attrition'
const SHATTER = 'emp-bone-shattering'

function cost(state, owner = 0) {
  const entry = state.players[owner].hand.find(card => card.cardId === ATTRITION)

  return effectiveCardCost(entry, cardsById.get(entry.cardId), state, owner)
}

test('소모전은 뽑기 전의 아군 사망도 세고 할인된 비용으로 카드를 2장 뽑는다', () => {
  const state = scenario('neutral-deep-study')
  const [player] = state.players
  const entry = { instanceId: state.nextInstanceId++, cardId: ATTRITION }
  player.deck.push(entry)
  markUnitForDeath(addUnit(state, 0, 'emp-guard'))
  markUnitForDeath(addUnit(state, 0, 'emp-recruit'))
  markUnitForDeath(addUnit(state, 1, 'emp-recruit'))
  collectDeaths(state)

  const drawn = play(state)
  const own = drawn.players[0]
  const canCast = action => action.instanceId === entry.instanceId

  assert.equal(cost(drawn), 3)
  own.mana = 2
  assert.ok(!plays(drawn).some(canCast))
  own.mana = 3
  const action = plays(drawn).find(canCast)
  const next = applyBattleAction(drawn, 0, action)

  assert.deepEqual(previewBattleAction(drawn, 0, drawn.randomState, action), next)
  assert.equal(next.players[0].mana, 0)
  assert.equal(next.players[0].deck.length, own.deck.length - 2)
  assert.equal(next.players[0].hand.length, own.hand.length + 1)
  assert.equal(entry.costAdjustment, undefined)
})

test('소모전은 희생을 포함하되 유폐, 퇴각, 사망 방지로 살아남은 하수인은 세지 않는다', () => {
  const state = scenario(ATTRITION)
  const player = state.players[0]
  const protectedUnit = addUnit(state, 0, 'principia-engineer-heart-spark')
  protectedUnit.equipment = [{ instanceId: state.nextInstanceId++, cardId: 'principia-engineer-heart-jacket' }]
  markUnitForDeath(protectedUnit)
  collectDeaths(state)
  for (const to of ['exile', 'hand']) {
    const unit = addUnit(state, 0, 'emp-recruit')
    assert.ok(moveCard(state, 0, unit.instanceId, { type: 'moveCard', to }))
  }
  assert.equal(cost(state), 5)

  const munak = { instanceId: state.nextInstanceId++, cardId: 'emp-munak' }
  player.hand.push(munak)
  addUnit(state, 0, 'emp-guard')
  const next = play(state, munak.instanceId, 2)

  assert.equal(cost(next), 3)
  assert.equal(cost(pass(next)), 5)
})

test('소모전은 양쪽 사망을 따로 세고 비용 고정과 합산한 뒤 최저 비용을 지킨다', () => {
  const state = scenario(ATTRITION)
  const [player, enemy] = state.players
  enemy.hand.push({ instanceId: state.nextInstanceId++, cardId: ATTRITION })
  markUnitForDeath(addUnit(state, 1, 'emp-guard'))
  for (let i = 0; i < 6; i++) markUnitForDeath(addUnit(state, 0, 'emp-guard'))
  collectDeaths(state)

  assert.equal(cost(state), 0)
  assert.equal(cost(state, 1), 4)
  state.costModifiers = [{ owner: 0, modifier: { operation: 'set', amount: 8 } }]
  assert.equal(cost(state), 2)
  player.hand[0].minimumCost = 3
  assert.equal(cost(state), 3)
  assert.equal(cost(pass(state), 1), 5)
})

test('분골쇄신은 선택한 하수인의 현재 생명력만 공격력으로 전환하고 보호막과 연결을 유지한다', () => {
  for (const health of [5, 3, 1]) {
    const state = scenario(SHATTER)
    const target = addUnit(state, 0, 'emp-royal-guard-captain', ['shield'])
    const ally = addUnit(state, 0, 'emp-recruit')
    const enemy = addUnit(state, 1, 'emp-guard')
    target.health = health
    target.links = [ally.instanceId]
    ally.links = [target.instanceId]

    const actions = plays(state)
    const targets = actions.map(action => action.choices['effects/0'])
    assert.deepEqual(targets, [target.instanceId, ally.instanceId])
    const next = applyBattleAction(state, 0, actions[0])
    const [changed, other] = next.players[0].board

    assert.deepEqual(previewBattleAction(state, 0, state.randomState, actions[0]), next)
    assert.deepEqual([changed.attack, changed.health, changed.maxHealth], [3 + health - 1, 1, 5])
    assert.equal(next.players[0].mana, 8)
    assert.ok(changed.tags.includes('shield'))
    assert.deepEqual(changed.links, target.links)
    assert.deepEqual([other.attack, other.health], [ally.attack, ally.health])
    assert.equal(next.players[1].board[0].health, enemy.health)
    assert.ok(!next.history.some(event => event.kind === 'unitDamage'))
  }
})
