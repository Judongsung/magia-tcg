import assert from 'node:assert/strict'
import test from 'node:test'
import { BATTLE_EVENT } from '../../src/constants/battle/events.ts'
import { DAMAGE_KIND } from '../../src/constants/battle/mechanics.ts'
import { BATTLE_ACTION, BATTLE_RULES, HERO_TARGET } from '../../src/constants/battle/rules.ts'
import { cardsById } from '../../src/game/cards/registry.ts'
import { decks } from '../../src/catalog/decks/index.ts'
import { chooseStandardAction } from '../../src/game/ai/strategies/standard.ts'
import { applyBattleAction, createBattle, legalBattleActions } from '../../src/game/battle/index.ts'
import { dealDamage } from '../../src/game/battle/combat/damage.ts'
import { drawCards } from '../../src/game/battle/turn/drawCards.ts'
import { addUnit, scenario } from '../helpers/scenario.mjs'
import { play } from '../helpers/actions.mjs'

const hanna = decks.find(deck => deck.id === 'hellfire-hanna')
const pair = [decks[0], hanna]

for (const [cardId, targetOwner] of [
  ['hanna-cell-magician', 0], ['hanna-prison-merchant', 0], ['hanna-doomed-standin', 1],
]) {
  test(`${cardId}의 후속 효과는 대상이 유폐 공간으로 이동했을 때만 발동한다`, () => {
    const card = cardsById.get(cardId)
    const targets = ['emp-recruit', 'sample-iron-mountain']

    if (targetOwner === 1) targets.push('bloodline-natalia')

    for (const targetId of targets) {
      const state = scenario(cardId)
      const target = addUnit(state, targetOwner, targetId, cardsById.get(targetId).tags)
      const entered = play(state, state.players[0].hand[0].instanceId, 1)
      const choice = legalBattleActions(entered, 0).find(action => action.type === BATTLE_ACTION.SELECT_EFFECT
        && Object.values(action.choices).includes(target.instanceId))

      assert.ok(choice, targetId)

      const result = applyBattleAction(entered, 0, choice)
      const player = result.players[0]
      const victim = result.players[targetOwner]
      const source = player.board[1]
      const exiled = targetId === 'emp-recruit'

      assert.equal(victim.exile.some(entry => entry.instanceId === target.instanceId), exiled, targetId)
      if (targetId === 'bloodline-natalia') assert.ok(victim.graveyard.some(entry => entry.instanceId === target.instanceId))
      if (cardId === 'hanna-cell-magician') {
        const bonus = exiled ? 2 : 0

        assert.deepEqual([source.attack, source.health], [card.attack + bonus, card.health + bonus], targetId)
      } else if (cardId === 'hanna-prison-merchant') {
        assert.equal(player.hand.length, exiled ? 2 : 0, targetId)
      } else {
        assert.equal(player.exile.some(entry => entry.cardId === cardId), exiled, targetId)
        assert.equal(source?.cardId, exiled ? undefined : cardId, targetId)
      }
    }
  })
}

test('만화경은 상대 턴의 첫 피해만 막고 한나 자신의 턴에는 발동하지 않는다', () => {
  const state = scenario('emp-recruit', pair)
  const attacker = addUnit(state, 0, 'emp-recruit')
  const health = state.players[1].health
  const attack = { type: BATTLE_ACTION.ATTACK, attackerId: attacker.instanceId, target: HERO_TARGET }
  const blocked = applyBattleAction(state, 0, attack)

  assert.throws(() => createBattle([hanna, decks[0]], { seed: 44 }), /Opponent-only hero/)
  assert.equal(blocked.players[1].heroId, 'hero-hanna')
  assert.equal(blocked.players[1].health, health)
  assert.ok(blocked.history.some(event => event.kind === BATTLE_EVENT.HERO_DAMAGE_PREVENTED && event.amount === attacker.attack))
  assert.equal(dealDamage(blocked, 0, attacker.instanceId, HERO_TARGET, 3), 3)

  const next = applyBattleAction(blocked, 0, { type: BATTLE_ACTION.END_TURN })

  assert.equal(dealDamage(next, 0, attacker.instanceId, HERO_TARGET, 2, DAMAGE_KIND.POISON), 2)

  const nextOpponentTurn = applyBattleAction(next, 1, { type: BATTLE_ACTION.END_TURN })

  assert.equal(dealDamage(nextOpponentTurn, 0, attacker.instanceId, HERO_TARGET, 2), 0)
  assert.equal(nextOpponentTurn.players[1].health, health - 5)
})

test('상대 턴에 탈진 피해를 한 번 막아도 자기 턴에는 누적된 탈진 피해를 받는다', () => {
  const state = scenario('emp-recruit', pair)
  const player = state.players[1]
  const health = player.health

  player.deck = []
  drawCards(state, 1, 1)

  assert.equal(player.fatigue, 1)
  assert.equal(player.health, health)
  assert.equal(state.history.at(-1).kind, BATTLE_EVENT.HERO_DAMAGE_PREVENTED)

  const afterDraw = applyBattleAction(state, 0, { type: BATTLE_ACTION.END_TURN })

  assert.equal(afterDraw.players[1].fatigue, 2)
  assert.equal(afterDraw.players[1].health, health - 2)
  assert.equal(afterDraw.history.at(-1).kind, BATTLE_EVENT.FATIGUE)
})

test('AI는 한나의 첫 피해 방어를 소모한 뒤 영웅을 처치할 수 있다', () => {
  const state = scenario('emp-recruit', pair)

  state.players[0].hand = []
  state.players[0].mana = 0
  state.players[1].health = 1
  addUnit(state, 0, 'emp-recruit')
  addUnit(state, 0, 'emp-recruit')

  const first = chooseStandardAction(state, 0)

  assert.equal(first.type, BATTLE_ACTION.ATTACK)

  const afterBlock = applyBattleAction(state, 0, first)
  const second = chooseStandardAction(afterBlock, 0)

  assert.equal(afterBlock.players[1].health, 1)
  assert.equal(applyBattleAction(afterBlock, 0, second).result.winner, 0)
})

test('만화경은 마나 4로 비용 4 이하의 유폐된 아군 하수인을 빈 칸에 배치한다', () => {
  const state = applyBattleAction(scenario('emp-recruit', pair), 0, { type: BATTLE_ACTION.END_TURN })
  const player = state.players[1]
  const ally = { cardId: 'hanna-cell-magician', instanceId: state.nextInstanceId++ }
  const expensive = { cardId: 'hanna-empty-cell-warden', instanceId: state.nextInstanceId++ }
  const spell = { cardId: 'hanna-stage-door', instanceId: state.nextInstanceId++ }
  const enemy = { cardId: 'emp-recruit', instanceId: state.nextInstanceId++ }
  const powers = () => legalBattleActions(state, 1).filter(action => action.type === BATTLE_ACTION.POWER)

  state.deferOpponentChoices = true
  state.players[0].exile.push(enemy)
  player.exile.push(expensive, spell)
  player.mana = 4
  assert.deepEqual(powers(), [])

  player.exile.push(ally)
  player.mana = 3
  assert.deepEqual(powers(), [])

  player.mana = 4
  const [action, ...otherActions] = powers()

  assert.deepEqual(otherActions, [])
  assert.deepEqual(Object.values(action.choices), [ally.instanceId])

  const pending = applyBattleAction(state, 1, action)
  const slot = BATTLE_RULES.BOARD_SLOTS - 1
  const placed = applyBattleAction(pending, 1, { type: BATTLE_ACTION.PLACE_SUMMON, slot })

  assert.equal(pending.players[1].mana, 0)
  assert.equal(placed.players[1].board[slot].instanceId, ally.instanceId)
  assert.deepEqual(placed.players[1].exile, [expensive, spell])
  assert.equal(placed.players[1].powerUsed, true)

  for (let index = 0; index < BATTLE_RULES.BOARD_SLOTS; index++) addUnit(state, 1, 'emp-recruit')

  assert.deepEqual(powers(), [])
})
