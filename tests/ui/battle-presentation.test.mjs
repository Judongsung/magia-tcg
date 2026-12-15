import assert from 'node:assert/strict'
import test from 'node:test'
import { applyBattleAction, legalBattleActions } from '../../src/game/battle/index.ts'
import { cardsById, registerBattleCards } from '../../src/game/cards/registry.ts'
import { getGameText } from '../../src/locales/index.ts'
import { battleActionGroups } from '../../src/game/battle/actions.ts'
import { battleMotion, discardedInstanceIds } from '../../src/ui/battle/playback/battleMotion.ts'
import { resolveBattleAction } from '../../src/ui/battle/playback/battleResolution.ts'
import { nextEffectChoices, optionLabel, optionPrompt } from '../../src/ui/battle/input/effectChoices.ts'
import { BATTLE_RULES } from '../../src/constants/battle/rules.ts'
import { addUnit, scenario } from '../helpers/scenario.mjs'

function effectChoices(state, type, picked = {}, selected) {
  const group = [...battleActionGroups(state, 0)].find(group => group.actions[0]?.type === type)

  return nextEffectChoices(group, group?.actions[0], picked, state, selected)
}

test('단일 버리기는 가능한 사본을 고른 뒤 확정하고, 무작위 버리기는 패 선택을 열지 않는다', () => {
  const state = scenario('cult-offering')
  const original = { cardId: 'emp-guard', instanceId: state.nextInstanceId++ }
  const costly = { cardId: 'cult-special-offering', instanceId: state.nextInstanceId++ }
  state.players[0].hand.push(original, costly)
  const choose = selected => effectChoices(state, 'cast', {}, new Set(selected))

  assert.ok(choose([]).discard)
  assert.equal(choose([]).confirmed, undefined)
  assert.equal(choose([original.instanceId]).confirmed, undefined)
  const picked = choose([costly.instanceId]).confirmed
  assert.ok(picked)
  assert.ok(effectChoices(state, 'cast', picked).complete)

  const random = scenario('cult-test-of-faith')
  addUnit(random, 0, 'emp-guard')
  random.players[0].hand.push(costly)
  const target = effectChoices(random, 'cast')
  assert.ok(!target.discard)
  const result = applyBattleAction(random, 0, legalBattleActions(random, 0).find(action => action.type === 'cast'))
  assert.deepEqual(discardedInstanceIds(result.history), [costly.instanceId])
})

test('연소와 화로 개방은 버리기 창에서 각각 모든 카드와 화로 연료만 고를 수 있다', () => {
  for (const id of ['krapadila-flame-awakening', 'krapadila-open-brazier']) {
    const state = scenario(id)
    const cards = ['emp-guard', 'krapadila-undying-ember', 'krapadila-defiled-bastard']
      .map(cardId => ({ cardId, instanceId: state.nextInstanceId++ }))
    state.players[0].hand.push(...cards)
    const decision = effectChoices(state, 'cast')

    assert.ok(decision.discard)
    assert.ok(decision.confirmed)
    const allowed = id === 'krapadila-open-brazier' ? cards.slice(1) : cards
    assert.deepEqual(decision.options.map(option => option.value), allowed.map(card => card.instanceId))
  }
})

test('저주는 버리기를 확정한 뒤 적을 선택하며 적을 지정하기 전에는 카드가 사라지지 않는다', () => {
  const state = scenario('cult-curse')
  const enemy = addUnit(state, 1, 'emp-guard')
  const card = { cardId: 'emp-recruit', instanceId: state.nextInstanceId++ }
  state.players[0].hand.push(card)
  const selection = effectChoices(state, 'cast', {}, new Set([card.instanceId]))
  assert.ok(selection.discard)
  assert.ok(effectChoices(state, 'cast').confirmed)
  const target = effectChoices(state, 'cast', selection.confirmed)
  assert.ok(!target.discard)
  assert.equal(target.options[0].value, enemy.instanceId)
  assert.equal(target.complete, undefined)
  assert.equal(state.players[0].hand.length, 2)
  assert.deepEqual(discardedInstanceIds(state.history), [])
})

test('고해성사는 같은 이름의 카드도 버린 순서대로 각각 한 번씩 드로우 전에 보여준다', () => {
  const state = scenario('cult-confession')
  const cards = ['emp-guard', 'emp-guard', 'cult-shaman-yugram', 'emp-guard']
    .map(cardId => ({ cardId, instanceId: state.nextInstanceId++ }))
  state.players[0].hand.push(...cards)
  const ids = cards.slice(0, 3).map(card => card.instanceId)
  const selection = effectChoices(state, 'cast', {}, new Set(ids.toReversed()))
  assert.ok(selection.discard)
  assert.equal(selection.options.at(-1).unavailable, true)
  const action = effectChoices(state, 'cast', selection.confirmed).complete
  const { next, checkpoints } = resolveBattleAction(state, 0, action)

  assert.equal(checkpoints[0].drawnInstanceId, undefined)
  assert.deepEqual(discardedInstanceIds(checkpoints[0].state.history), ids)
  assert.deepEqual(discardedInstanceIds(next.history), ids)
  assert.ok(next.players[0].hand.some(card => card.instanceId === cards[3].instanceId))
})

test('턴 종료 버리기는 같은 이름으로 원래 패에 있던 카드와 새로 생성한 사본을 구분한다', () => {
  const state = scenario('cult-frenzied-festival')
  const original = { cardId: 'cult-fanatic', instanceId: state.nextInstanceId++ }
  state.players[0].hand.push(original)
  const cast = effectChoices(state, 'cast').complete
  const before = applyBattleAction(state, 0, cast)
  const { next } = resolveBattleAction(before, 0, { type: 'end-turn' })
  const discarded = discardedInstanceIds(next.history.slice(before.history.length))

  assert.deepEqual(discarded, before.players[0].hand.slice(1).map(card => card.instanceId))
  assert.deepEqual(next.players[0].hand, [original])
})

test('일반 드로우와 반복 드로우는 패에 들어온 순서대로 한 장씩 재생 상태를 기록한다', () => {
  for (const [cardId, count] of [['neutral-insight', 2], ['emp-total-war', 3], ['neutral-wandering-para', 3]]) {
    const state = scenario(cardId)
    const player = state.players[0]
    const cards = ['emp-recruit', 'emp-guard', 'neutral-insight'].map(cardId => ({ cardId, instanceId: state.nextInstanceId++ }))

    player.deck = [...cards].reverse()
    if (cardId === 'neutral-wandering-para') {
      for (let i = 0; i < BATTLE_RULES.HAND_LIMIT - count; i++) {
        player.hand.push({ cardId: 'emp-recruit', instanceId: state.nextInstanceId++ })
      }
    }
    const action = legalBattleActions(state, 0).find(action => action.instanceId === player.hand[0].instanceId)
    const { next, checkpoints } = resolveBattleAction(state, 0, action)
    const draws = checkpoints.filter(frame => frame.drawnInstanceId !== undefined)

    assert.deepEqual(draws.map(frame => frame.drawnInstanceId), cards.slice(0, count).map(entry => entry.instanceId), cardId)
    for (const [index, frame] of draws.entries()) {
      const drawn = frame.state.players[0].hand.filter(entry => cards.some(card => card.instanceId === entry.instanceId))

      assert.deepEqual(drawn, cards.slice(0, index + 1), cardId)
    }
    assert.deepEqual(next, applyBattleAction(state, 0, action), cardId)
  }
})

test('패가 가득 차 소각되는 카드와 탈진에는 패 진입 재생 상태를 기록하지 않는다', () => {
  for (const remaining of [1, 2]) {
    const state = scenario('neutral-insight')
    const player = state.players[0]

    while (player.hand.length < BATTLE_RULES.HAND_LIMIT) {
      player.hand.push({ cardId: 'emp-recruit', instanceId: state.nextInstanceId++ })
    }
    player.deck = Array.from({ length: remaining }, () => ({ cardId: 'emp-recruit', instanceId: state.nextInstanceId++ }))

    const action = legalBattleActions(state, 0).find(action => action.instanceId === player.hand[0].instanceId)
    const { next, checkpoints } = resolveBattleAction(state, 0, action)
    const draws = checkpoints.filter(frame => frame.drawnInstanceId !== undefined)

    assert.deepEqual(draws.map(frame => frame.drawnInstanceId), [player.deck.at(-1).instanceId])
    assert.equal(next.history.at(-1).kind, remaining === 1 ? 'fatigue' : 'burn')
    assert.deepEqual(next, applyBattleAction(state, 0, action))
  }
})

test('자동인형 ANN-7-77은 출전 기능 세 번을 독립적으로 선택하고 자신에게 적용한다', () => {
  const cardId = 'principia-automaton-ann-7-77'
  const state = scenario(cardId)
  const enemy = addUnit(state, 1, 'emp-recruit')
  const text = getGameText()
  const ability = text.cards[cardId]
  const expected = ['공격력 +3', '생명력 +3', '도발', '보호막', '속공']
  const slot = 0

  for (const [selections, attack, health, tags] of [
    [['attack', 'health', 'attack'], 10, 7, []],
    [['taunt', 'shield', 'rush'], 4, 4, ['taunt', 'shield', 'rush']],
  ]) {
    const { options, complete } = effectChoices(state, 'summon')
    assert.deepEqual(options, [])
    assert.equal(complete.slot, slot)
    let next = applyBattleAction(state, 0, complete)
    assert.equal(next.players[0].mana, state.players[0].mana - 7)
    assert.equal(next.players[0].board[slot].cardId, cardId)

    for (const [index, value] of selections.entries()) {
      const { options, complete } = effectChoices(next, 'select-effect')
      assert.equal(complete, undefined)
      assert.equal(optionPrompt(options[0], ability)?.text, '기능을 선택하세요.')
      assert.deepEqual(next.pendingChoice.step.context.repeatProgress, { current: index + 1, total: 3 })
      assert.deepEqual(options.map(option => optionLabel(option, text, ability).text), expected)
      const choice = options.find(option => option.value === value)
      const playerAttack = next.players[0].board[slot].attack
      const decision = effectChoices(next, 'select-effect', { [choice.key]: value })
      next = applyBattleAction(next, 0, decision.complete)
      assert.equal(next.players[0].board[slot].attack, playerAttack + (value === 'attack' ? 3 : 0))
    }

    assert.equal(next.pendingChoice, null)
    const player = next.players[0]
    const unit = player.board[slot]
    assert.equal(player.mana, state.players[0].mana - 7)
    assert.deepEqual([unit.attack, unit.health, unit.maxHealth], [attack, health, health])
    assert.deepEqual(unit.permanentTags ?? [], tags)
    const targets = legalBattleActions(next, 0).filter(action => action.type === 'attack').map(action => action.target)
    assert.deepEqual(targets, tags.includes('rush') ? [enemy.instanceId] : [])
  }
})

test('효과와 공격이 같은 피격 대상을 사용하고 같은 카드의 다른 사본을 구분한다', () => {
  const state = scenario('emp-recruit')

  state.players[0].heroId = 'hero-moses'

  const attacker = addUnit(state, 0, 'emp-recruit')
  const target = addUnit(state, 1, 'emp-recruit')
  const twin = addUnit(state, 1, 'emp-recruit')
  const options = effectChoices(state, 'hero-power').options

  assert.deepEqual(options.filter(option => option.direct).map(option => option.value), [target.instanceId, twin.instanceId])

  const hit = options[0]
  const selected = effectChoices(state, 'hero-power', { [hit.key]: hit.value }).complete
  const spell = applyBattleAction(state, 0, selected)
  const effectMotion = battleMotion(spell.history.slice(state.history.length))

  assert.deepEqual(effectMotion.units, new Set([target.instanceId]))
  assert.equal(effectMotion.attacker, undefined)

  const combat = applyBattleAction(spell, 0, { type: 'attack', attackerId: attacker.instanceId, target: target.instanceId })
  const attackMotion = battleMotion(combat.history.slice(spell.history.length))

  assert.equal(attackMotion.attacker, attacker.instanceId)
  assert.deepEqual(attackMotion.units, new Set([target.instanceId, attacker.instanceId]))
  assert.equal(combat.players[1].board[0], null)

  const damage = combat.history.slice(spell.history.length).filter(entry => entry.kind === 'unitDamage')
  const friendly = { type: 'card', owner: 0, id: attacker.cardId }
  const enemy = { type: 'card', owner: 1, id: target.cardId }

  assert.deepEqual(damage.map(entry => [entry.source, entry.targets]), [
    [friendly, [enemy]],
    [enemy, [friendly]],
  ])
  assert.deepEqual(spell.history.findLast(entry => entry.kind === 'power').targets, [enemy])
})

test('갈래 선택 후 가능한 대상만 남기고 영웅 피해는 해당 진영에만 표시한다', () => {
  const state = scenario('emp-recruit')

  state.players[0].heroId = 'hero-sigmund'

  const ally = addUnit(state, 0, 'emp-recruit')
  const { options } = effectChoices(state, 'hero-power')
  const support = options.find(option => option.value === 'support')
  const branch = { [support.key]: support.value }
  const targets = effectChoices(state, 'hero-power', branch)

  assert.equal(targets.options.length, 1)
  assert.equal(targets.options[0].value, ally.instanceId)
  assert.equal(targets.options[0].direct, true)
  assert.equal(targets.complete, undefined)

  state.players[0].heroId = 'hero-serpentia'

  const resolved = applyBattleAction(state, 0, { type: 'hero-power' })
  const motion = battleMotion(resolved.history.slice(state.history.length))

  assert.deepEqual(motion.heroes, new Set([1]))
  assert.equal(motion.units.size, 0)
  assert.equal(battleMotion([]), null)
})

test('발견과 칼라딘의 보물 선택은 실제 카드 ID를 표시하고 엔진에는 원래 선택값을 전달한다', () => {
  for (const id of ['neutral-open-catalogue', 'neutral-kaladin']) {
    const state = scenario(id)
    const source = state.players[0].hand[0]
    const plays = legalBattleActions(state, 0).filter(action => action.instanceId === source.instanceId)

    assert.ok(plays.every(play => !play.choices))

    const pending = applyBattleAction(state, 0, plays[0])
    const { options } = effectChoices(pending, 'select-effect')

    assert.ok(pending.players[0].mana < state.players[0].mana)
    assert.ok(!pending.players[0].hand.some(card => card.instanceId === source.instanceId))
    if (id === 'neutral-kaladin') assert.equal(pending.players[0].board[plays[0].slot].instanceId, source.instanceId)
    assert.equal(options.length, 3)
    for (const option of options) {
      const selected = effectChoices(pending, 'select-effect', { [option.key]: option.value }).complete
      const result = applyBattleAction(pending, 0, selected)

      assert.equal(option.direct, false)
      assert.ok(result.players[0].hand.some(card => card.cardId === option.cardId))
    }
  }
})

test('패에서 소모할 사본을 고르고 확정한 뒤 별도로 피해 대상을 선택한다', t => {
  const fuel = 'emp-recruit'
  const spell = { ...cardsById.get('emp-command'), id: 'test-count-target', effects: [{
    trigger: 'onPlay', type: 'consumeSelectedCards', cardIds: [fuel],
  }, {
    trigger: 'onPlay', type: 'damage', resultRefs: { amount: { resultIndex: 0, field: 'consumedCount', offset: 1 } },
    target: 'chosenEnemyUnit', targetKey: 'custom/' + fuel,
  }] }
  t.after(registerBattleCards([spell]))
  const state = scenario(spell.id)
  state.players[0].hand.push({ cardId: fuel, instanceId: state.nextInstanceId++ })
  const enemy = addUnit(state, 1, fuel)
  const id = state.players[0].hand[1].instanceId
  const fuelChoice = effectChoices(state, 'cast', {}, new Set([id]))
  assert.equal(fuelChoice.options[0].direct, true)
  assert.equal(fuelChoice.options[0].selected, true)
  assert.equal(fuelChoice.options[0].value, id)
  assert.equal(fuelChoice.complete, undefined)
  const selection = fuelChoice.confirmed
  const target = effectChoices(state, 'cast', selection).options[0]
  assert.equal(target.value, enemy.instanceId)
  assert.equal(target.direct, true)
  const action = effectChoices(state, 'cast', { ...selection, [target.key]: enemy.instanceId }).complete
  assert.ok(legalBattleActions(state, 0).some(candidate => JSON.stringify(candidate) === JSON.stringify(action)))
  assert.equal(applyBattleAction(state, 0, action).players[1].board[0], null)
})
