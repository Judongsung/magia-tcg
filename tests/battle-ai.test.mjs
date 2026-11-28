import assert from 'node:assert/strict'
import test from 'node:test'
import { decks } from '../src/data/decks/index.ts'
import { applyBattleAction, createBattle } from '../src/game/battle/index.ts'
import { chooseStandardAction, decisionOwner } from '../src/game/ai/standard.ts'
import { planningPosition } from '../src/game/ai/planning.ts'
import { chooseMulligan } from '../src/game/ai/mulligan.ts'
import { addUnit, scenario } from './scenario.mjs'

function enemyTurn(hero) {
  const state = scenario('emp-recruit')

  state.deferOpponentChoices = true
  state.active = 1
  state.players[1].heroId = hero
  state.players[1].mana = 2
  state.players[1].hand = []

  return state
}

test('장비 덱은 장착할 하수인과의 조합에 따라 같은 장비의 멀리건을 바꾼다', () => {
  const player = {
    deckId: 'deck-empire-arsenal',
    hand: [{ instanceId: 1, cardId: 'emp-blade' }, { instanceId: 2, cardId: 'emp-pyeonggang' }],
  }

  assert.ok(chooseMulligan(player).replace.includes(1))

  player.hand[1].cardId = 'emp-recruit'
  assert.ok(!chooseMulligan(player).replace.includes(1))
})

test('표준 AI는 보호막이 있는 사본 대신 실제로 처치할 수 있는 하수인에게 피해를 준다', () => {
  const state = enemyTurn('hero-moses')
  const shielded = addUnit(state, 0, 'emp-recruit', ['shield'])
  const exposed = addUnit(state, 0, 'emp-recruit')

  shielded.health = exposed.health = 1

  const before = structuredClone(state)
  const action = chooseStandardAction(state, 1)
  const after = applyBattleAction(state, 1, action)

  assert.equal(action.type, 'hero-power')
  assert.equal(after.players[0].board[1], null)
  assert.ok(after.players[0].board[0].tags.includes('shield'))
  assert.deepEqual(state, before)
  assert.deepEqual(chooseStandardAction(state, 1), action)
})

test('상대의 숨은 손패와 양쪽 덱 순서가 달라도 같은 수를 고르고 즉시 승리를 우선한다', () => {
  const state = enemyTurn('hero-moses')
  const attacker = addUnit(state, 1, 'emp-recruit')

  state.players[0].health = attacker.attack

  const hidden = structuredClone(state)

  hidden.players[0].hand[0].cardId = 'emp-pyeonggang'
  for (const player of hidden.players) player.deck.reverse()

  assert.deepEqual(planningPosition(state, 1), planningPosition(hidden, 1))

  const action = chooseStandardAction(hidden, 1)

  assert.deepEqual(action, { type: 'attack', attackerId: attacker.instanceId, target: 'hero' })
  assert.equal(applyBattleAction(state, 1, action).result.winner, 1)
})

test('효과로 대기 중인 소환은 현재 턴보다 실제 선택권을 우선한다', () => {
  const state = enemyTurn('hero-pyeonggang')
  const placed = applyBattleAction(state, 1, { type: 'hero-power' })

  placed.active = 0
  assert.equal(decisionOwner(placed), 1)
  assert.equal(chooseStandardAction(placed, 0), undefined)

  const choice = chooseStandardAction(placed, 1)
  const resolved = applyBattleAction(placed, 1, choice)

  assert.equal(choice.type, 'place-summon')
  assert.equal(resolved.players[1].board[choice.slot].cardId, 'emp-recruit')
  assert.equal(decisionOwner(resolved), 0)
})

test('공식 덱 22종이 멀리건부터 마지막 행동까지 표준 AI로 대전을 완주한다', () => {
  for (const [index, deck] of decks.entries()) {
    const pair = [deck, decks[(index + 1) % decks.length]]
    let state = createBattle(pair, { seed: 44 + index, deferOpponentChoices: true })

    for (const owner of [0, 1]) state = applyBattleAction(state, owner, chooseStandardAction(state, owner))
    for (let step = 0; step < 1500 && !state.result; step++) {
      const owner = decisionOwner(state)
      const action = chooseStandardAction(state, owner)

      assert.ok(action, deck.id)
      assert.notEqual(action.type, 'surrender')
      state = applyBattleAction(state, owner, action)
    }

    assert.ok(state.result, deck.id)
    assert.ok(state.history.some(entry => entry.kind === 'attack' && entry.owner === 1), deck.id)
  }
})
