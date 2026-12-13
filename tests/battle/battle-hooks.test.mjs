import assert from 'node:assert/strict'
import test from 'node:test'
import { BATTLE_HOOK } from '../../src/constants/battle/hooks.ts'
import { EFFECT, EFFECT_TARGET, CARD_ZONE } from '../../src/constants/cards/effects.ts'
import { cardsById, registerBattleTestCard } from '../../src/game/cards/registry.ts'
import { createCardDraft, draftCardDefinition } from '../../src/workshop/cardDraft.ts'
import { newRule } from '../../src/workshop/effects/effectDraft.ts'
import { placeUnit } from '../../src/game/battle/board/board.ts'
import { publishBoardEvent, publishCardPlayed, deathDestination, updateBoardHookSlots } from '../../src/game/battle/hooks.ts'
import { effectiveCardCost } from '../../src/game/battle/cards/cardCost.ts'
import { detach, leaveBoard, moveCard, returnExiles } from '../../src/game/battle/board/zones.ts'
import { collectDeaths } from '../../src/game/battle/combat/deaths.ts'
import { dealDamage } from '../../src/game/battle/combat/damage.ts'
import { queueTrigger } from '../../src/game/battle/resolution/events.ts'
import { runEffects } from '../../src/game/battle/resolution/runEffects.ts'
import { applyBattleAction, legalBattleActions } from '../../src/game/battle/index.ts'
import { createTestBattle, TEST_BATTLE_DECKS } from '../../src/game/battle/setup/testBattle.ts'
import { scenario } from '../helpers/scenario.mjs'

test('등장 효과는 대기 중에 충족된 조건도 실행 시점에 판정한다', () => {
  const source = { ...cardsById.get('emp-recruit'), id: 'test-enter-condition', effects: [
    { trigger: 'onEnter', type: 'damage', target: 'enemyHero', amount: 1, conditions: [{ type: 'unitCount', min: 2 }] },
  ] }
  const state = scenario('emp-recruit', undefined, [source])
  const health = state.players[1].health

  placeUnit(state, 0, 0, { cardId: source.id, instanceId: state.nextInstanceId++ })
  queueTrigger(state, 0, state.players[0].board[0], 'onEnter')
  placeUnit(state, 0, 1, { cardId: 'emp-recruit', instanceId: state.nextInstanceId++ })
  runEffects(state)

  assert.equal(state.players[1].health, health - 1)
})

test('피해 반응도 지정 칸과 턴당 발동 횟수를 함께 검사한다', () => {
  const source = { ...cardsById.get('emp-guard'), id: 'test-damage-position', designatedSlot: 1, effects: [
    { trigger: 'onTakeDamage', type: 'damage', target: 'enemyHero', amount: 1, sourceInFormation: true, turnLimit: { count: 1 } },
  ] }
  const state = scenario('emp-recruit', undefined, [source])
  const health = state.players[1].health

  for (const slot of [0, 1]) {
    const entry = { cardId: source.id, instanceId: state.nextInstanceId++ }
    placeUnit(state, 0, slot, entry)
    dealDamage(state, 1, 0, entry.instanceId, 1)
    dealDamage(state, 1, 0, entry.instanceId, 1)
  }
  runEffects(state)

  assert.equal(state.players[1].health, health - 1)
})

test('턴 시작 효과는 실행할 때의 위치와 일반 조건을 검사한다', () => {
  const source = { ...cardsById.get('emp-recruit'), id: 'test-start-position', designatedSlot: 1, effects: [
    { trigger: 'turnStart', type: 'damage', target: 'enemyHero', amount: 1, sourceInFormation: true,
      conditions: [{ type: 'unitCount', min: 2 }] },
  ] }

  for (const [slot, damage] of [[0, 0], [1, 1]]) {
    const state = scenario('emp-recruit', undefined, [source])
    const board = state.players[0].board
    const health = state.players[1].health
    placeUnit(state, 0, slot, { cardId: source.id, instanceId: state.nextInstanceId++ })
    if (slot === 0) placeUnit(state, 0, 2, { cardId: 'emp-recruit', instanceId: state.nextInstanceId++ })
    publishBoardEvent(state, 0, BATTLE_HOOK.TURN_START)

    board[1 - slot] = board[slot]
    board[slot] = null
    updateBoardHookSlots(state, 0)
    if (slot === 1) placeUnit(state, 0, 2, { cardId: 'emp-recruit', instanceId: state.nextInstanceId++ })
    runEffects(state)

    assert.equal(state.players[1].health, health - damage)
  }
})

test('카드 사용 반응은 태그가 일치하는 카드만 세고 다음 턴에 한도를 초기화한다', () => {
  const watcher = { ...cardsById.get('emp-recruit'), id: 'test-card-limit', effects: [
    { trigger: 'onFriendlyCardPlayed', type: 'damage', target: 'enemyHero', amount: 1,
      eventFilter: { tag: 'engineer-heart' }, turnLimit: { count: 1 } },
  ] }
  const state = scenario('emp-recruit', undefined, [watcher])
  const health = state.players[1].health
  placeUnit(state, 0, 0, { cardId: watcher.id, instanceId: state.nextInstanceId++ })

  for (const cardId of ['emp-recruit', 'principia-engineer-heart-spark', 'principia-engineer-heart-neon']) {
    publishCardPlayed(state, 0, { cardId, instanceId: state.nextInstanceId++ })
  }
  runEffects(state)
  assert.equal(state.players[1].health, health - 1)

  state.turn += 2
  publishCardPlayed(state, 0, { cardId: 'principia-engineer-heart-spark', instanceId: state.nextInstanceId++ })
  runEffects(state)
  assert.equal(state.players[1].health, health - 2)
})

test('턴 종료 대기 중 코드가 유폐되면 정위치 멤버가 셋 남아도 뽑거나 버리지 않는다', () => {
  const source = { ...cardsById.get('emp-recruit'), id: 'test-end-exile', effects: [
    { trigger: 'turnEnd', type: 'exile', target: 'rightFriendlyUnit' },
  ] }
  const state = scenario('emp-recruit', undefined, [source])
  const cards = ['neon', 'spark', 'anchor'].map(name => 'principia-engineer-heart-' + name)
  cards.push(source.id, 'principia-engineer-heart-code')
  cards.forEach((cardId, slot) => placeUnit(state, 0, slot, { cardId, instanceId: state.nextInstanceId++ }))

  const next = applyBattleAction(state, 0, { type: 'end-turn' })

  assert.equal(next.players[0].exile[0].cardId, 'principia-engineer-heart-code')
  assert.equal(next.players[0].deck.length, state.players[0].deck.length)
  assert.equal(next.pendingChoice, null)
})

test('아군 공격 반응은 직접 대상을 선택하고 재개 후 같은 턴의 발동 한도를 지킨다', () => {
  const source = { ...cardsById.get('emp-recruit'), id: 'test-attack-choice', effects: [
    { trigger: 'onFriendlyUnitAttack', type: 'damage', target: 'chosenEnemyUnit', targetKey: 'enemy', amount: 1, turnLimit: { count: 1 } },
  ] }
  let state = scenario('emp-recruit', undefined, [source])
  for (const slot of [0, 1, 2]) {
    placeUnit(state, 0, slot, { cardId: slot ? 'emp-recruit' : source.id, instanceId: state.nextInstanceId++ })
    state.players[0].board[slot].summonedTurn--
  }
  const [first, second, third] = state.players[0].board
  const attack = unit => ({ type: 'attack', attackerId: unit.instanceId, target: 'hero' })

  state = applyBattleAction(state, 0, attack(first))
  assert.equal(state.pendingChoice, null)
  for (const slot of [0, 1]) placeUnit(state, 1, slot, { cardId: 'emp-recruit', instanceId: state.nextInstanceId++ })
  const target = state.players[1].board[1]

  state = applyBattleAction(state, 0, attack(second))
  const choices = legalBattleActions(state, 0).filter(action => action.type === 'select-effect')
  assert.equal(choices.length, 2)
  state = applyBattleAction(structuredClone(state), 0, choices.find(action => action.choices.enemy === target.instanceId))
  assert.equal(state.players[1].board[1].health, target.health - 1)
  state = applyBattleAction(state, 0, attack(third))
  assert.equal(state.pendingChoice, null)
  assert.equal(state.players[1].board[1].health, target.health - 1)
})

test('아군 사망 반응에서 동시에 사망한 수와 관계없이 효과별 한도를 적용한다', () => {
  const source = { ...cardsById.get('emp-recruit'), id: 'test-death-limit', effects: [
    { trigger: 'onFriendlyUnitDeath', type: 'damage', target: 'enemyHero', amount: 1, turnLimit: { count: 1 } },
    { trigger: 'onFriendlyUnitDeath', type: 'damage', target: 'enemyHero', amount: 2, turnLimit: { count: 2 } },
  ] }
  const state = scenario('emp-recruit', undefined, [source])
  const before = state.players[1].health
  placeUnit(state, 0, 0, { cardId: source.id, instanceId: state.nextInstanceId++ })
  for (const slot of [1, 2, 3]) {
    placeUnit(state, 0, slot, { cardId: 'emp-recruit', instanceId: state.nextInstanceId++ })
    state.players[0].board[slot].health = 0
  }
  collectDeaths(state)
  runEffects(state)

  assert.equal(state.players[1].health, before - 5)
})

test('네메리아의 징표는 생명력 3을 더하고 내 턴 종료에만 장착 대상과 다른 아군 하수인을 1씩 회복한다', () => {
  const state = scenario('nemeria-mark')
  const [player, opponent] = state.players

  for (const [owner, slot] of [[0, 0], [0, 1], [0, 2], [1, 0]]) {
    placeUnit(state, owner, slot, { cardId: 'seria-stitcher', instanceId: state.nextInstanceId++ })
  }
  player.health -= 2
  const equip = legalBattleActions(state, 0).find(action => action.choices?.host === player.board[0].instanceId)
  const equipped = applyBattleAction(state, 0, equip)
  const [host, ally] = equipped.players[0].board

  assert.equal(equipped.players[0].mana, player.mana - 3)
  assert.equal(host.health, player.board[0].health + 3)
  assert.equal(host.maxHealth, player.board[0].maxHealth + 3)
  for (const unit of [host, ally, opponent.board[0]]) dealDamage(equipped, 1, opponent.board[0].instanceId, unit.instanceId, 2)

  const end = applyBattleAction(equipped, 0, { type: 'end-turn' })
  const health = battle => battle.players[0].board.filter(Boolean).map(unit => unit.health)
  assert.deepEqual(health(end), [host.health + 1, ally.health + 1, player.board[2].maxHealth])
  assert.equal(end.players[0].health, player.health)
  assert.equal(end.players[1].board[0].health, opponent.board[0].health - 2)
  assert.equal(end.players[0].repairsPerformed, 2)

  const next = applyBattleAction(end, 1, { type: 'end-turn' })
  assert.deepEqual(health(next), health(end))

  publishBoardEvent(next, 0, 'turnEnd')
  leaveBoard(next, 0, 0)
  runEffects(next)
  assert.equal(next.players[0].board[1].health, ally.health + 1)
})

test('장비의 턴 시작 효과는 장착한 하수인에게 발동하며 처리 전에 장비가 해제되면 취소된다', () => {
  const equipment = { ...cardsById.get('nemeria-mark'), id: 'test-turn-start-equipment',
    effects: [{ type: 'repair', trigger: 'turnStart', target: 'equippedHost', amount: 1 }] }
  const state = scenario(equipment.id, undefined, [equipment])

  placeUnit(state, 0, 0, { cardId: 'seria-stitcher', instanceId: state.nextInstanceId++ })
  const action = legalBattleActions(state, 0).find(option => option.instanceId === state.players[0].hand[0].instanceId)
  const equipped = applyBattleAction(state, 0, action)
  const host = equipped.players[0].board[0]

  dealDamage(equipped, 1, 0, host.instanceId, 2)
  publishBoardEvent(equipped, 0, 'turnStart')
  runEffects(equipped)
  assert.equal(host.health, host.maxHealth - 1)

  publishBoardEvent(equipped, 0, 'turnStart')
  detach(equipped, 0, host, host.equipment[0])
  runEffects(equipped)
  assert.equal(equipped.players[0].repairsPerformed, 1)
})

test('임시 유폐와 복귀 시 하수인 규칙을 해제·재등록하고 장비 할인은 해제된다', () => {
  const state = createTestBattle(TEST_BATTLE_DECKS)
  const spell = cardsById.get('association-field-order')
  const cost = board => effectiveCardCost({ cardId: spell.id, instanceId: 0 }, spell, board, 0)
  const initial = cost(state)
  const miriam = { cardId: 'tower-miriam', instanceId: state.nextInstanceId++ }
  const stone = { cardId: 'tower-catalyst-stone', instanceId: state.nextInstanceId++ }

  placeUnit(state, 0, 0, miriam)
  state.players[0].hand.push(stone)
  const attach = legalBattleActions(state, 0).find(action => action.instanceId === stone.instanceId && action.choices.host === miriam.instanceId)
  const equipped = applyBattleAction(state, 0, attach)

  assert.equal(cost(equipped), initial - 2)
  moveCard(equipped, 0, miriam.instanceId, { type: EFFECT.EXILE, to: CARD_ZONE.EXILE, temporaryExile: true })
  assert.equal(cost(equipped), initial)
  equipped.turn = equipped.players[0].exile.find(entry => entry.instanceId === miriam.instanceId).returnTurn
  returnExiles(equipped, 0)
  assert.equal(cost(equipped), initial - 1)
})

test('확정한 발동은 이탈 후에도 해결되고 다음 주문부터는 남은 구독자만 반응한다', () => {
  const rule = { ...newRule(EFFECT.DAMAGE, BATTLE_HOOK.CARD_PLAYED), target: EFFECT_TARGET.ENEMY_HERO }
  const card = draftCardDefinition({ ...createCardDraft(), abilities: [{ id: 'reaction', kind: 'continuous', rule }] })
  const unregister = registerBattleTestCard(card)

  try {
    const state = createTestBattle(TEST_BATTLE_DECKS)
    const health = state.players[1].health
    const entries = [4, 0].map(slot => {
      const entry = { instanceId: state.nextInstanceId++, cardId: card.id }
      placeUnit(state, 0, slot, entry)

      return entry
    })

    publishCardPlayed(state, 0, { cardId: 'emp-volley', instanceId: state.nextInstanceId++ })
    assert.deepEqual(state.events.filter(step => step.trigger === BATTLE_HOOK.CARD_PLAYED).map(step => step.source.instanceId),
      entries.map(entry => entry.instanceId).reverse())
    const clone = structuredClone(state)

    moveCard(clone, 0, entries[0].instanceId, { type: EFFECT.MOVE_CARD, to: CARD_ZONE.HAND })
    runEffects(clone)
    assert.equal(clone.players[1].health, health - 2)
    publishCardPlayed(clone, 0, { cardId: 'emp-volley', instanceId: clone.nextInstanceId++ })
    runEffects(clone)
    assert.equal(clone.players[1].health, health - 3)
    runEffects(state)
    publishCardPlayed(state, 0, { cardId: 'emp-volley', instanceId: state.nextInstanceId++ })
    runEffects(state)
    assert.equal(state.players[1].health, health - 4)
  } finally {
    unregister()
  }
})

test('카드 사용 반응은 네 종류를 한 번씩 세고 지정한 종류·자기 출전·영웅 능력을 구분한다', t => {
  const watcher = { ...cardsById.get('emp-recruit'), id: 'test-card-play-watcher', cost: 0, effects: [
    { trigger: BATTLE_HOOK.CARD_PLAYED, type: 'damage', target: 'enemyHero', amount: 1 },
    { trigger: BATTLE_HOOK.CARD_PLAYED, playedCardType: 'equipment', type: 'damage', target: 'enemyHero', amount: 2 },
  ] }
  t.after(registerBattleTestCard(watcher))
  const setup = createTestBattle(TEST_BATTLE_DECKS)

  function play(state, cardId) {
    const entry = { cardId, instanceId: state.nextInstanceId++ }

    state.players[0].hand.push(entry)
    const action = legalBattleActions(state, 0).find(candidate => candidate.instanceId === entry.instanceId)

    return applyBattleAction(state, 0, action)
  }

  const ready = play(setup, watcher.id)
  const health = setup.players[1].health

  assert.equal(ready.players[1].health, health)
  for (const [cardId, damage] of [['emp-recruit', 1], ['npc-iron-mountain-mana-supply', 1],
    ['npc-iron-mountain-phase-1', 1], ['tower-catalyst-stone', 3]]) {
    const next = play(structuredClone(ready), cardId)

    assert.equal(next.players[1].health, health - damage, cardId)
  }
  const power = legalBattleActions(ready, 0).find(action => action.type === 'hero-power')

  assert.equal(applyBattleAction(ready, 0, power).players[1].health, health)
})

test('변신은 같은 인스턴스의 이전 사망 대체를 해제하고 새 비용 규칙을 등록한다', () => {
  const rule = newRule(EFFECT.TRANSFORM_SELF_INTO_TARGET)
  const card = draftCardDefinition({ ...createCardDraft(), abilities: [
    { id: 'copy', kind: 'triggered', rule },
    { id: 'exile', kind: 'replacement', destination: CARD_ZONE.EXILE },
  ] })
  const unregister = registerBattleTestCard(card)

  try {
    const state = createTestBattle(TEST_BATTLE_DECKS)
    const spell = cardsById.get('association-field-order')
    const entry = { cardId: card.id, instanceId: state.nextInstanceId++ }
    const miriam = { cardId: 'tower-miriam', instanceId: state.nextInstanceId++ }
    const cost = board => effectiveCardCost({ ...entry, cardId: spell.id }, spell, board, 0)

    placeUnit(state, 1, 0, miriam)
    state.players[0].hand.push(entry)
    const play = legalBattleActions(state, 0).find(action => action.instanceId === entry.instanceId && action.choices?.[rule.targetKey] === miriam.instanceId)
    const result = applyBattleAction(state, 0, play)

    assert.equal(result.players[0].board[play.slot].cardId, miriam.cardId)
    assert.equal(deathDestination(result, entry.instanceId), CARD_ZONE.GRAVEYARD)
    assert.equal(cost(result), cost(state) - 1)
    const oldSnapshot = JSON.parse(JSON.stringify(result))
    delete oldSnapshot.hooks
    assert.equal(cost(oldSnapshot), cost(result))
    leaveBoard(oldSnapshot, 0, play.slot)
    assert.equal(cost(oldSnapshot), cost(state))
  } finally {
    unregister()
  }
})
