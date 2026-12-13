import assert from 'node:assert/strict'
import test from 'node:test'
import { applyBattleAction, legalBattleActions } from '../../src/game/battle/index.ts'
import { STAT } from '../../src/constants/battle/stats.ts'
import { DAMAGE_KIND } from '../../src/constants/battle/mechanics.ts'
import { EFFECT_TARGET } from '../../src/constants/cards/effects.ts'
import { refreshProjects } from '../../src/game/battle/projects/projects.ts'
import { drawCards } from '../../src/game/battle/turn/drawCards.ts'
import { damageHero, dealDamage, healHero } from '../../src/game/battle/combat/damage.ts'
import { BATTLE_ACTION, BATTLE_RULES, HERO_TARGET } from '../../src/constants/battle/rules.ts'
import { cardsById } from '../../src/game/cards/registry.ts'
import { collectDeaths } from '../../src/game/battle/combat/deaths.ts'
import { runEffects } from '../../src/game/battle/resolution/runEffects.ts'
import { scenario, addUnit } from '../helpers/scenario.mjs'
import { plays, place } from '../helpers/actions.mjs'

test('카스투노바의 장로는 내 영웅의 생명력이 최대치보다 10 이상 낮을 때 권속을 빈 칸만큼 최대 둘 소환한다', () => {
  for (const [missing, freeSlots, expected] of [[9, 3, 0], [10, 3, 2], [11, 3, 2], [10, 2, 1], [10, 1, 0]]) {
    const state = scenario('bloodline-kastunova-elder')
    const [player] = state.players

    player.health = player.maxHealth = 40
    damageHero(state, 0, 20, false, undefined, 1)
    healHero(state, 0, 20 - missing)
    for (let slot = freeSlots; slot < player.board.length; slot++) addUnit(state, 0, 'emp-recruit')

    const action = plays(state).find(candidate => candidate.type === BATTLE_ACTION.SUMMON)
    let result = applyBattleAction(state, 0, action)

    while (result.pendingSummon) result = place(result, result.players[0].board.indexOf(null))

    const board = result.players[0].board

    assert.equal(board[action.slot].cardId, 'bloodline-kastunova-elder')
    assert.equal(board.filter(unit => unit?.cardId === 'bloodline-rose-familiar').length, expected)
  }
})

test('핏빛 월식은 내 영웅에게 피해를 주고 회복량 10부터 권속을 소환한다', () => {
  for (const healing of [9, 10, 15]) {
    const state = scenario('bloodline-blood-eclipse')
    const defender = addUnit(state, 1, 'emp-recruit')
    const ally = addUnit(state, 0, 'bloodline-rose-familiar', ['bloodline'])

    defender.health = defender.maxHealth = 5
    damageHero(state, 0, healing)
    healHero(state, 0, healing)

    const cast = plays(state).find(action => action.type === BATTLE_ACTION.CAST)
    let result = applyBattleAction(state, 0, cast)

    while (result.pendingSummon) result = place(result, result.players[0].board.indexOf(null))

    const [player, enemy] = result.players
    const familiars = player.board.filter(unit => unit?.cardId === ally.cardId)

    assert.equal(player.health, state.players[0].health - 6)
    assert.equal(enemy.board[0].health, 1)
    assert.equal(familiars.length, healing >= 10 ? BATTLE_RULES.BOARD_SLOTS : 1)
    assert.ok(familiars.every(unit => unit.attack === ally.attack && unit.health === ally.health && !unit.tags.includes('charge')))
  }
})

test('진홍 행렬은 내 영웅에게 피해 5를 주고 아군 혈족만 +2/+2 강화한다', () => {
  const state = scenario('bloodline-red-procession')
  const familiar = addUnit(state, 0, 'bloodline-rose-familiar', ['bloodline'])
  const recruit = addUnit(state, 0, 'emp-recruit')
  const opponent = addUnit(state, 1, familiar.cardId, ['bloodline'])
  const next = applyBattleAction(state, 0, plays(state).find(action => action.type === BATTLE_ACTION.CAST))
  const [player, enemy] = next.players

  assert.equal(player.health, state.players[0].health - 5)
  assert.equal(player.board[0].attack, familiar.attack + 2)
  assert.equal(player.board[0].health, familiar.health + 2)
  assert.equal(player.board[0].maxHealth, familiar.maxHealth + 2)
  assert.equal(player.board[1].attack, recruit.attack)
  assert.equal(player.board[1].maxHealth, recruit.maxHealth)
  assert.equal(enemy.board[0].attack, opponent.attack)
  assert.equal(enemy.board[0].maxHealth, opponent.maxHealth)
})

test('나탈리아의 권속은 영웅 능력·주문·부활로 전장에 들어온 턴에 적 하수인만 공격한다', () => {
  const familiar = 'bloodline-rose-familiar'

  for (const [actionType, cardId, count] of [
    [BATTLE_ACTION.POWER, familiar, 1],
    [BATTLE_ACTION.CAST, 'bloodline-crimson-rite', 3],
    [BATTLE_ACTION.CAST, 'bloodline-night-banquet', 1],
  ]) {
    let state = scenario(cardId)
    state.players[0].heroId = 'hero-natalia'
    state.players[0].graveyard.push({ cardId: familiar, instanceId: state.nextInstanceId++ })
    const ally = addUnit(state, 0, 'emp-recruit')
    const enemy = addUnit(state, 1, familiar)
    const action = legalBattleActions(state, 0).find(candidate => candidate.type === actionType)

    state = applyBattleAction(state, 0, action)
    while (state.pendingSummon) state = place(state, state.players[0].board.indexOf(null))

    const familiars = state.players[0].board.filter(unit => unit?.cardId === familiar)
    const attacks = legalBattleActions(state, 0).filter(candidate => candidate.type === BATTLE_ACTION.ATTACK)

    assert.equal(familiars.length, count)
    for (const unit of familiars) {
      assert.ok(unit.tags.includes('rush') && unit.tags.includes('lifesteal'))
      assert.deepEqual(attacks.filter(candidate => candidate.attackerId === unit.instanceId).map(candidate => candidate.target), [enemy.instanceId])
    }
    assert.ok(!state.players[0].board.find(unit => unit?.instanceId === ally.instanceId).tags.includes('rush'))
    assert.ok(!state.players[1].board[0].tags.includes('rush'))
  }
})

test('밤의 연회는 내 무덤의 핏빛 장미의 권속을 빈 칸만큼 부활시킨다', () => {
  const familiar = 'bloodline-rose-familiar'
  const recruit = 'emp-recruit'

  for (const [available, count] of [[BATTLE_RULES.BOARD_SLOTS, 2], [BATTLE_RULES.BOARD_SLOTS, 8], [2, 4], [0, 4], [2, 0]]) {
    const state = scenario('bloodline-night-banquet')
    const [player, enemy] = state.players
    const card = cardId => ({ cardId, instanceId: state.nextInstanceId++ })
    const familiars = Array.from({ length: count }, () => card(familiar))
    const other = card('bloodline-rose-guard')
    const exiled = card(familiar)
    const opposing = card(familiar)
    const expected = Math.min(available, count)

    player.graveyard = [other, ...familiars]
    player.exile = [exiled]
    enemy.graveyard = [opposing]
    for (let slot = available; slot < player.board.length; slot++) addUnit(state, 0, recruit)

    const cast = plays(state).find(action => action.type === BATTLE_ACTION.CAST)

    assert.equal(Boolean(cast), expected > 0)
    if (!cast) continue

    let next = applyBattleAction(state, 0, cast)

    while (next.pendingSummon) {
      const slot = next.players[0].board.indexOf(null)

      assert.notEqual(slot, -1)
      next = place(next, slot)
    }

    const revived = next.players[0].board.filter(unit => unit?.cardId === familiar)
    const ids = new Set(revived.map(unit => unit.instanceId))

    assert.equal(revived.length, expected)
    assert.equal(ids.size, expected)
    assert.ok(revived.every(unit => familiars.some(entry => entry.instanceId === unit.instanceId)))
    assert.deepEqual(next.players[0].graveyard, [other, ...familiars.filter(entry => !ids.has(entry.instanceId)), player.hand[0]])
    assert.deepEqual(next.players[0].exile, [exiled])
    assert.deepEqual(next.players[1].graveyard, [opposing])
    assert.equal(next.players[0].health, player.health)
  }
})

test('붉은 밤의 계승식은 착수 후 자해만 누적하고 회복과 적의 공격은 진행도를 바꾸지 않는다', () => {
  const projectId = 'bloodline-succession-rite'
  const definition = cardsById.get(projectId)
  const summonedCount = definition.effects.find(effect => effect.type === 'summon').amount
  const state = scenario(projectId)
  const herald = () => ({ cardId: 'bloodline-herald', instanceId: state.nextInstanceId++ })
  const opponent = addUnit(state, 1, 'emp-recruit')

  damageHero(state, 0, 4, false, undefined, 0)
  state.players[0].hand.push(herald(), herald())
  opponent.attack = 4

  const project = legalBattleActions(state, 0).find(action => action.type === BATTLE_ACTION.PROJECT)
  const started = applyBattleAction(state, 0, project)

  assert.equal(started.players[0].project.progress, 0)

  const hurt = applyBattleAction(started, 0, plays(started)[0])

  assert.equal(hurt.players[0].project.progress, 4)
  assert.equal(hurt.players[0].project.completed, false)

  hurt.active = 1
  const attacked = applyBattleAction(hurt, 1, { type: 'attack', attackerId: opponent.instanceId, target: HERO_TARGET })
  assert.equal(attacked.players[0].project.progress, 4)
  assert.equal(attacked.players[0].project.completed, false)

  healHero(attacked, 0, 8)
  refreshProjects(attacked)
  assert.equal(attacked.players[0].project.progress, 4)
  attacked.active = 0
  const pending = applyBattleAction(attacked, 0, plays(attacked)[0])
  const [player] = pending.players

  assert.equal(player.project.completed, true)
  assert.equal(pending.pendingSummon.remaining, summonedCount)
  assert.equal(player.hand.length, 0)

  let result = pending

  while (result.pendingSummon) result = place(result, result.players[0].board.indexOf(null))

  assert.equal(result.players[0].board.filter(unit => unit?.cardId === 'bloodline-rose-familiar').length, summonedCount)
  assert.equal(result.players[0].hand.length, 0)
  assert.equal(result.players[0].deck.length, player.deck.length)
})

test('계승식은 탈진과 적 중독을 제외하며 자해로 실제 잃은 생명력만 기록한다', () => {
  const state = scenario('bloodline-succession-rite')
  const started = applyBattleAction(state, 0, legalBattleActions(state, 0).find(action => action.type === BATTLE_ACTION.PROJECT))
  const player = started.players[0]

  player.deck = []
  drawCards(started, 0, 1)
  dealDamage(started, 1, 0, HERO_TARGET, 2, DAMAGE_KIND.POISON)
  damageHero(started, 0, 1)
  refreshProjects(started)
  assert.equal(player.project.progress, 0)
  assert.equal(player.stats[STAT.HERO_DAMAGE_TAKEN], 4)

  player.health = 2
  dealDamage(started, 0, 0, EFFECT_TARGET.FRIENDLY_HERO, 5)
  assert.equal(player.stats[STAT.HERO_SELF_DAMAGE_TAKEN], 2)
  assert.equal(player.stats[STAT.HERO_DAMAGE_TAKEN], 6)
})

test('나탈리아는 죽을 때 내 패에 핏빛 재초대장이 없으면 한 장을 생성한다', () => {
  const nataliaId = 'bloodline-natalia'
  const invitationId = 'bloodline-reinvitation'

  for (const alreadyHeld of [false, true]) {
    const state = scenario(nataliaId)
    const [player, enemy] = state.players
    const natalia = addUnit(state, 0, nataliaId)
    const held = { cardId: invitationId, instanceId: state.nextInstanceId++ }

    if (alreadyHeld) player.hand.push(held)
    enemy.hand = [{ cardId: invitationId, instanceId: state.nextInstanceId++ }]
    natalia.health = 0

    collectDeaths(state)
    runEffects(state)

    const invitations = player.hand.filter(card => card.cardId === invitationId)

    assert.equal(invitations.length, 1)
    assert.equal(invitations[0].instanceId === held.instanceId, alreadyHeld)
  }
})

test('핏빛 재초대장은 전장이 가득 차 있어도 희생한 혈족의 자리에 나탈리아를 부활시킨다', () => {
  const state = scenario('bloodline-reinvitation')
  const [player] = state.players
  const natalia = { cardId: 'bloodline-natalia', instanceId: state.nextInstanceId++ }
  const offering = addUnit(state, 0, 'bloodline-rose-familiar', ['bloodline'])

  player.graveyard.push(natalia)
  while (player.board.includes(null)) addUnit(state, 0, 'emp-recruit')

  const [cast] = plays(state)

  assert.equal(cast.choices.offering, offering.instanceId)

  const pending = applyBattleAction(state, 0, cast)

  assert.equal(pending.players[0].board[0], null)
  assert.equal(pending.pendingSummon.entry.instanceId, natalia.instanceId)

  const result = place(pending, 0)

  assert.equal(result.players[0].board[0].instanceId, natalia.instanceId)
  assert.deepEqual(result.players[0].board.slice(1), player.board.slice(1))
  assert.ok(result.players[0].graveyard.some(card => card.instanceId === offering.instanceId))
  assert.ok(!result.players[0].graveyard.some(card => card.instanceId === natalia.instanceId))
})

test('핏빛 재초대장은 장비가 희생 대상의 죽음을 막으면 빈 칸이 있어도 나탈리아를 부활시키지 않는다', () => {
  const state = scenario('bloodline-reinvitation')
  const player = state.players[0]
  const offering = addUnit(state, 0, 'bloodline-rose-familiar', ['bloodline'])
  const natalia = { cardId: 'bloodline-natalia', instanceId: state.nextInstanceId++ }

  offering.equipment = [{ cardId: 'principia-engineer-heart-jacket', instanceId: state.nextInstanceId++ }]
  player.graveyard.push(natalia)

  const cast = plays(state).find(action => action.choices.offering === offering.instanceId)
  const result = applyBattleAction(state, 0, cast)

  assert.equal(result.players[0].board[0].instanceId, offering.instanceId)
  assert.equal(result.players[0].board[0].health, 1)
  assert.ok(result.players[0].graveyard.some(card => card.instanceId === natalia.instanceId))
  assert.equal(result.pendingSummon, null)
})
