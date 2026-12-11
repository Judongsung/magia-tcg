import assert from 'node:assert/strict'
import test from 'node:test'
import { BATTLE_EVENT } from '../../src/constants/battle/events.ts'
import { BATTLE_ACTION, BATTLE_END_REASON, BATTLE_RULES, COMBAT_TAGS, HERO_TARGET, PLAYER_INDEX } from '../../src/constants/battle/rules.ts'
import { cardsById, registerBattleTestCard } from '../../src/game/cards/registry.ts'
import { applyBattleAction, legalBattleActions } from '../../src/game/battle/index.ts'
import { effectiveCardCost } from '../../src/game/battle/cards/cardCost.ts'
import { emptySlots, placeUnit } from '../../src/game/battle/board/board.ts'
import { runEffects } from '../../src/game/battle/resolution/runEffects.ts'
import { cardProgress } from '../../src/game/battle/cards/cardProgress.ts'
import { dealAreaDamage, dealDamage } from '../../src/game/battle/combat/damage.ts'
import { moveCard } from '../../src/game/battle/board/zones.ts'
import { drawCards } from '../../src/game/battle/turn/drawCards.ts'
import { createIronMountainSample } from '../../src/samples/ironMountain.ts'
import { TIME_FREEZE } from './fixtures.mjs'

test('철산 프로젝트는 시간 동결과 같은 누적 피해 20·50·100에서 한 번씩 강화한다', () => {
  const state = createIronMountainSample()
  const [player, enemy] = state.players
  const boss = enemy.board.find(Boolean)
  const ally = player.board.find(Boolean)
  const spell = player.hand.find(entry => entry.cardId === TIME_FREEZE.id)

  function check(phase, progress, attack, cost) {
    runEffects(state)
    assert.equal(enemy.project.cardId, `npc-iron-mountain-phase-${phase}`)
    assert.equal(enemy.project.progress, progress)
    assert.equal(boss.attack, attack)
    assert.equal(effectiveCardCost(spell, TIME_FREEZE, state, 0), cost)
  }

  dealDamage(state, 1, boss.instanceId, ally.instanceId, 1)
  check(1, 0, 2, 150)
  dealAreaDamage(state, 0, ally.instanceId, boss.instanceId, 3)
  check(1, 18, 2, 132)
  dealDamage(state, 0, ally.instanceId, HERO_TARGET, 12)
  dealDamage(state, 0, ally.instanceId, boss.instanceId, 1)
  check(2, 31, 3, 119)
  dealDamage(state, 0, ally.instanceId, boss.instanceId, 18)
  check(2, 49, 3, 101)
  dealDamage(state, 0, ally.instanceId, boss.instanceId, 1)
  check(3, 50, 5, 100)
  dealDamage(state, 0, ally.instanceId, boss.instanceId, 49)
  check(3, 99, 5, 51)
  assert.equal(enemy.project.completed, false)
  dealDamage(state, 0, ally.instanceId, boss.instanceId, 1)
  check(3, 100, 8, 50)
  assert.equal(enemy.project.completed, true)
  dealDamage(state, 0, ally.instanceId, boss.instanceId, 50)
  check(3, 100, 8, 0)
  dealDamage(state, 0, ally.instanceId, boss.instanceId, 1)
  check(3, 100, 8, 0)
  assert.equal(cardProgress(cardsById.get(enemy.project.cardId), state, 1)[0].value, 100)
  assert.equal(state.history.filter(entry => entry.kind === BATTLE_EVENT.PROJECT_COMPLETE).length, 3)
})

test('한 번에 누적 피해가 모든 기준을 넘으면 철산 프로젝트 세 단계가 순서대로 완료된다', () => {
  const state = createIronMountainSample()
  const [player, enemy] = state.players
  const boss = enemy.board.find(Boolean)
  const attacker = player.board.find(Boolean)

  dealDamage(state, PLAYER_INDEX.PLAYER, attacker.instanceId, boss.instanceId, 101)
  runEffects(state)

  const completions = state.history.filter(entry => entry.kind === BATTLE_EVENT.PROJECT_COMPLETE)

  assert.deepEqual(completions.map(entry => entry.source.id), [1, 2, 3].map(phase => `npc-iron-mountain-phase-${phase}`))
  assert.equal(enemy.project.completed, true)
  assert.equal(boss.attack, 8)
})

test('시간 동결은 적에게 실제로 준 피해만큼 할인되고 사용하면 승리한다', () => {
  let state = createIronMountainSample()
  const spell = state.players[0].hand.find(card => card.cardId === TIME_FREEZE.id)
  const [boss] = state.players[1].board.filter(Boolean)
  const [attacker, ally] = state.players[0].board.filter(Boolean)
  const cost = () => effectiveCardCost(spell, TIME_FREEZE, state, 0)
  const cast = () => legalBattleActions(state, 0).find(action => action.instanceId === spell.instanceId)

  assert.equal(cost(), 150)
  assert.equal(cast(), undefined)

  boss.tags.push(COMBAT_TAGS.SHIELD)
  dealAreaDamage(state, 0, attacker.instanceId, boss.instanceId, 3)
  dealDamage(state, 0, attacker.instanceId, ally.instanceId, 1)
  dealDamage(state, 1, boss.instanceId, attacker.instanceId, 1)
  assert.equal(cost(), 150)

  dealAreaDamage(state, 0, attacker.instanceId, boss.instanceId, 3)
  assert.equal(cost(), 132)
  dealDamage(state, 0, attacker.instanceId, HERO_TARGET, 121)
  assert.equal(cost(), 11)
  state.players[0].mana = BATTLE_RULES.MANA_LIMIT
  assert.equal(cast(), undefined)
  dealDamage(state, 0, attacker.instanceId, HERO_TARGET, 1)
  assert.equal(cost(), 10)

  state = applyBattleAction(state, 0, cast())

  assert.equal(state.players[0].mana, 0)
  assert.equal(state.players[1].exile.some(card => card.instanceId === boss.instanceId), false)
  assert.equal(state.players[1].board.find(Boolean).instanceId, boss.instanceId)
  assert.deepEqual(state.result, { winner: 0, reason: BATTLE_END_REASON.VICTORY_SPELL })
})

test('시간 동결의 전장 할인은 미리암과 무대 뒤의 대역의 비용 조정과 함께 적용된다', () => {
  const state = createIronMountainSample()
  const player = state.players[0]
  const spell = player.hand.find(card => card.cardId === TIME_FREEZE.id)
  const cost = () => effectiveCardCost(spell, TIME_FREEZE, state, 0)
  const cast = () => legalBattleActions(state, 0).find(action => action.instanceId === spell.instanceId)
  const miriam = { cardId: 'tower-miriam', instanceId: state.nextInstanceId++ }
  const double = { cardId: 'hanna-backstage-double', instanceId: state.nextInstanceId++ }

  player.hand = [spell]
  spell.costAdjustment = 1
  dealDamage(state, 0, player.board.find(Boolean).instanceId, HERO_TARGET, 143)
  assert.equal(cost(), 8)
  assert.equal(effectiveCardCost(spell, TIME_FREEZE, state, 1), 151)

  placeUnit(state, 0, emptySlots(state, player)[0], miriam)
  placeUnit(state, 0, emptySlots(state, player)[0], double)
  assert.equal(cost(), 7)
  assert.equal(cast(), undefined)
  moveCard(state, 0, double.instanceId, { to: 'exile' })
  runEffects(state)
  assert.equal(cost(), 6)
  assert.ok(cast())

  moveCard(state, 0, miriam.instanceId, { to: 'hand' })
  assert.equal(cost(), 7)
  assert.equal(cast(), undefined)
  player.mana = 8

  const next = applyBattleAction(state, 0, cast())

  assert.equal(next.players[0].mana, 1)
  assert.deepEqual(next.result, { winner: 0, reason: BATTLE_END_REASON.VICTORY_SPELL })
})

test('철산 전장에서도 과잉 피해는 실제 체력까지만 계산하고 탈진에는 공통 패배 판정을 적용한다', () => {
  const state = createIronMountainSample()
  const [player, enemy] = state.players
  const spell = player.hand.find(card => card.cardId === TIME_FREEZE.id)
  const source = player.board.find(Boolean)

  enemy.health = 4
  const overkill = structuredClone(state)

  assert.equal(dealDamage(overkill, 0, source.instanceId, HERO_TARGET, 20), 4)
  assert.equal(effectiveCardCost(spell, TIME_FREEZE, overkill, 0), 146)
  assert.equal(dealDamage(state, 0, source.instanceId, HERO_TARGET, 3), 3)
  enemy.deck = []
  drawCards(state, 1, 1)

  assert.equal(effectiveCardCost(spell, TIME_FREEZE, state, 0), 147)
  assert.equal(enemy.health, 0)
  assert.deepEqual(state.result, { winner: 0, reason: BATTLE_END_REASON.FATIGUE })
})

test('같은 승리 효과의 허용 여부는 전장에 등록된 소유자와 카드 ID로 결정된다', context => {
  const card = { ...TIME_FREEZE, id: 'test-victory-card', cost: 0 }
  delete card.victoryReason
  context.after(registerBattleTestCard(card))

  const state = createIronMountainSample()
  const instanceId = state.nextInstanceId++
  const action = { type: 'cast', instanceId }

  state.players[0].hand.push({ cardId: card.id, instanceId })
  assert.equal(applyBattleAction(state, 0, action).result, null)
  state.allowedVictorySources = [{ owner: 1, cardId: card.id }]
  assert.equal(applyBattleAction(state, 0, action).result, null)
  state.allowedVictorySources = [{ owner: 0, cardId: card.id }]
  assert.deepEqual(applyBattleAction(state, 0, action).result, { winner: 0, reason: BATTLE_END_REASON.CARD_EFFECT })

  delete state.allowedVictorySources
  assert.deepEqual(applyBattleAction(state, 0, action).result, { winner: 0, reason: BATTLE_END_REASON.CARD_EFFECT })
})

test('철산 전투는 상대 게헨나의 특수 승리를 막고 플레이어 영웅에게 공격 피해는 준다', () => {
  const state = createIronMountainSample()
  const [player, enemy] = state.players
  const attacker = enemy.board.find(Boolean)
  const weapon = { cardId: 'neutral-golden-sword-gehenna', instanceId: state.nextInstanceId++, heroAttackCount: 2 }

  state.active = PLAYER_INDEX.OPPONENT
  attacker.summonedTurn = state.turn - 1
  attacker.equipment = [weapon]

  const next = applyBattleAction(state, PLAYER_INDEX.OPPONENT,
    { type: BATTLE_ACTION.ATTACK, attackerId: attacker.instanceId, target: HERO_TARGET })

  assert.equal(next.players[PLAYER_INDEX.OPPONENT].board.find(Boolean).equipment[0].heroAttackCount, 3)
  assert.equal(next.players[PLAYER_INDEX.PLAYER].health, player.health - attacker.attack)
  assert.equal(next.result, null)
})

test('철산 전투에서 게헨나의 승리 요청이 거절돼도 영웅이 쓰러지면 패배한다', () => {
  const state = createIronMountainSample()
  const [player, enemy] = state.players
  const attacker = enemy.board.find(Boolean)

  state.active = 1
  player.health = 1
  attacker.summonedTurn = state.turn - 1
  attacker.equipment = [{ cardId: 'neutral-golden-sword-gehenna', instanceId: state.nextInstanceId++, heroAttackCount: 2 }]

  const next = applyBattleAction(state, 1, { type: 'attack', attackerId: attacker.instanceId, target: HERO_TARGET })

  assert.deepEqual(next.result, { winner: 1, reason: BATTLE_END_REASON.HERO_DEFEATED })
})
