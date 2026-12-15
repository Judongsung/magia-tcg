import assert from 'node:assert/strict'
import test from 'node:test'
import { officialCardsById } from '../../src/catalog/cards/index.ts'
import { BATTLE_RULES } from '../../src/constants/battle/rules.ts'
import { applyBattleAction, legalBattleActions, previewBattleAction } from '../../src/game/battle/index.ts'
import { placeUnit } from '../../src/game/battle/board/board.ts'
import { leaveBoard } from '../../src/game/battle/board/zones.ts'
import { matchesUnit } from '../../src/game/battle/resolution/conditions.ts'
import { validDefinitionEffects } from '../../src/game/cards/validateEffect.ts'
import { play } from '../helpers/actions.mjs'
import { addUnit, scenario } from '../helpers/scenario.mjs'

test('공물은 현재 비용 4 이상인 카드만 선택해 버리고 두 장을 뽑은 뒤 광신도를 생성한다', () => {
  const state = scenario('cult-offering')
  const player = state.players[0]
  const [spell] = player.hand
  const choices = () => legalBattleActions(state, 0).filter(action => action.instanceId === spell.instanceId)
  const cheap = { cardId: 'krapadila-open-brazier', instanceId: state.nextInstanceId++, costAdjustment: -1 }
  const eligible = { cardId: 'krapadila-flame-bearer', instanceId: state.nextInstanceId++, costAdjustment: 1 }
  const other = { cardId: 'krapadila-high-priest', instanceId: state.nextInstanceId++ }

  player.mana = 3
  player.hand.push(cheap)
  assert.deepEqual(choices(), [])
  player.hand.push(eligible, other)
  const actions = choices()
  assert.deepEqual(actions.map(action => action.choices['effects/0']), [eligible.instanceId, other.instanceId])

  const next = applyBattleAction(state, 0, actions[0])
  const after = next.players[0]
  assert.deepEqual(next, previewBattleAction(state, 0, state.randomState, actions[0]))
  assert.equal(after.mana, 0)
  assert.deepEqual(after.graveyard, [spell, eligible])
  assert.deepEqual(after.hand.slice(0, -1), [cheap, other, ...player.deck.slice(-2).reverse()])
  assert.equal(after.hand.at(-1).cardId, 'cult-fanatic')
  assert.equal(after.hand.at(-1).discardAtTurnEnd, undefined)
  assert.deepEqual(after.deck, player.deck.slice(0, -2))
})

test('미리암이 비용 4인 주문을 3으로 낮추면 공물로 버릴 수 없고 미리암이 떠나면 다시 선택할 수 있다', () => {
  const state = scenario('cult-offering')
  const player = state.players[0]
  const [offering] = player.hand
  const spell = { cardId: 'krapadila-open-brazier', instanceId: state.nextInstanceId++ }
  const unit = { cardId: 'krapadila-scale-priest', instanceId: state.nextInstanceId++ }
  const targets = () => legalBattleActions(state, 0).filter(action => action.instanceId === offering.instanceId)
    .map(action => action.choices['effects/0'])

  player.hand.push(spell)
  assert.deepEqual(targets(), [spell.instanceId])
  placeUnit(state, 0, 0, { cardId: 'tower-miriam', instanceId: state.nextInstanceId++ })
  assert.deepEqual(targets(), [])
  player.hand.push(unit)
  assert.deepEqual(targets(), [unit.instanceId])
  leaveBoard(state, 0, 0)
  assert.deepEqual(targets(), [spell.instanceId, unit.instanceId])
})

test('패가 가득 차면 공물과 버린 카드의 두 자리만 채우고 생성한 광신도는 무덤으로 보낸다', () => {
  const state = scenario('cult-offering')
  const player = state.players[0]
  const discarded = { cardId: 'krapadila-open-brazier', instanceId: state.nextInstanceId++ }
  player.hand.push(discarded)
  while (player.hand.length < BATTLE_RULES.HAND_LIMIT) player.hand.push({ cardId: 'emp-recruit', instanceId: state.nextInstanceId++ })

  const after = play(state).players[0]
  assert.equal(after.hand.length, BATTLE_RULES.HAND_LIMIT)
  assert.deepEqual(after.graveyard.slice(0, -1), [player.hand[0], discarded])
  assert.equal(after.graveyard.at(-1).cardId, 'cult-fanatic')
  assert.deepEqual(after.deck, player.deck.slice(0, -2))
})

test('비용 하한과 상한은 경계를 포함하며 잘못된 범위를 거부한다', () => {
  const state = scenario('cult-offering')
  const unit = addUnit(state, 0, 'krapadila-scale-priest')
  const valid = filter => validDefinitionEffects([{ type: 'moveCard', trigger: 'onPlay',
    target: 'chosenFriendlyHandCard', to: 'graveyard', filter }], 'effects')

  assert.ok(valid({ minCost: 4, maxCost: 4 }))
  assert.ok(matchesUnit(state, unit, { minCost: 4, maxCost: 4 }))
  assert.ok(!matchesUnit(state, unit, { minCost: 5 }))
  for (const filter of [{ minCost: -1 }, { minCost: 1.5 }, { minCost: 4, maxCost: 3 }]) assert.ok(!valid(filter))
})

test('주술이 깃든 부적은 자신을 제외한 수집 가능 교단 카드 세 장 중 고른 한 장만 생성한다', () => {
  const state = scenario('cult-enchanted-charm')
  state.players[0].mana = 1

  for (let seed = 1; seed <= 32; seed++) {
    state.randomState = seed
    const pending = play(state)
    const choices = legalBattleActions(pending, 0)
    const offers = choices.map(action => action.choices['effects/0'])

    assert.equal(pending.players[0].mana, 0)
    assert.equal(choices.length, 3)
    assert.equal(new Set(offers).size, 3)
    for (const id of offers) {
      const card = officialCardsById.get(id)
      assert.equal(card.faction, 'cult')
      assert.notEqual(card.collectible, false)
      assert.notEqual(id, 'cult-enchanted-charm')
    }
    const done = applyBattleAction(pending, 0, choices[1])
    assert.deepEqual(done.players[0].hand.map(card => card.cardId), [offers[1]])
    assert.deepEqual(done.players[0].deck, state.players[0].deck)
  }
})
