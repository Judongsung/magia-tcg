import assert from 'node:assert/strict'
import test from 'node:test'
import { cardsById } from '../../src/game/cards/registry.ts'
import { COMBAT_TAGS } from '../../src/constants/battle/rules.ts'
import { dealDamage } from '../../src/game/battle/combat/damage.ts'
import { DAMAGE_KIND } from '../../src/constants/battle/mechanics.ts'
import { applyBattleAction, legalBattleActions } from '../../src/game/battle/index.ts'
import { moveCard } from '../../src/game/battle/board/zones.ts'
import { scenario, addUnit } from '../helpers/scenario.mjs'
import { play, pass, place } from '../helpers/actions.mjs'

test('모신의 대망 직조 완료 후 아군과 직접 연결된 적만 연결 수와 무관하게 공격력을 1 잃는다', () => {
  let state = play(scenario('seria-grand-web-project'))
  const [a, b, c] = Array.from({ length: 3 }, () => addUnit(state, 0, 'emp-guard'))
  const [first, second, third, fourth] = Array.from({ length: 4 }, () => addUnit(state, 1, 'emp-guard'))
  third.links = [fourth.instanceId]
  fourth.links = [third.instanceId]

  function link(ally, enemy) {
    const spell = { cardId: 'seria-duel-web', instanceId: state.nextInstanceId++ }
    state.players[0].hand.push(spell)
    const action = legalBattleActions(state, 0).find(candidate => candidate.instanceId === spell.instanceId
      && candidate.choices.ally === ally.instanceId && candidate.choices.enemy === enemy.instanceId)

    assert.ok(action)
    state = applyBattleAction(state, 0, action)
  }

  const attacks = owner => state.players[owner].board.filter(Boolean).map(unit => unit.attack)
  link(a, first)
  link(b, first)
  assert.deepEqual(attacks(1), [2, 2, 2, 2])
  const draw = state.players[0].deck.at(-1)
  link(b, second)
  assert.ok(state.players[0].project.completed)
  assert.ok(state.players[0].hand.some(entry => entry.cardId === 'seria-mother-thread'))
  assert.ok(state.players[0].hand.some(entry => entry.instanceId === draw.instanceId))
  assert.deepEqual(attacks(0), [2, 2, 2])
  assert.deepEqual(attacks(1), [1, 1, 2, 2])

  state = pass(pass(state))
  link(c, third)
  assert.deepEqual(attacks(1), [1, 1, 1, 2])
  moveCard(state, 0, a.instanceId, { to: 'hand' })
  assert.deepEqual(attacks(1), [1, 1, 1, 2])
  moveCard(state, 0, b.instanceId, { to: 'hand' })
  assert.deepEqual(attacks(1), [2, 2, 1, 2])
})

test('장송 고치 직조자는 출전 효과로 실제 소환한 실거미와만 연결된다', () => {
  for (const space of [2, 1, 0]) {
    const state = scenario('seria-funeral-cocoon')
    const board = state.players[0].board

    for (let index = 0; index < board.length - 1 - space; index++) addUnit(state, 0, 'seria-silk-token')

    const slot = board.indexOf(null)
    let next = play(state, undefined, slot)

    for (let index = 0; index < space; index++) next = place(next, slot + index + 1)

    const units = next.players[0].board
    const weaver = units[slot]
    const spiders = units.slice(slot + 1)

    assert.equal(next.pendingSummon, null)
    assert.equal(spiders.length, space)
    assert.deepEqual([...(weaver.links ?? [])].sort(), spiders.map(unit => unit.instanceId).sort())
    for (const spider of spiders) {
      assert.equal(spider.cardId, 'seria-silk-token')
      assert.deepEqual(spider.links, [weaver.instanceId])
    }
    assert.ok(units.slice(0, slot).every(unit => !unit.links?.length))
  }
})

test('세리아 출전 직후 연결된 신병은 2/3이 되고 곧바로 2피해를 준다', () => {
  const state = scenario('seria-goddess')
  const recruit = addUnit(state, 0, 'emp-recruit')
  const summoned = play(state)
  const [ally, seria] = summoned.players[0].board
  const base = cardsById.get(seria.cardId)

  assert.deepEqual(ally.links, [seria.instanceId])
  assert.deepEqual([ally.attack, ally.health, ally.maxHealth], [2, 3, 3])
  assert.deepEqual([seria.attack, seria.maxHealth], [base.attack, base.health])

  const attacked = applyBattleAction(summoned, 0, { type: 'attack', attackerId: recruit.instanceId, target: 'hero' })

  assert.equal(attacked.players[1].health, summoned.players[1].health - 2)
})

test('세리아 출전 후 적과 연결된 아군도 즉시 강화되며 세리아가 죽으면 강화가 해제된다', () => {
  const state = scenario('seria-duel-web')
  const seria = addUnit(state, 0, 'seria-goddess', ['taunt'])
  const ally = addUnit(state, 0, 'emp-recruit')
  const enemy = addUnit(state, 1, 'emp-recruit')
  const guard = addUnit(state, 1, 'emp-guard')

  seria.health = 1

  const web = legalBattleActions(state, 0).find(action => action.type === 'cast'
    && action.choices.ally === ally.instanceId && action.choices.enemy === enemy.instanceId)
  const linked = applyBattleAction(state, 0, web)
  const linkedAlly = linked.players[0].board[1]

  assert.deepEqual([linkedAlly.attack, linkedAlly.maxHealth], [2, 3])
  assert.deepEqual([linked.players[1].board[0].attack, linked.players[1].board[0].maxHealth], [1, 2])

  const after = applyBattleAction(pass(linked), 1, { type: 'attack', attackerId: guard.instanceId, target: seria.instanceId })
  const survivingAlly = after.players[0].board[1]

  assert.equal(after.players[0].board[0], null)
  assert.deepEqual(survivingAlly.links, [enemy.instanceId])
  assert.deepEqual([survivingAlly.attack, survivingAlly.health, survivingAlly.maxHealth], [1, 2, 2])
})

test('연결은 원래 대상이 죽는 피해도 분산하고 사망한 하수인의 연결을 제거한다', () => {
  const state = scenario('neutral-missile')
  const guard = addUnit(state, 1, 'emp-guard')
  const ally = addUnit(state, 1, 'emp-guard')

  guard.links = [ally.instanceId]
  ally.links = [guard.instanceId]

  const action = legalBattleActions(state, 0).find(action => action.choices?.['effects/0'] === guard.instanceId)
  const spread = applyBattleAction(state, 0, action)

  assert.deepEqual(spread.players[1].board.slice(0, 2).map(unit => unit.health), [3, 3])
  guard.health = 1

  const lethal = applyBattleAction(state, 0, action)

  assert.equal(lethal.players[1].board[0], null)
  assert.equal(lethal.players[1].board[1].health, 3)
  assert.deepEqual(lethal.players[1].board[1].links, [])
})

test('연결은 피해를 균등하게 나누고 현재 생명력과 화면 칸 순서로 나머지를 배정한다', () => {
  const state = scenario('neutral-missile')
  const target = addUnit(state, 1, 'emp-guard')
  const leftAlly = addUnit(state, 1, 'emp-guard')
  const rightAlly = addUnit(state, 1, 'emp-guard')
  const indirect = addUnit(state, 1, 'emp-guard')
  const enemy = addUnit(state, 0, 'emp-guard')

  target.links = [rightAlly.instanceId, leftAlly.instanceId]
  leftAlly.links = [target.instanceId, indirect.instanceId]
  rightAlly.links = [target.instanceId, enemy.instanceId]
  indirect.links = [leftAlly.instanceId]
  enemy.links = [rightAlly.instanceId]
  target.health = 2
  leftAlly.health = leftAlly.maxHealth = 5
  rightAlly.health = 3
  rightAlly.maxHealth = 6

  function hit(amount, change = () => {}, spread = true, recipient = target) {
    const next = structuredClone(state)

    change(next.players[1].board)
    dealDamage(next, 0, enemy.instanceId, recipient.instanceId, amount, DAMAGE_KIND.EFFECT, spread)

    return [...next.players[1].board.slice(0, 4), next.players[0].board[0]].map(unit => unit.health)
  }

  assert.deepEqual(hit(1), [2, 4, 3, 4, 4])
  assert.deepEqual(hit(2), [2, 4, 2, 4, 4])
  assert.deepEqual(hit(3), [1, 4, 2, 4, 4])
  assert.deepEqual(hit(5), [1, 3, 1, 4, 4])
  assert.deepEqual(hit(1, board => { board[2].health = 5 }), [2, 4, 5, 4, 4])
  assert.deepEqual(hit(1, board => { board[0].health = board[0].maxHealth = 6 }), [5, 5, 3, 4, 4])
  assert.deepEqual(hit(2, undefined, true, rightAlly), [1, 5, 2, 4, 4])
  assert.deepEqual(hit(2, board => { board[0].tags.push(COMBAT_TAGS.SHIELD) }), [2, 5, 3, 4, 4])
  assert.deepEqual(hit(2, undefined, false), [0, 5, 3, 4, 4])
  assert.deepEqual(hit(9), [0, 1, 0, 4, 4])
  assert.deepEqual(hit(20), [0, 0, 0, 4, 4])
})

test('연결 피해의 초과분은 생존자끼리 다시 나누고 각 하수인은 한 번만 피해를 받는다', () => {
  const state = scenario('neutral-missile')
  const source = addUnit(state, 0, 'emp-guard')
  const target = addUnit(state, 1, 'seria-goddess')
  const ally = addUnit(state, 1, 'emp-guard')
  const spider = addUnit(state, 1, 'seria-silk-token')

  target.links = [ally.instanceId, spider.instanceId]
  ally.links = [target.instanceId]
  spider.links = [target.instanceId]
  target.health = 6
  spider.health = 1

  assert.equal(dealDamage(state, 0, source.instanceId, target.instanceId, 9, DAMAGE_KIND.COMBAT), 9)
  assert.deepEqual([target.health, ally.health, spider.health], [2, 0, 0])
  assert.deepEqual(state.history.filter(event => event.kind === 'unitDamage').map(event => event.amount), [4, 1, 4])
  assert.equal(state.events.filter(event => event.trigger === 'onTakeDamage').length, 3)
})

test('재분배 중 초과 피해가 다시 생기면 마지막 생존자가 남은 피해를 받는다', () => {
  const state = scenario('neutral-missile')
  const source = addUnit(state, 0, 'emp-guard')
  const [target, ally, spider] = [9, 6, 1].map(health => {
    const unit = addUnit(state, 1, 'emp-guard')
    unit.health = unit.maxHealth = health

    return unit
  })

  target.links = [ally.instanceId, spider.instanceId]
  ally.links = [target.instanceId]
  spider.links = [target.instanceId]

  // 5/5/5 → 7/7/1 → 8/6/1
  assert.equal(dealDamage(state, 0, source.instanceId, target.instanceId, 15), 15)
  assert.deepEqual([target.health, ally.health, spider.health], [1, 0, 0])
})

test('보호막과 피해 감소로 막은 양은 연결 초과 피해로 넘어가지 않는다', () => {
  const state = scenario('neutral-missile')
  const source = addUnit(state, 0, 'emp-guard')
  const target = addUnit(state, 1, 'emp-guard')
  const ally = addUnit(state, 1, 'emp-guard')

  target.links = [ally.instanceId]
  ally.links = [target.instanceId]
  ally.health = 1
  ally.tags.push(COMBAT_TAGS.SHIELD)
  assert.equal(dealDamage(state, 0, source.instanceId, target.instanceId, 4), 2)
  assert.deepEqual([target.health, ally.health, ally.tags], [2, 1, []])

  target.health = 4
  ally.damageReduction = 1
  assert.equal(dealDamage(state, 0, source.instanceId, target.instanceId, 6), 5)
  assert.deepEqual([target.health, ally.health], [0, 0])
})
