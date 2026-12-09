import assert from 'node:assert/strict'
import test from 'node:test'
import { BATTLE_EVENT } from '../../src/constants/battle/events.ts'
import { BATTLE_ACTION, BATTLE_END_REASON, COMBAT_TAGS, HERO_TARGET, PLAYER_INDEX } from '../../src/constants/battle/rules.ts'
import { sacrificeUnit } from '../../src/game/battle/effects/board/sacrificeUnit.ts'
import { applyBattleAction, legalBattleActions } from '../../src/game/battle/index.ts'
import { emptySlots, unitAtSlot } from '../../src/game/battle/board/board.ts'
import { refreshAuras } from '../../src/game/battle/board/auras.ts'
import { dealAreaDamage, dealDamage } from '../../src/game/battle/combat/damage.ts'
import { detach, moveCard } from '../../src/game/battle/board/zones.ts'
import { getGameText } from '../../src/locales/index.ts'
import { createIronMountainSample } from '../../src/samples/ironMountain.ts'
import { addUnit, scenario } from '../helpers/scenario.mjs'
import { IRON_MOUNTAIN, TIME_FREEZE } from './fixtures.mjs'

test('철산은 빈 전장에 한 기로 출전해 모든 칸을 차지한다', () => {
  const state = scenario(IRON_MOUNTAIN.id)
  const player = state.players[0]
  const iron = player.hand[0]
  const recruit = { cardId: 'emp-recruit', instanceId: state.nextInstanceId++ }
  const plays = () => legalBattleActions(state, 0).filter(action => action.instanceId === iron.instanceId)

  player.hand.push(recruit)
  assert.equal(plays().length, 1)
  addUnit(state, 0, 'emp-recruit')
  assert.deepEqual(plays(), [])
  player.board.fill(null)

  const next = applyBattleAction(state, 0, plays()[0])
  const board = next.players[0].board
  const units = board.filter(Boolean)

  assert.equal(units.length, 1)
  assert.ok(board.every((_, slot) => unitAtSlot(board, slot) === units[0]))
  assert.equal(legalBattleActions(next, 0).some(action => action.instanceId === recruit.instanceId), false)
})

test('철산은 광역 피해를 칸 수만큼 곱해서 받고 개별 공격은 한 번씩 받는다', () => {
  let state = createIronMountainSample()
  const [boss] = state.players[1].board.filter(Boolean)
  const attacks = legalBattleActions(state, 0).filter(action => action.type === 'attack' && action.target === boss.instanceId)
  const spell = state.players[0].hand.find(entry => entry.cardId === 'emp-volley')

  assert.equal(state.players[1].heroId, 'sample-iron-mountain-hero')
  assert.equal(attacks.length, 2)
  assert.equal(new Set(attacks.map(action => action.attackerId)).size, 2)
  state = applyBattleAction(state, 0, { type: 'cast', instanceId: spell.instanceId })
  assert.equal(state.players[1].board.find(Boolean).health, boss.health - 18)
  assert.deepEqual(state.history.filter(entry => entry.kind === BATTLE_EVENT.UNIT_DAMAGE && entry.instanceId === boss.instanceId)
    .map(entry => entry.amount), [18])

  state = applyBattleAction(state, 0, attacks[0])
  assert.equal(state.players[1].board.find(Boolean).health, boss.health - 22)
  state = applyBattleAction(state, 0, attacks[1])

  const enemy = state.players[1]

  assert.equal(enemy.board.find(Boolean).health, boss.health - 23)
  assert.equal(emptySlots(state, enemy).length, 0)
})

test('철산의 학살은 공격 대상 양옆에 같은 위력으로 적용되고 압도는 반격을 막는다', () => {
  const state = createIronMountainSample()
  const [defenderSide, attackerSide] = state.players
  const [boss] = attackerSide.board.filter(Boolean)

  state.active = 1
  boss.summonedTurn = state.turn - 1
  defenderSide.board.fill(null)

  const far = addUnit(state, 0, 'emp-bishin-master')
  const left = addUnit(state, 0, 'emp-bishin-master')
  const target = addUnit(state, 0, 'emp-bishin-master', [COMBAT_TAGS.SHIELD])
  const right = addUnit(state, 0, 'emp-bishin-master')
  const action = { type: 'attack', attackerId: boss.instanceId, target: target.instanceId }
  const next = applyBattleAction(state, 1, action)

  assert.equal(next.players[1].board.find(Boolean).health, boss.health)
  assert.deepEqual(next.players[0].board.filter(Boolean).map(unit => unit.health), [far.health, left.health - boss.attack, target.health, right.health - boss.attack])
  assert.equal(next.players[0].board[2].tags.includes(COMBAT_TAGS.SHIELD), false)

  defenderSide.board[1] = null

  const gap = applyBattleAction(state, 1, action)
  const hero = applyBattleAction(state, 1, { ...action, target: HERO_TARGET })

  assert.equal(gap.players[0].board[0].health, far.health)
  assert.equal(hero.players[0].board[3].health, right.health)
  assert.equal(hero.players[0].health, defenderSide.health - boss.attack)
})

test('라비앙 로즈는 장착 중에 압도를 부여하고 처치 후 추가 공격 효과도 유지한다', () => {
  const state = scenario('neutral-la-vie-en-rose')
  const priscilla = addUnit(state, 0, 'neutral-priscilla')
  const opponent = addUnit(state, 1, 'emp-bishin-master')
  const equip = legalBattleActions(state, 0).find(action => action.type === 'equip')
  const battle = applyBattleAction(state, 0, equip)
  const fighter = battle.players[0].board.find(Boolean)

  assert.equal(fighter.tags.includes(COMBAT_TAGS.OVERWHELM), true)
  assert.ok(getGameText().cards['neutral-la-vie-en-rose'].keywordIds.includes(COMBAT_TAGS.OVERWHELM))

  const next = applyBattleAction(battle, 0, { type: 'attack', attackerId: priscilla.instanceId, target: opponent.instanceId })
  const survivor = next.players[0].board.find(Boolean)

  assert.equal(survivor.health, priscilla.health)
  assert.equal(survivor.attacked, false)
  assert.equal(survivor.tags.includes(COMBAT_TAGS.STEALTH), true)

  detach(next, 0, survivor, survivor.equipment[0])
  refreshAuras(next)
  assert.equal(survivor.tags.includes(COMBAT_TAGS.OVERWHELM), false)
})

test('라비앙 로즈는 공격 대상이 재킷으로 살아남으면 은신과 추가 공격을 얻지 않는다', () => {
  const state = scenario('neutral-la-vie-en-rose')
  const priscilla = addUnit(state, 0, 'neutral-priscilla', [COMBAT_TAGS.STEALTH])
  const spark = addUnit(state, 1, 'principia-engineer-heart-spark', ['engineer-heart'])
  spark.equipment = [{ cardId: 'principia-engineer-heart-jacket', instanceId: state.nextInstanceId++ }]
  const equip = legalBattleActions(state, 0).find(action => action.type === BATTLE_ACTION.EQUIP)
  const armed = applyBattleAction(state, 0, equip)
  const attack = { type: BATTLE_ACTION.ATTACK, attackerId: priscilla.instanceId, target: spark.instanceId }
  const next = applyBattleAction(armed, 0, attack)
  const fighter = next.players[0].board[0]

  assert.equal(next.players[1].board[0].health, 1)
  assert.ok(next.players[1].graveyard.some(card => card.cardId === 'principia-engineer-heart-jacket'))
  assert.equal(fighter.equipment[0].extraAttackTurn, undefined)
  assert.equal(fighter.tags.includes(COMBAT_TAGS.STEALTH), false)
  assert.ok(!legalBattleActions(next, 0).some(action => action.attackerId === priscilla.instanceId))
})

test('철산은 보호막으로 한 번의 광역 피해를 막고 단일 효과 피해는 그대로 받는다', () => {
  const state = createIronMountainSample()
  const [boss] = state.players[1].board.filter(Boolean)
  const source = state.players[0].board.find(Boolean)

  boss.tags.push(COMBAT_TAGS.SHIELD)
  assert.equal(dealAreaDamage(state, 0, source.instanceId, boss.instanceId, 3), 0)
  assert.equal(boss.tags.includes(COMBAT_TAGS.SHIELD), false)
  assert.equal(dealDamage(state, 0, source.instanceId, boss.instanceId, 3), 3)
  assert.equal(boss.health, boss.maxHealth - 3)
})

test('일반 유폐 주문과 전장 이탈 효과가 철산을 옮길 수 없다', () => {
  const state = createIronMountainSample()
  const [player, enemy] = state.players
  const [boss] = enemy.board.filter(Boolean)
  const exileSpell = { cardId: 'hanna-cell-exchange', instanceId: state.nextInstanceId++ }
  const reserve = { cardId: 'emp-recruit', instanceId: state.nextInstanceId++ }

  player.hand.push(exileSpell)
  const exile = legalBattleActions(state, 0).find(action => action.instanceId === exileSpell.instanceId)
  const next = applyBattleAction(state, 0, exile)

  assert.equal(next.players[1].board.find(Boolean).instanceId, boss.instanceId)
  assert.equal(next.players[1].exile.some(entry => entry.instanceId === boss.instanceId), false)
  assert.equal(moveCard(state, 0, boss.instanceId, { to: 'exile', temporaryExile: true }), false)
  for (const to of ['hand', 'deck', 'graveyard']) {
    assert.equal(moveCard(state, 1, boss.instanceId, { to }), false)
  }

  enemy.graveyard.push(reserve)
  assert.equal(moveCard(state, 1, reserve.instanceId, { to: 'board', replaceIfBoardFull: true }), false)
  assert.equal(state.pendingSummon, null)

  sacrificeUnit.apply({ state, owner: 1, source: boss, effect: { type: 'sacrificeUnit' },
    choices: {}, path: 'test', targetIds: [boss.instanceId] })
  assert.equal(boss.health, boss.maxHealth)
})

test('철산과 폭풍 그림자는 체력 1,000에서 피해를 받으며 시간 동결로 승리한다', () => {
  const state = createIronMountainSample()
  const [player, enemy] = state.players
  const spell = player.hand.find(card => card.cardId === TIME_FREEZE.id)
  const [boss] = enemy.board.filter(Boolean)
  const [attacker] = player.board.filter(Boolean)

  assert.equal(enemy.health, 1_000)
  assert.equal(boss.health, 1_000)
  assert.equal(dealDamage(state, 0, attacker.instanceId, HERO_TARGET, 150), 150)
  assert.equal(dealDamage(state, 0, attacker.instanceId, boss.instanceId, 1), 1)
  assert.equal(enemy.health, 850)
  assert.equal(boss.health, 999)
  assert.equal(state.result, null)

  player.mana = 0
  const cast = legalBattleActions(state, 0).find(action => action.instanceId === spell.instanceId)
  const next = applyBattleAction(state, 0, cast)

  assert.equal(next.players[0].mana, 0)
  assert.equal(next.players[1].board.find(Boolean).instanceId, boss.instanceId)
  assert.deepEqual(next.result, { winner: 0, reason: BATTLE_END_REASON.VICTORY_SPELL })
})

test('폭풍 그림자는 전장에 하수인이 없어도 공격 대상이 되지 않는다', () => {
  const state = createIronMountainSample()
  const [player, enemy] = state.players
  const attacker = player.board.find(Boolean)
  const boss = enemy.board.find(Boolean)
  const attack = { type: BATTLE_ACTION.ATTACK, attackerId: attacker.instanceId, target: HERO_TARGET }
  const attacks = () => legalBattleActions(state, PLAYER_INDEX.PLAYER).filter(action => action.type === BATTLE_ACTION.ATTACK)

  assert.ok(attacks().some(action => action.target === boss.instanceId))
  assert.ok(!attacks().some(action => action.target === HERO_TARGET))
  assert.throws(() => applyBattleAction(state, PLAYER_INDEX.PLAYER, attack), /Illegal battle action/)

  enemy.board.fill(null)
  assert.deepEqual(attacks(), [])
  assert.throws(() => applyBattleAction(state, PLAYER_INDEX.PLAYER, attack), /Illegal battle action/)
})
