import assert from 'node:assert/strict'
import test from 'node:test'
import { BATTLE_EVENT } from '../src/constants/battle/events.ts'
import { BATTLE_ACTION, BATTLE_END_REASON, BATTLE_RULES, COMBAT_TAGS, HERO_TARGET, PLAYER_INDEX } from '../src/constants/battle/rules.ts'
import { STAT } from '../src/constants/battle/stats.ts'
import { sacrificeUnit } from '../src/game/battle/effects/board/sacrificeUnit.ts'
import { cardsById, registerBattleTestCard } from '../src/data/cards/index.ts'
import { applyBattleAction, legalBattleActions } from '../src/game/battle/index.ts'
import { effectiveCardCost } from '../src/game/battle/cardCost.ts'
import { emptySlots, placeUnit, unitAtSlot } from '../src/game/battle/board/board.ts'
import { runEffects } from '../src/game/battle/resolution/runEffects.ts'
import { cardProgress } from '../src/game/battle/cardProgress.ts'
import { refreshAuras } from '../src/game/battle/board/auras.ts'
import { dealAreaDamage, dealDamage } from '../src/game/battle/combat/damage.ts'
import { detach, moveCard } from '../src/game/battle/board/zones.ts'
import { drawCards } from '../src/game/battle/turn/drawCards.ts'
import { getGameText } from '../src/locales/index.ts'
import { createIronMountainSample, ironMountainPreview } from '../src/samples/ironMountain.ts'
import { addUnit, scenario } from './scenario.mjs'

const IRON_MOUNTAIN = cardsById.get('sample-iron-mountain')
const TIME_FREEZE = cardsById.get('sample-time-freeze')
const RELEASE = 'npc-iron-mountain-release'
const SPELL_POOL = ['avalanche', 'fury', 'whiteout', 'mana-frost', 'fault', 'echo'].map(name => 'npc-iron-mountain-' + name)

function startChallenge() {
  let state = ironMountainPreview.createInitial({ seed: 44 })

  assert.deepEqual(state.players[1].deck.map(entry => entry.cardId), [RELEASE])
  assert.equal(state.players[1].hand.length, 0)
  for (const owner of [0, 1]) state = applyBattleAction(state, owner, { type: 'mulligan', replace: [] })

  return state
}

test('철산은 항상 선공이며 첫 드로우 직후 해방을 마나 1로 자동 시전한다', () => {
  const state = startChallenge()
  const [player, opponent] = state.players
  const events = state.history.filter(entry => entry.owner === 1 &&
    (entry.kind === BATTLE_EVENT.DRAW || entry.kind === BATTLE_EVENT.PLAY))

  assert.equal(ironMountainPreview.createInitial({ seed: 1, startingPlayer: 0 }).startingPlayer, 1)
  assert.equal(state.startingPlayer, 1)
  assert.equal(state.active, 1)
  assert.equal(state.turn, 1)
  assert.ok(player.hand.some(entry => entry.cardId === 'system-second-mana'))
  assert.deepEqual(events.map(entry => entry.kind), [BATTLE_EVENT.DRAW, BATTLE_EVENT.PLAY])
  assert.equal(events[1].cardId, RELEASE)
  assert.ok(!opponent.hand.some(entry => entry.cardId === RELEASE))
  assert.deepEqual(opponent.graveyard.map(entry => entry.cardId), [RELEASE])
  assert.equal(opponent.stats[STAT.SPELLS], 1)
  assert.equal(opponent.stats[STAT.SPELL_MANA], 1)
  assert.equal(opponent.maxMana, 10)
  assert.equal(opponent.mana, 0)
  assert.equal(opponent.deck.length, 1)
  assert.ok(SPELL_POOL.includes(opponent.deck[0].cardId))
})

test('해방은 뽑을 때 비용을 낼 수 없으면 손에 남고 이후 일반 시전이 가능하다', () => {
  const state = scenario(TIME_FREEZE.id)
  const player = state.players[0]
  const instanceId = state.nextInstanceId++

  player.deck = [{ cardId: RELEASE, instanceId }]
  player.mana = 0
  drawCards(state, 0, 1)
  runEffects(state)

  assert.ok(player.hand.some(entry => entry.instanceId === instanceId))
  assert.equal(player.stats[STAT.SPELLS] ?? 0, 0)
  assert.equal(player.deck.length, 0)

  player.mana = 1
  const cast = applyBattleAction(state, 0, { type: 'cast', instanceId })

  assert.equal(cast.players[0].stats[STAT.SPELL_MANA], 1)
  assert.ok(SPELL_POOL.includes(cast.players[0].deck[0].cardId))
})

test('철산의 후속 주문 여섯 종은 드로우 시 마나 5로 시전되어 효과를 적용하고 덱을 보충한다', () => {
  const state = startChallenge()

  const ally = addUnit(state, 0, 'emp-bishin-master')
  const boss = state.players[1].board.find(Boolean)

  for (const cardId of SPELL_POOL) {
    const battle = structuredClone(state)
    const enemy = battle.players[1]
    const instanceId = battle.nextInstanceId++

    enemy.deck = [{ cardId, instanceId }]
    battle.randomState = 1
    const playerTurn = applyBattleAction(battle, 1, { type: 'end-turn' })
    const next = applyBattleAction(playerTurn, 0, { type: 'end-turn' })
    const [player, opponent] = next.players
    const target = player.board.find(Boolean)

    assert.equal(opponent.mana, 5, cardId)
    assert.equal(opponent.stats[STAT.TURN_SPELLS], 1, cardId)
    assert.ok(opponent.graveyard.some(entry => entry.instanceId === instanceId), cardId)
    assert.equal(opponent.deck.length, 1, cardId)
    assert.ok(SPELL_POOL.includes(opponent.deck[0].cardId), cardId)
    if (cardId.endsWith('-avalanche')) assert.equal(target.health, ally.health - 2)
    if (cardId.endsWith('-fury')) assert.equal(opponent.board.find(Boolean).attack, boss.attack + 2)
    if (cardId.endsWith('-whiteout')) assert.equal(target.attack, ally.attack - 2)
    if (cardId.endsWith('-mana-frost')) {
      player.maxMana = 4
      const turn = applyBattleAction(next, 1, { type: 'end-turn' })

      assert.equal(turn.players[0].maxMana, 5)
      assert.equal(turn.players[0].mana, 5)
      const supply = turn.players[0].hand.find(card => card.cardId === 'npc-iron-mountain-expedition-supply')
      const played = applyBattleAction(turn, 0, { type: BATTLE_ACTION.CAST, instanceId: supply.instanceId })

      assert.equal(played.players[0].mana, 4)
    }
    if (cardId.endsWith('-fault')) assert.ok(player.board.indexOf(target) > 0)
    if (cardId.endsWith('-echo')) {
      assert.equal(opponent.hand.length, 2)
      assert.ok(opponent.hand.every(card => SPELL_POOL.includes(card.cardId)))
      const casts = legalBattleActions(next, 1).filter(action => action.type === 'cast')

      assert.deepEqual(casts.map(action => action.instanceId).sort(), opponent.hand.map(card => card.instanceId).sort())
    }
  }
})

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

test('도전 시작 카드는 두 멀리건이 끝나면 지급되고 개발 샘플의 지원 카드는 포함되지 않는다', () => {
  const initial = ironMountainPreview.createInitial({ seed: 44 })
  const countSpell = state => state.players[0].hand.filter(card => card.cardId === TIME_FREEZE.id).length
  const partial = applyBattleAction(initial, 1, { type: 'mulligan', replace: [] })

  assert.equal(countSpell(initial), 0)
  assert.equal(countSpell(partial), 0)
  assert.ok(partial.players[1].board.every(unit => unit === null))
  assert.equal(partial.players[1].project, null)

  const state = applyBattleAction(partial, 0, { type: 'mulligan', replace: partial.players[0].hand.map(card => card.instanceId) })

  assert.equal(countSpell(state), 1)
  assert.equal(state.afterMulligan, undefined)
  assert.equal(state.players[0].mana, 0)
  assert.equal(state.players[0].project, null)
  assert.equal(state.players[1].project.cardId, 'npc-iron-mountain-phase-1')
  assert.equal(state.players[1].project.progress, 0)
  assert.ok(state.players[0].board.every(unit => unit === null))
  assert.deepEqual(state.players[1].board.filter(Boolean).map(unit => unit.cardId), [IRON_MOUNTAIN.id])
  assert.equal(countSpell(applyBattleAction(state, 1, { type: 'end-turn' })), 1)
})
