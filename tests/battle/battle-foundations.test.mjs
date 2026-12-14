import assert from 'node:assert/strict'
import test from 'node:test'
import { cardsById, registerBattleCards } from '../../src/game/cards/registry.ts'
import { applyBattleAction, previewBattleAction } from '../../src/game/battle/index.ts'
import { placeUnit } from '../../src/game/battle/board/board.ts'
import { moveCard } from '../../src/game/battle/board/zones.ts'
import { effectiveCardCost } from '../../src/game/battle/cards/cardCost.ts'
import { runEffects } from '../../src/game/battle/resolution/runEffects.ts'
import { drawCards } from '../../src/game/battle/turn/drawCards.ts'
import { scenario } from '../helpers/scenario.mjs'

test('프리뷰마다 기록과 전장을 독립적으로 복사하고 내부의 공유 참조는 보존한다', () => {
  const state = scenario('system-second-mana')
  const subject = { type: 'card', id: 'emp-recruit', owner: 0 }
  state.history.push({ kind: 'sample', turn: 1, owner: 0, source: subject, targets: [subject] })
  state.players[0].summonedByCard = JSON.parse('{"__proto__":2}')

  const index = state.history.length - 1
  const action = { type: 'mana-token', instanceId: state.players[0].hand[0].instanceId }
  const seed = state.randomState + 1
  const first = previewBattleAction(state, 0, seed, action)
  const second = previewBattleAction(state, 0, seed, action)

  assert.deepEqual(first, applyBattleAction({ ...state, randomState: seed }, 0, action))
  assert.equal(first.history[index].source, first.history[index].targets[0])
  first.history[index].source.id = 'modified'
  first.players[0].summonedByCard.__proto__++
  assert.equal(second.history[index].source.id, 'emp-recruit')
  assert.equal(state.history[index].source.id, 'emp-recruit')
  assert.equal(state.players[0].summonedByCard.__proto__, 2)
  assert.equal(second.players[0].summonedByCard.__proto__, 2)
  assert.equal(state.players[0].hand.length, 1)
})

test('프리뷰에서 지원하지 않는 값은 필드명과 자료형을 담은 오류를 낸다', () => {
  const state = scenario('system-second-mana')
  const action = { type: 'mana-token', instanceId: state.players[0].hand[0].instanceId }

  for (const [value, type] of [[new Set(), 'Set'], [new Map(), 'Map'], [Symbol(), 'symbol'], [() => 1, 'function']]) {
    state.players[0].stats.example = value
    assert.throws(() => previewBattleAction(state, 0, state.randomState, action), {
      name: 'TypeError', message: `Unsupported battle preview field 'example': ${type}`,
    })
  }
})

function unitWithDiscountedCopy(cost) {
  const id = `test-discounted-copy-${cost}`

  return { id, faction: 'neutral', type: 'unit', cost, attack: 1, health: 1, tags: [], collectible: false, effects: [
    { trigger: 'onEnter', type: 'createAdjustedCard', cardSource: 'self', side: 'friendly', zone: 'deck', amount: 1, shuffle: true,
      costReduction: 1, minimumCost: 1 },
  ] }
}

test('출전 복사본을 다시 내면 내 덱에 들어가는 새 복사본의 할인이 최소 비용 1까지 누적된다', t => {
  const card = unitWithDiscountedCopy(4)
  t.after(registerBattleCards([card]))
  let state = scenario(card.id)
  state.players[0].deck = []

  for (const [slot, expectedCost] of [3, 2, 1, 1].entries()) {
    const source = state.players[0].hand[0]
    source.statModifiers = [{ attack: 2, health: 2 }]
    const adjustment = source.costAdjustment
    state = applyBattleAction(state, 0, { type: 'summon', instanceId: source.instanceId, slot })
    const [copy] = state.players[0].deck

    assert.equal(copy.cardId, card.id)
    assert.notEqual(copy.instanceId, source.instanceId)
    assert.equal(copy.costAdjustment, (adjustment ?? 0) - 1)
    assert.equal(copy.statModifiers, undefined)
    assert.equal(source.costAdjustment, adjustment)
    drawCards(state, 0, 1)
    assert.equal(effectiveCardCost(state.players[0].hand[0], card, state, 0), expectedCost)
  }
})

test('출전 복사본은 무대 뒤의 대역이 부여한 할인은 계승하고 이번 사용만의 할인은 계승하지 않는다', t => {
  const card = unitWithDiscountedCopy(3)
  t.after(registerBattleCards([card]))

  for (const permanent of [true, false]) {
    const state = scenario(card.id)
    const player = state.players[0]
    const source = player.hand[0]
    player.deck = []

    if (permanent) {
      const double = { cardId: 'hanna-backstage-double', instanceId: state.nextInstanceId++ }
      placeUnit(state, 0, 0, double)
      assert.equal(moveCard(state, 0, double.instanceId, { to: 'exile' }), true)
      runEffects(state)
    } else {
      source.nextUseCostReduction = 1
    }

    assert.equal(effectiveCardCost(source, card, state, 0), 2)
    const played = applyBattleAction(state, 0, { type: 'summon', instanceId: source.instanceId, slot: 0 })
    const [copy] = played.players[0].deck

    assert.equal(copy.nextUseCostReduction, undefined)
    assert.equal(effectiveCardCost(copy, card, played, 0), permanent ? 1 : 2)
  }
})

test('정회원 총회 준비가 완료되면 생성한 현장 진압 명령 한 장만 0코스트가 된다', () => {
  const projectId = 'association-general-assembly-project'
  const reward = cardsById.get('association-field-order')
  let state = scenario(projectId)
  const player = state.players[0]

  player.hand.push({ cardId: reward.id, instanceId: state.nextInstanceId++ })
  for (let i = 0; i < 4; i++) player.hand.push({ cardId: 'emp-recruit', instanceId: state.nextInstanceId++ })

  state = applyBattleAction(state, 0, { type: 'start-project', instanceId: player.hand[0].instanceId })
  for (const [slot, unit] of state.players[0].hand.filter(card => card.cardId === 'emp-recruit').entries()) {
    state = applyBattleAction(state, 0, { type: 'summon', instanceId: unit.instanceId, slot })
  }

  assert.equal(state.players[0].project.completed, true)
  assert.deepEqual(state.players[0].hand.filter(card => card.cardId === reward.id)
    .map(card => effectiveCardCost(card, reward, state, 0)), [reward.cost, 0])
})
