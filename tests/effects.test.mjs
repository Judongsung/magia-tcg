import assert from 'node:assert/strict'
import test from 'node:test'
import { officialCards as cards } from '../src/data/index.ts'
import { applyBattleAction, legalBattleActions } from '../src/game/battle/index.ts'
import { supportsCard } from '../src/game/battle/resolution/effectPlan.ts'
import { placeUnit, usesWholeBoard } from '../src/game/battle/board/board.ts'
import { applyStatBuff, refreshAuras } from '../src/game/battle/board/auras.ts'
import { calculateBoardAuras } from '../src/game/battle/board/calculateBoardAuras.ts'
import { damageHero, dealDamage, healHero } from '../src/game/battle/combat/damage.ts'
import { targetCandidates } from '../src/game/battle/effects/targets.ts'
import { drawCards } from '../src/game/battle/turn/drawCards.ts'
import { BATTLE_ACTION, BATTLE_RULES } from '../src/constants/battle/rules.ts'
import { STAT } from '../src/constants/battle/stats.ts'
import { getGameText } from '../src/locales/index.ts'
import { optionText } from '../src/locales/battleText.ts'
import { cardsById } from '../src/data/cards/index.ts'
import { effectiveCardCost } from '../src/game/battle/cardCost.ts'
import { setCardCost } from '../src/game/battle/effects/resources/setCardCost.ts'
import { collectDeaths } from '../src/game/battle/combat/deaths.ts'
import { runEffects } from '../src/game/battle/resolution/runEffects.ts'

import { scenario, addUnit } from './scenario.mjs'

function plays(state) {
  return legalBattleActions(state, 0).filter(action => ['cast', 'mana-token', 'summon'].includes(action.type))
}

function place(state, slot) {
  return applyBattleAction(state, state.pendingSummon.controller, { type: 'place-summon', slot })
}

test('카스투노바의 장로는 영웅 누적 회복량이 10 이상일 때 권속을 빈 칸만큼 최대 둘 소환한다', () => {
  for (const [healing, freeSlots, expected] of [[9, 3, 0], [10, 3, 2], [10, 2, 1], [10, 1, 0]]) {
    const state = scenario('bloodline-kastunova-elder')
    const [player] = state.players

    damageHero(state, 0, healing)
    healHero(state, 0, healing)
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

test('면역 오라는 적용 순서와 무관하게 다른 오라를 막고 사라지면 즉시 복원한다', () => {
  const familiar = 'bloodline-rose-familiar'
  const provider = { ...cardsById.get('emp-recruit'), id: 'test-immunity-aura', auras: [
    { type: 'stat', attack: 2, target: 'allFriendlyUnits' },
    { type: 'grantTag', tag: 'immune', target: 'rightFriendlyUnit' },
    { type: 'damageReduction', reduction: 1, target: 'adjacentAllies' },
    { type: 'stat', attack: 1, target: 'allFriendlyUnits', includeImmune: true },
  ] }
  const state = scenario('emp-recruit', undefined, [provider])
  const player = state.players[0]
  player.heroId = 'hero-natalia'
  placeUnit(state, 0, 0, { cardId: provider.id, instanceId: state.nextInstanceId++ })
  placeUnit(state, 0, 1, { cardId: familiar, instanceId: state.nextInstanceId++ })
  const unit = player.board[1]
  const attack = unit.attack

  for (let i = 0; i < 3; i++) {
    refreshAuras(state)
    assert.ok(unit.tags.includes('immune'))
    assert.ok(!unit.tags.includes('rush'))
    assert.equal(unit.attack, attack + 1)
    assert.equal(unit.damageReduction, undefined)
  }

  player.board[3] = player.board[0]
  player.board[0] = null
  refreshAuras(state)
  assert.ok(!unit.tags.includes('immune'))
  assert.ok(unit.tags.includes('rush'))
  assert.equal(unit.attack, attack + 3)
})

test('면역 하수인은 명시적으로 허용한 효과만 받으며 전투 피해를 정상적으로 받는다', () => {
  for (const includeImmune of [false, true]) {
    const spell = { ...cardsById.get('emp-volley'), id: 'test-immune-effects', effects: [
      { trigger: 'onPlay', type: 'damage', target: 'allEnemyUnits', amount: 2, includeImmune },
      { trigger: 'onPlay', type: 'applyStatus', target: 'allEnemyUnits', status: 'poison', stacks: 1, includeImmune },
    ] }
    const state = scenario(spell.id, undefined, [spell])
    const target = addUnit(state, 1, 'krapadila-cardinal-abraham', ['immune'])
    const ids = targetCandidates(state, 0, 0, 'chosenAnyEnemyUnit', { includeImmune })
    assert.deepEqual(ids, includeImmune ? [target.instanceId] : [])

    const next = applyBattleAction(state, 0, plays(state)[0])
    const after = next.players[1].board[0]
    assert.equal(after.health, target.health - (includeImmune ? 2 : 0))
    assert.equal(after.statuses?.poison?.stacks ?? 0, Number(includeImmune))
    assert.equal(dealDamage(next, 0, 0, after.instanceId, 1, 'combat'), 1)
  }
})

test('면역 하수인은 자신의 효과와 미리 정해진 대상에 대한 후속 효과도 차단한다', () => {
  const source = { ...cardsById.get('emp-recruit'), id: 'test-grant-immunity', effects: [
    { trigger: 'onPlay', type: 'grantTag', target: 'self', tag: 'immune' },
    { trigger: 'onPlay', type: 'buff', target: 'self', attack: 4 },
    { trigger: 'onPlay', type: 'buff', target: 'self', attack: 1, includeImmune: true },
  ] }
  const state = scenario(source.id, undefined, [source])
  const next = applyBattleAction(state, 0, plays(state)[0])

  assert.equal(next.players[0].board[0].attack, source.attack + 1)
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

test('붉은 밤의 계승식은 착수 이후 피해 목표를 채우면 권속을 소환한다', () => {
  const projectId = 'bloodline-succession-rite'
  const definition = cardsById.get(projectId)
  const summonedCount = definition.effects.find(effect => effect.type === 'summon').amount
  const servantDamage = 3
  const state = scenario(projectId)
  const servant = { cardId: 'bloodline-house-servant', instanceId: state.nextInstanceId++ }
  const opponent = addUnit(state, 1, 'emp-recruit')

  damageHero(state, 0, 4)
  state.players[0].hand.push(servant)
  opponent.attack = definition.project.goal - servantDamage

  const project = legalBattleActions(state, 0).find(action => action.type === BATTLE_ACTION.PROJECT)
  const started = applyBattleAction(state, 0, project)

  assert.equal(started.players[0].project.progress, 0)

  const hurt = applyBattleAction(started, 0, plays(started).find(action => action.instanceId === servant.instanceId))

  assert.equal(hurt.players[0].project.progress, servantDamage)
  assert.equal(hurt.players[0].project.completed, false)

  hurt.active = 1
  const pending = applyBattleAction(hurt, 1, { type: 'attack', attackerId: opponent.instanceId, target: 'hero' })
  const [player] = pending.players

  assert.equal(player.project.completed, true)
  assert.equal(pending.pendingSummon.remaining, summonedCount)
  assert.equal(player.hand.length, 0)

  let result = pending

  for (let slot = 1; slot <= summonedCount; slot++) result = place(result, slot)

  assert.equal(result.players[0].board.filter(unit => unit?.cardId === 'bloodline-rose-familiar').length, summonedCount)
  assert.equal(result.players[0].hand.length, 0)
  assert.equal(result.players[0].deck.length, player.deck.length)
})

test('영웅이 받은 피해 통계에 탈진의 실제 피해가 기록된다', () => {
  const state = scenario('bloodline-succession-rite')
  const [player] = state.players

  player.deck = []
  player.health = 2
  drawCards(state, 0, 2)

  assert.equal(player.stats[STAT.HERO_DAMAGE_TAKEN], 2)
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

test('대전 동안 비용을 올리는 보정은 기존 비용 고정 효과와 합산된다', () => {
  const state = scenario('bloodline-reinvitation')
  const [entry] = state.players[0].hand
  const card = cardsById.get(entry.cardId)

  setCardCost.apply({ state, owner: 0, effect: { cardId: card.id, operation: 'add', amount: 2 } })
  assert.equal(effectiveCardCost(entry, card, state, 0), card.cost + 2)

  setCardCost.apply({ state, owner: 0, effect: { cardId: card.id, amount: 1 } })
  assert.equal(effectiveCardCost(entry, card, state, 0), 3)
})

test('당주의 귀환은 희생한 혈족의 능력치를 나탈리아에게 부여하고 재초대장 비용을 1 감소시킨다', () => {
  const state = scenario('bloodline-return')
  const player = state.players[0]
  const natalia = { cardId: 'bloodline-natalia', instanceId: state.nextInstanceId++ }
  const existing = { cardId: 'bloodline-reinvitation', instanceId: state.nextInstanceId++ }
  const reinvitationCost = cardsById.get(existing.cardId).cost
  const anotherSpell = { cardId: 'bloodline-return', instanceId: state.nextInstanceId++ }
  const [source] = player.hand
  const sourceCost = effectiveCardCost(source, cardsById.get(source.cardId), state, 0)

  player.graveyard.push(natalia)
  player.hand.push(existing, anotherSpell)
  const offering = addUnit(state, 0, 'bloodline-rose-familiar', ['bloodline', 'lifesteal'])
  addUnit(state, 0, 'bloodline-rose-familiar', ['bloodline', 'lifesteal'])
  applyStatBuff(state, 0, offering, 3, 4, 1)
  refreshAuras(state)
  dealDamage(state, 1, 0, offering.instanceId, 1)

  const cast = plays(state).find(action => action.instanceId === source.instanceId && action.choices.offering === offering.instanceId)
  const pending = applyBattleAction(state, 0, cast)
  const result = place(pending, 0)
  const own = result.players[0]
  const cost = (entry, owner = 0) => effectiveCardCost(entry, cardsById.get(entry.cardId), result, owner)
  const revived = own.board[0]
  const printed = cardsById.get(natalia.cardId)

  assert.ok(own.graveyard.some(card => card.instanceId === offering.instanceId))
  assert.equal(revived.instanceId, natalia.instanceId)
  assert.deepEqual([revived.attack, revived.health, revived.maxHealth],
    [printed.attack + offering.attack, printed.health + offering.health, printed.health + offering.health])
  assert.equal(cost(existing), reinvitationCost - 1)
  assert.equal(cost(existing, 1), reinvitationCost)
  assert.equal(cost(anotherSpell), sourceCost)

  const heldIndex = own.hand.findIndex(card => card.instanceId === existing.instanceId)
  const [discarded] = own.hand.splice(heldIndex, 1)

  own.graveyard.push(discarded)
  revived.health = 0
  collectDeaths(result)
  runEffects(result)
  const created = own.hand.find(entry => entry.cardId === existing.cardId && entry.instanceId !== existing.instanceId)

  assert.ok(created)
  assert.equal(cost(created), reinvitationCost - 1)

  own.mana = reinvitationCost - 1
  const replay = plays(result).find(action => action.instanceId === created.instanceId)

  assert.ok(replay)
  assert.equal(applyBattleAction(result, 0, replay).players[0].mana, 0)
})

test('당주의 귀환은 덱에 있는 나탈리아를 그대로 두고 재초대장 할인을 누적한다', () => {
  const cardId = 'bloodline-return'
  let state = scenario(cardId)
  const natalia = { cardId: 'bloodline-natalia', instanceId: state.nextInstanceId++ }
  const entry = { cardId: 'bloodline-reinvitation', instanceId: state.nextInstanceId++ }
  const definition = cardsById.get(entry.cardId)

  state.players[0].deck = [natalia]
  state.players[0].hand = [entry]
  for (let discounts = 1; discounts <= definition.cost + 1; discounts++) {
    const player = state.players[0]
    const copy = { cardId, instanceId: state.nextInstanceId++ }

    player.hand.push(copy)
    player.mana = 10
    addUnit(state, 0, 'bloodline-rose-familiar', ['bloodline'])

    const cast = plays(state).find(action => action.instanceId === copy.instanceId)

    state = applyBattleAction(state, 0, cast)
    assert.deepEqual(state.players[0].deck, [natalia])
    assert.deepEqual(state.players[0].hand, [entry])
    assert.equal(effectiveCardCost(entry, definition, state, 0), Math.max(0, definition.cost - discounts))
  }
})

test('당주의 귀환은 아군 혈족이 필요하며 가득 찬 전장에서도 희생한 자리에 부활시킨다', () => {
  const state = scenario('bloodline-return')
  const player = state.players[0]
  const natalia = { cardId: 'bloodline-natalia', instanceId: state.nextInstanceId++ }
  const entry = { cardId: 'bloodline-reinvitation', instanceId: state.nextInstanceId++ }
  const definition = cardsById.get(entry.cardId)

  player.graveyard = [natalia]
  const offering = addUnit(state, 0, 'bloodline-rose-familiar', ['bloodline'])
  while (player.board.includes(null)) addUnit(state, 0, 'emp-recruit')

  const [cast, ...alternatives] = plays(state)
  assert.deepEqual(alternatives, [])
  assert.equal(cast.choices.offering, offering.instanceId)

  const pending = applyBattleAction(state, 0, cast)
  assert.deepEqual(legalBattleActions(pending, 0), [{ type: BATTLE_ACTION.PLACE_SUMMON, slot: 0 }])
  const result = place(pending, 0)
  const own = result.players[0]

  assert.equal(own.board[0].instanceId, natalia.instanceId)
  assert.deepEqual(own.board.slice(1), player.board.slice(1))
  assert.equal(effectiveCardCost(entry, definition, result, 0), definition.cost - 1)

  offering.tags = []
  assert.deepEqual(plays(state), [])

  offering.tags = ['bloodline', 'immune']
  assert.deepEqual(plays(state), [])

  offering.tags = ['bloodline']
  offering.equipment = [{ cardId: 'principia-engineer-heart-jacket', instanceId: state.nextInstanceId++ }]
  const survived = applyBattleAction(state, 0, cast)

  assert.equal(survived.players[0].board[0].instanceId, offering.instanceId)
  assert.deepEqual(survived.players[0].graveyard.filter(card => card.cardId === natalia.cardId), [natalia])
  assert.equal(survived.pendingSummon, null)
  assert.equal(effectiveCardCost(entry, definition, survived, 0), definition.cost - 1)
})

for (const order of [['bloodline-return', 'tower-miriam'], ['tower-miriam', 'bloodline-return']]) {
  test(`재초대장은 미리암이 전장을 떠날 때 미리암의 할인만 잃는다 (${order.join(' → ')})`, () => {
    let state = scenario(order[0])
    const reinvitation = { cardId: 'bloodline-reinvitation', instanceId: state.nextInstanceId++ }

    const definition = cardsById.get(reinvitation.cardId)
    const costWithoutMiriam = definition.cost - 1
    const costWithMiriam = Math.max(0, costWithoutMiriam - 1)

    state.players[0].hand.push({ cardId: order[1], instanceId: state.nextInstanceId++ }, reinvitation)
    addUnit(state, 0, 'bloodline-rose-familiar', ['bloodline'])
    addUnit(state, 0, 'bloodline-rose-familiar', ['bloodline'])
    for (const cardId of order) {
      const player = state.players[0]
      const entry = player.hand.find(card => card.cardId === cardId)

      player.mana = 10
      state = applyBattleAction(state, 0, plays(state).find(action => action.instanceId === entry.instanceId))
    }

    const player = state.players[0]
    const cost = () => effectiveCardCost(reinvitation, definition, state, 0)
    const cast = () => plays(state).find(action => action.instanceId === reinvitation.instanceId)

    player.graveyard.push({ cardId: 'bloodline-natalia', instanceId: state.nextInstanceId++ })
    player.mana = costWithMiriam
    assert.equal(cost(), costWithMiriam)
    assert.equal(applyBattleAction(state, 0, cast()).players[0].mana, 0)

    const miriam = player.board.find(unit => unit?.cardId === 'tower-miriam')

    miriam.health = 0
    collectDeaths(state)
    runEffects(state)
    assert.equal(cost(), costWithoutMiriam)
    assert.equal(cast(), undefined)
    player.mana = costWithoutMiriam
    assert.equal(applyBattleAction(state, 0, cast()).players[0].mana, 0)
  })
}

test('전선 용접기사는 실제 수복량만 기록하고 수복에 성공한 경우에만 드로우한다', () => {
  const state = scenario('principia-field-welder')
  const ally = addUnit(state, 0, 'emp-guard', ['stealth'])
  const immune = addUnit(state, 0, 'emp-recruit', ['immune'])
  const enemy = addUnit(state, 1, 'emp-recruit')

  immune.health--
  enemy.health--

  const withoutTarget = applyBattleAction(state, 0, plays(state)[0])

  assert.equal(withoutTarget.players[0].repairsPerformed, 0)
  assert.equal(withoutTarget.players[0].hand.length, 0)
  assert.equal(withoutTarget.players[0].deck.length, state.players[0].deck.length)

  ally.health--

  const actions = plays(state)
  const repaired = applyBattleAction(state, 0, actions[0]).players[0]

  assert.ok(actions.every(action => action.choices.weldTarget === ally.instanceId))
  assert.equal(repaired.board[0].health, ally.maxHealth)
  assert.equal(repaired.repairsPerformed, 1)
  assert.deepEqual(repaired.hand, [state.players[0].deck.at(-1)])
  assert.equal(repaired.board[1].health, immune.health)
  assert.throws(() => applyBattleAction(state, 0, { ...actions[0], choices: { weldTarget: enemy.instanceId } }))
})

test('모신의 대직조는 최대 생명력과 현재 생명력을 함께 강화한 뒤 부족한 만큼 봉합한다', () => {
  const state = scenario('seria-grand-weaving')
  const guard = addUnit(state, 0, 'emp-guard')
  const recruit = addUnit(state, 0, 'emp-recruit')

  guard.health -= 3
  recruit.health--

  const pending = applyBattleAction(state, 0, plays(state)[0])
  const done = place(place(pending, 4), 2).players[0]

  assert.deepEqual([done.board[0].health, done.board[0].maxHealth], [5, 6])
  assert.deepEqual([done.board[1].health, done.board[1].maxHealth], [4, 4])
  assert.equal(done.repairsPerformed, 3)
  assert.equal(done.hand.length, 1)
})

test('공성 절차 개시 도중 황제의 등장 피해를 받아도 봉합 대상은 주문 사용 시점에 고정된다', () => {
  const state = scenario('principia-siege-protocol')
  const healthy = addUnit(state, 0, 'emp-guard')
  const injured = addUnit(state, 0, 'emp-guard')
  const emperor = addUnit(state, 1, 'emp-emperor-martial')

  injured.health--
  emperor.health = 2

  const result = applyBattleAction(state, 0, plays(state)[0])
  const done = result.players[0]

  assert.equal(result.pendingSummon, null)

  assert.equal(done.board[0].health, healthy.maxHealth - 1)
  assert.equal(done.board[1].health, injured.maxHealth)
  assert.equal(done.repairsPerformed, 2)
})

test('아군이 다치지 않아도 모신의 봉합은 카드를 뽑고 전술 전환의 수습 선택지는 닫힌다', () => {
  const state = scenario('seria-mending')
  const done = applyBattleAction(state, 0, plays(state)[0]).players[0]

  assert.deepEqual(done.hand, [state.players[0].deck.at(-1)])
  assert.equal(done.repairsPerformed, 0)

  const pivot = scenario('neutral-tactical-pivot')
  const ally = addUnit(pivot, 0, 'emp-guard')

  assert.deepEqual(plays(pivot), [])
  ally.health = 1

  const [recovery] = plays(pivot)
  const result = applyBattleAction(pivot, 0, recovery).players[0]

  assert.equal(recovery.choices['neutral-tactical-pivot'], 'recovery')
  assert.equal(result.board[0].health, ally.maxHealth)
  assert.equal(result.repairsPerformed, 3)
})

test('야간 양산은 비용을 한 번 내고 각 자리를 선택한 뒤 기존 자동인형만 강화한다', () => {
  const state = scenario('principia-mass-automata')
  const doll = addUnit(state, 0, 'principia-clockwork-doll', ['automaton'])
  const recruit = addUnit(state, 0, 'emp-recruit')
  const [cast] = plays(state)
  const pending = applyBattleAction(state, 0, cast)

  assert.equal(pending.players[0].mana, 5)
  assert.deepEqual(pending.players[0].hand, [])
  assert.equal(pending.players[0].graveyard.at(-1).instanceId, cast.instanceId)
  assert.deepEqual(legalBattleActions(pending, 1), [])
  assert.deepEqual(legalBattleActions(pending, 0).map(action => action.slot), [2, 3, 4, 5])
  assert.throws(() => place(pending, 0), /Illegal battle action/)
  assert.throws(() => applyBattleAction(pending, 1, { type: 'place-summon', slot: 5 }), /Illegal battle action/)
  assert.throws(() => applyBattleAction(pending, 0, { type: 'end-turn' }), /Illegal battle action/)

  const first = place(pending, 5)
  const second = place(first, 2)

  assert.equal(second.players[0].board[0].attack, doll.attack)
  assert.throws(() => place(second, 2), /Illegal battle action/)

  const done = place(second, 3)
  const board = done.players[0].board

  assert.deepEqual(place(JSON.parse(JSON.stringify(second)), 3), done)
  assert.equal(done.pendingSummon, null)
  assert.equal(done.players[0].mana, 5)
  assert.deepEqual([board[0].attack, board[0].health], [doll.attack + 1, doll.health + 1])
  assert.deepEqual(board[1], recruit)
  assert.deepEqual([5, 2, 3].map(slot => board[slot].instanceId), [0, 1, 2].map(i => state.nextInstanceId + i))

  for (const slot of [5, 2, 3]) {
    assert.deepEqual([board[slot].cardId, board[slot].attack, board[slot].health], ['principia-clockwork-doll', 2, 2])
    assert.equal(board[slot].summonedTurn, state.turn)
  }
})

test('소환할 칸이 부족하면 가능한 만큼 배치하고 후속 효과를 한 번 실행한다', () => {
  const state = scenario('tower-trickster-commotion')

  while (state.players[1].board.filter(unit => !unit).length > 1) {
    addUnit(state, 1, 'emp-recruit')
  }

  const pending = applyBattleAction(state, 0, plays(state)[0])

  assert.equal(pending.pendingSummon.controller, 0)
  assert.equal(pending.pendingSummon.boardOwner, 1)
  assert.equal(pending.players[0].hand.length, 0)

  const done = place(pending, 5)

  assert.equal(done.players[1].board[5].cardId, 'tower-trickster-rabbit')
  assert.equal(done.nextInstanceId, state.nextInstanceId + 1)
  assert.equal(done.players[0].hand.length, 2)
  assert.equal(done.pendingSummon, null)

  addUnit(state, 1, 'emp-recruit')

  const full = applyBattleAction(state, 0, plays(state)[0])

  assert.equal(full.pendingSummon, null)
  assert.equal(full.players[0].hand.length, 2)
  assert.equal(full.nextInstanceId, state.nextInstanceId)

  const mandatory = scenario('principia-assembly-shift')

  while (mandatory.players[0].board.includes(null)) addUnit(mandatory, 0, 'emp-recruit')
  assert.deepEqual(plays(mandatory), [])
})

test('동시에 죽은 두 황제는 상대 차례에도 한 번만 변신하고 새 황제의 등장 피해가 적용된다', () => {
  const state = scenario('emp-volley')
  const ally = addUnit(state, 0, 'emp-recruit')

  for (let copy = 0; copy < 2; copy++) {
    const emperor = addUnit(state, 1, 'emp-emperor-martial')

    emperor.health = 3
  }

  const done = applyBattleAction(state, 0, plays(state)[0])

  assert.equal(done.active, 0)
  assert.equal(done.players[1].graveyard.length, 2)
  assert.equal(done.pendingSummon, null)
  assert.deepEqual(applyBattleAction(state, 0, plays(state)[0]), done)
  assert.ok(done.players[1].board.some(unit => unit?.cardId === 'emp-emperor-arcane'))
  assert.equal(done.players[1].board.filter(Boolean).length, 1)
  assert.equal(done.players[0].board[0].health, ally.health - 1)
  assert.deepEqual(done.players[0].usedSummonKeys, [])
})

test('앞선 피해로 패배하면 뒤의 소환은 위치를 요청하지 않는다', () => {
  const state = scenario('bloodline-crimson-rite')

  state.players[0].health = 4

  const done = applyBattleAction(state, 0, plays(state)[0])

  assert.equal(done.result.winner, 1)
  assert.equal(done.pendingSummon, null)
  assert.equal(done.nextInstanceId, state.nextInstanceId)
})

test('공수 전환의 번역 선택지 ID와 실제 효과 및 대상 ID가 일치한다', () => {
  const state = scenario('emp-stance-transition')
  const ally = addUnit(state, 0, 'emp-recruit')
  const card = cards.find(c => c.id === 'emp-stance-transition')
  const effect = card.effects[0]
  const copy = getGameText().cards[card.id]
  const actions = plays(state)

  assert.equal(actions.length, 2)

  for (const action of actions) {
    const mode = action.choices[effect.choiceId]
    const option = optionText(copy, effect, mode)
    const after = applyBattleAction(state, 0, action)
    const unit = after.players[0].board[0]

    assert.equal(action.choices.stanceTarget, ally.instanceId)
    assert.equal(option.name, mode === 'attack' ? '공격 태세' : '방어 태세')
    assert.deepEqual([unit.attack, unit.health], mode === 'attack' ? [3, 2] : [1, 5])
    assert.equal(after.players[0].graveyard.at(-1).cardId, card.id)
  }

  const forged = { ...actions[0], choices: { ...actions[0].choices, stanceTarget: -1 } }

  assert.throws(() => applyBattleAction(state, 0, forged), /Illegal battle action/)
  assert.equal(state.players[0].mana, 10)
})

test('필수 대상이 없는 주문과 대상을 생략할 수 있는 하수인 출전', () => {
  const spell = scenario('neutral-missile')
  const minion = scenario('emp-general')

  addUnit(spell, 1, 'emp-guard', ['stealth'])
  addUnit(spell, 1, 'emp-guard', ['immune'])
  assert.deepEqual(plays(spell), [])
  assert.ok(applyBattleAction(minion, 0, plays(minion)[0]).players[0].board[0])

  const victim = addUnit(spell, 1, 'emp-recruit')
  const [action] = plays(spell)
  const after = applyBattleAction(spell, 0, action)

  assert.equal(after.players[1].graveyard.at(-1).instanceId, victim.instanceId)
})

test('광역 피해는 은신을 포함하고 보호막·면역을 존중하며 죽음 효과를 한 번 처리한다', () => {
  const state = scenario('emp-volley')
  const enemy = state.players[1]
  const dead = addUnit(state, 1, 'bloodline-coffin-keeper', ['stealth'])
  const shielded = addUnit(state, 1, 'emp-recruit', ['shield'])
  const immune = addUnit(state, 1, 'emp-recruit', ['immune'])

  dead.health = 1
  enemy.health = 20

  const after = applyBattleAction(state, 0, plays(state)[0]).players[1]

  assert.equal(after.health, 20)
  assert.equal(after.board.filter(unit => unit?.cardId === 'bloodline-rose-familiar').length, 2)
  assert.deepEqual(after.graveyard.at(-1), { cardId: dead.cardId, instanceId: dead.instanceId })
  assert.equal(after.board[1].health, shielded.health)
  assert.ok(!after.board[1].tags.includes('shield'))
  assert.equal(after.board[2].health, immune.health)
})

test('효과 배열 순서와 중간 승패 판정으로 후속 드로우가 결정된다', () => {
  const state = scenario('bloodline-blood-oath')
  const [action] = plays(state)
  const after = applyBattleAction(state, 0, action)

  assert.equal(after.players[0].health, 27)
  assert.equal(after.players[0].hand.length, 2)
  state.players[0].health = 3

  const lethal = applyBattleAction(state, 0, action)

  assert.equal(lethal.result.winner, 1)
  assert.equal(lethal.players[0].deck.length, state.players[0].deck.length)
})

test('등장 피해와 전투 사망으로 유발된 드로우 및 탈진', () => {
  const state = scenario('emp-emperor-arcane')
  const defender = addUnit(state, 1, 'tower-archive-golem')

  defender.health = 2
  state.players[1].deck = []

  const summoned = applyBattleAction(state, 0, plays(state)[0])
  const attack = legalBattleActions(summoned, 0).find(a => a.type === 'attack' && a.target === defender.instanceId)
  const after = applyBattleAction(summoned, 0, attack)

  assert.equal(summoned.players[1].board[0].health, 1)
  assert.equal(after.players[1].fatigue, 1)
  assert.equal(after.players[1].health, 29)
})

test('손패 한도까지 뽑기는 주문을 손에서 뺀 뒤 계산하고 일반 드로우는 넘친 카드를 태운다', () => {
  const refill = scenario('neutral-wandering-para')
  const filled = applyBattleAction(refill, 0, plays(refill)[0])

  assert.equal(filled.players[0].hand.length, 10)
  assert.equal(filled.players[0].deck.length, refill.players[0].deck.length - 10)

  const draw = scenario('neutral-deep-study')
  const player = draw.players[0]

  while (player.hand.length < 10) {
    player.hand.push(player.deck.pop())
  }

  const action = plays(draw).find(a => a.instanceId === player.hand[0].instanceId)
  const after = applyBattleAction(draw, 0, action).players[0]

  assert.equal(after.hand.length, 10)
  assert.deepEqual(after.graveyard.slice(-2), [player.deck.at(-2), player.deck.at(-3)])
})

test('모든 카드의 합법 행동을 끝까지 적용하며, 입장 조건과 대상 조건을 검사한다', () => {
  for (const card of cards) {
    assert.ok(getGameText().cards[card.id]?.name)
    assert.ok(supportsCard(card), card.id)

    const state = scenario(card.id)
    const player = state.players[0]
    const source = player.hand[0]
    const entry = cardId => ({ cardId, instanceId: state.nextInstanceId++ })

    Object.assign(player.stats, { heroPowerUses: 1, spellsPlayed: 6, unitsDestroyed: 3, associationCardsPlayed: 5, heroHealingDone: 16 })
    player.summonedByCard['krapadila-dragon-god'] = 1
    player.statuses.technologyProgress = { stacks: 3, duration: null, applier: 0, sourceId: source.instanceId }
    player.graveyard.push(...[
      'emp-recruit', 'emp-haran', 'bloodline-natalia', 'bloodline-rose-familiar',
      'principia-engineer-heart-rose', 'principia-mana-absorber',
    ].map(entry))
    player.exile.push(entry('emp-recruit'))
    player.deck.push(entry('principia-engineer-heart-code'))
    player.hand.push(entry('krapadila-undying-ember'), entry('krapadila-undying-ember'), entry('krapadila-undying-ember'))

    const needsBloodlineOffering = card.effects.some(effect => effect.type === 'sacrificeUnit'
      && effect.target === 'chosenFriendlyUnit' && effect.filter?.tag === 'bloodline')
    const hostId = card.equip?.filter?.cardId ?? (needsBloodlineOffering ? 'bloodline-rose-familiar' : 'principia-engineer-heart-code')
    const host = addUnit(state, 0, hostId, cards.find(c => c.id === hostId).tags)
    const enemy = addUnit(state, 1, 'emp-guard')

    host.health = Math.max(1, host.health - 1)
    host.equipment = [entry('neutral-kingless-crown')]
    enemy.equipment = [entry('neutral-kingless-crown')]
    if (card.id === 'seria-unravel') {
      host.links = [enemy.instanceId]
      enemy.links = [host.instanceId]
    }
    for (const unit of [host, enemy]) unit.statuses = { poison: { stacks: 1, duration: 2, applier: 0, sourceId: source.instanceId } }
    if (card.id === 'emp-moonlit-final-duel') player.project = { ...entry('emp-haran-hellscape'), progress: 0, baseline: 0, completed: false }
    if (usesWholeBoard(card)) player.board.fill(null)
    if (card.cost > player.mana) source.costAdjustment = player.mana - card.cost

    const actions = legalBattleActions(state, 0).filter(action => action.instanceId === source.instanceId)

    assert.ok(actions.length, card.id)
    for (const action of actions) {
      let next = applyBattleAction(state, 0, action)
      let decisions = 0

      while (next.pendingChoice || next.pendingSummon) {
        assert.ok(++decisions <= 20, card.id)

        const [choice] = legalBattleActions(next, 0)

        assert.ok(choice, card.id)
        next = applyBattleAction(next, 0, choice)
      }
      assert.ok(next.result || next.players.every(side => side.board.every(unit => !unit || unit.health > 0)), card.id)
    }
  }

  const state = scenario('association-enforcement-officer')

  assert.deepEqual(plays(state), [])
  state.players[0].stats.unitsDestroyed = 1
  assert.ok(plays(state).length)
})

test('규격 부품 상자는 별개의 부품을 생성하고 손패에서 넘친 사본만 무덤에 보낸다', () => {
  const state = scenario('principia-parts-cache')
  const player = state.players[0]
  const source = player.hand[0]

  while (player.hand.length < 10) {
    player.hand.push(player.deck.pop())
  }
  addUnit(state, 0, 'emp-recruit')

  const cast = plays(state).find(action => action.instanceId === source.instanceId)
  const next = applyBattleAction(state, 0, cast)
  const kept = next.players[0].hand.at(-1)
  const burned = next.players[0].graveyard.at(-1)

  assert.equal(next.players[0].hand.length, 10)
  assert.equal(kept.cardId, 'principia-spare-part')
  assert.equal(burned.cardId, kept.cardId)
  assert.notEqual(kept.instanceId, burned.instanceId)
  assert.equal(next.nextInstanceId, state.nextInstanceId + 2)

  const usePart = plays(next).find(action => action.instanceId === kept.instanceId && action.choices['principia-spare-part'] === 'power')
  const played = applyBattleAction(next, 0, usePart)

  assert.equal(played.players[0].board[0].attack, 3)
})

test('황녀 평강은 현재 공격력을 아군 친위대에 더하고 전장을 떠나면 오라를 해제한다', () => {
  const state = scenario('emp-pyeonggang')

  placeUnit(state, 0, 0, { cardId: 'emp-princess-escort', instanceId: state.nextInstanceId++ })
  placeUnit(state, 0, 1, { cardId: 'emp-last-guard', instanceId: state.nextInstanceId++ })
  placeUnit(state, 0, 2, { cardId: 'emp-recruit', instanceId: state.nextInstanceId++ })
  placeUnit(state, 1, 0, { cardId: 'emp-guard', instanceId: state.nextInstanceId++ })

  const play = plays(state).find(action => action.slot === 3)
  const next = place(applyBattleAction(state, 0, play), 4)
  const [escort, lastGuard, recruit, princess, royalGuard] = next.players[0].board
  const enemyGuard = next.players[1].board[0]
  const princessAttack = cardsById.get(princess.cardId).attack
  const guards = [escort, lastGuard, royalGuard]

  function assertGuardAttacks(auraBonus, lastGuardBonus = 0) {
    assert.deepEqual(guards.map(guard => guard.attack), guards.map(guard =>
      cardsById.get(guard.cardId).attack + auraBonus + (guard === lastGuard ? lastGuardBonus : 0)))
  }

  assert.equal(royalGuard.cardId, 'emp-guard')
  assert.equal(princess.attack, princessAttack)
  assertGuardAttacks(princessAttack)
  assert.equal(recruit.attack, cardsById.get('emp-recruit').attack)
  assert.equal(enemyGuard.attack, cardsById.get(enemyGuard.cardId).attack)

  applyStatBuff(next, 0, lastGuard, 1, 0)
  applyStatBuff(next, 0, princess, 2, 0, 1)
  refreshAuras(next)
  assert.equal(princess.attack, princessAttack + 2)
  assertGuardAttacks(princessAttack + 2, 1)

  princess.temporaryBuffs = []
  applyStatBuff(next, 0, princess, -2, 0)
  refreshAuras(next)
  refreshAuras(next)
  const reducedAttack = Math.max(0, princessAttack - 2)

  assert.equal(princess.attack, reducedAttack)
  assertGuardAttacks(reducedAttack, 1)

  princess.health = 0
  collectDeaths(next)
  assertGuardAttacks(0, 1)
})

test('공격력 조회는 갱신 전의 강화와 오라를 반영하고 전투 상태를 변경하지 않는다', () => {
  const state = scenario('emp-pyeonggang')
  const princess = addUnit(state, 0, 'emp-pyeonggang')
  const guard = addUnit(state, 0, 'emp-guard', ['royal-guard'])
  const munak = addUnit(state, 1, 'emp-munak')
  const haran = addUnit(state, 0, 'emp-haran')
  refreshAuras(state)

  const guardAttack = guard.attack
  const haranAttack = haran.attack
  applyStatBuff(state, 0, princess, 2, 0, 1)
  applyStatBuff(state, 1, munak, 4, 2)
  const before = structuredClone(state)

  const first = calculateBoardAuras(state).attacks
  assert.equal(first.get(guard), guardAttack + 2)
  assert.equal(first.get(haran), haranAttack + 4)
  assert.deepEqual(calculateBoardAuras(state).attacks, first)
  assert.deepEqual(state, before)

  refreshAuras(state)
  for (const [unit, attack] of first) assert.equal(unit.attack, attack)
})

test('문악은 실제로 희생한 아군의 현재 능력치를 합산하고 강화된 공격력 미만의 적을 모두 파괴한다', () => {
  const state = scenario('emp-munak')
  const first = addUnit(state, 0, 'emp-guard')
  const second = addUnit(state, 0, 'emp-guard')
  const protectedAlly = addUnit(state, 0, 'principia-engineer-heart-spark')
  const shielded = addUnit(state, 1, 'emp-guard', ['shield'])
  const hidden = addUnit(state, 1, 'emp-guard', ['stealth'])
  const equal = addUnit(state, 1, 'emp-guard')
  const immune = addUnit(state, 1, 'emp-guard', ['immune'])

  first.attack = 4
  first.health = 2
  second.attack = 2
  second.health = 1
  protectedAlly.equipment = [{ cardId: 'principia-engineer-heart-jacket', instanceId: state.nextInstanceId++ }]
  shielded.attack = 9
  shielded.health = shielded.maxHealth = 12
  equal.attack = 10

  const result = applyBattleAction(state, 0, plays(state).find(action => action.slot === 3))
  const [friendly, enemy] = result.players
  const munak = friendly.board[3]

  assert.equal(result.pendingChoice, null)
  assert.deepEqual([munak.attack, munak.health, munak.maxHealth], [10, 7, 7])
  assert.deepEqual(friendly.board.filter(Boolean).map(unit => unit.instanceId), [protectedAlly.instanceId, munak.instanceId])
  assert.equal(friendly.board[2].health, 1)
  assert.ok([first, second].every(unit => friendly.graveyard.some(card => card.instanceId === unit.instanceId)))
  assert.deepEqual(enemy.board.filter(Boolean).map(unit => unit.instanceId), [equal.instanceId, immune.instanceId])
  assert.deepEqual(enemy.graveyard.map(card => card.instanceId), [shielded.instanceId, hidden.instanceId])
  assert.equal(friendly.stats[STAT.KILLS], 2)
})

test('파괴 효과는 시전자와 적의 능력치를 독립적으로 비교하며 같은 값은 제외한다', () => {
  const state = scenario('emp-munak')
  const source = addUnit(state, 0, 'emp-munak')
  source.health = 7
  source.maxHealth = 10
  const enemies = [[3, 9], [8, 2], [6, 7], [7, 6]].map(([attack, health]) => {
    const unit = addUnit(state, 1, 'emp-guard')
    unit.attack = attack
    unit.health = unit.maxHealth = health

    return unit.instanceId
  })

  for (const [sourceStat, targetStat, indexes] of [
    ['attack', 'attack', [0]], ['attack', 'health', [1]],
    ['health', 'attack', [0, 2]], ['health', 'health', [1, 3]],
  ]) {
    const rule = { comparison: { source: sourceStat, target: targetStat } }
    for (const selector of ['allWeakerEnemyUnits', 'chosenWeakerEnemyUnit']) {
      assert.deepEqual(targetCandidates(state, 0, source.instanceId, selector, rule), indexes.map(index => enemies[index]))
    }
  }
})

test('기존 능력치 비교 설정은 하란의 최신 최대 생명력과 받은 피해를 함께 반영한다', () => {
  const state = scenario('emp-munak')
  const munak = addUnit(state, 0, 'emp-munak')
  const haran = addUnit(state, 1, 'emp-haran')
  refreshAuras(state)

  dealDamage(state, 0, munak.instanceId, haran.instanceId, 7)
  assert.equal(haran.damageTaken, 7)
  assert.equal(haran.health, 5)
  applyStatBuff(state, 0, munak, 4, 2)

  for (const legacy of [false, true]) {
    const copy = structuredClone(state)
    const unit = copy.players[1].board[0]
    if (legacy) delete unit.damageTaken
    const before = structuredClone(copy)
    const stats = calculateBoardAuras(copy).bonuses.get(unit)

    assert.deepEqual([stats.maxHealth, stats.currentHealth], [16, 9])
    assert.deepEqual(targetCandidates(copy, 0, munak.instanceId, 'allWeakerEnemyUnits'), [])
    assert.deepEqual(copy, before)
    refreshAuras(copy)
    assert.deepEqual([unit.maxHealth, unit.health, unit.damageTaken], [16, 9, 7])
    dealDamage(copy, 0, munak.instanceId, unit.instanceId, 2)
    assert.deepEqual(targetCandidates(copy, 0, munak.instanceId, 'allWeakerEnemyUnits'), [unit.instanceId])
  }
})

test('희생한 하수인의 죽음 효과가 배치를 기다리는 동안 문악의 강화는 이미 적용된다', () => {
  const state = scenario('emp-munak')
  const donor = addUnit(state, 0, 'bloodline-coffin-keeper')
  const enemy = addUnit(state, 1, 'emp-guard')
  const play = plays(state).find(action => action.slot === 1)
  let next = applyBattleAction(state, 0, play)

  assert.ok(next.pendingSummon)
  assert.equal(next.players[0].board[1].attack, 4 + donor.attack)
  while (next.pendingSummon) next = place(next, next.players[0].board.indexOf(null))

  assert.equal(next.pendingChoice, null)
  assert.ok(next.players[1].graveyard.some(card => card.instanceId === enemy.instanceId))
})

test('마귀 문악은 희생한 아군이 없어도 자신의 현재 공격력 미만인 적을 파괴한다', () => {
  for (const protectedOffering of [false, true]) {
    const state = scenario('emp-munak')
    const enemy = addUnit(state, 1, 'emp-guard')
    const equal = addUnit(state, 1, 'emp-guard')

    enemy.attack = 3
    equal.attack = 4
    if (protectedOffering) {
      const offering = addUnit(state, 0, 'emp-guard')

      offering.equipment = [{ cardId: 'principia-engineer-heart-jacket', instanceId: state.nextInstanceId++ }]
    }

    const play = plays(state).find(action => action.slot === 1)
    const result = applyBattleAction(state, 0, play)
    const [friendly, opposing] = result.players
    const munak = friendly.board[1]

    assert.deepEqual([munak.attack, munak.health], [4, 4])
    assert.equal(result.pendingChoice, null)
    assert.ok(opposing.graveyard.some(card => card.instanceId === enemy.instanceId))
    assert.deepEqual(opposing.board.filter(Boolean).map(unit => unit.instanceId), [equal.instanceId])
    if (protectedOffering) assert.equal(friendly.board[0].health, 1)
  }
})

test('황실 소집령은 덱을 우선해 기존 사본을 가져오고 실패하면 일반 드로우를 처리한다', () => {
  const state = scenario('emp-royal-summons')
  const player = state.players[0]
  const inDeck = { instanceId: state.nextInstanceId++, cardId: 'emp-pyeonggang' }
  const inGrave = { instanceId: state.nextInstanceId++, cardId: inDeck.cardId }

  player.deck = [inDeck]
  player.graveyard = [inGrave]

  const fromDeck = applyBattleAction(state, 0, plays(state)[0])

  assert.deepEqual(fromDeck.players[0].hand, [inDeck])
  assert.deepEqual(fromDeck.players[0].graveyard[0], inGrave)
  assert.equal(fromDeck.randomState, state.randomState)

  player.deck = []

  const fromGrave = applyBattleAction(state, 0, plays(state)[0])

  assert.deepEqual(fromGrave.players[0].hand, [inGrave])
  assert.equal(fromGrave.players[0].fatigue, 0)

  player.graveyard = []

  const missing = applyBattleAction(state, 0, plays(state)[0])

  assert.equal(missing.players[0].fatigue, 1)
})

test('길거리 버스킹은 후보가 있어야 사용하며 난수는 실행 시에만 소비한다', () => {
  const state = scenario('principia-engineer-heart-busking')
  const player = state.players[0]

  player.deck = []
  assert.deepEqual(plays(state), [])

  for (const cardId of ['principia-engineer-heart-code', 'principia-engineer-heart-rose']) {
    player.deck.push({ instanceId: state.nextInstanceId++, cardId })
  }

  const seed = state.randomState
  const [cast] = plays(state)

  assert.equal(state.randomState, seed)

  const next = applyBattleAction(state, 0, cast)

  assert.deepEqual(new Set(next.players[0].hand), new Set(player.deck))
  assert.notEqual(next.randomState, seed)
  assert.deepEqual(applyBattleAction(state, 0, cast), next)

  while (player.hand.length < 10) {
    player.hand.push({ cardId: 'emp-recruit', instanceId: state.nextInstanceId++ })
  }

  const full = applyBattleAction(state, 0, cast)

  assert.equal(full.players[0].hand.length, 10)
  assert.equal(full.players[0].deck.length, 1)
  assert.equal(full.players[0].graveyard.length, 1)
})

test('사망한 회수 로봇의 생성과 메르카토르의 해골의 지속 공개', () => {
  const state = scenario('neutral-missile')
  const robot = addUnit(state, 1, 'principia-salvage-bot')

  robot.health = 1

  const next = applyBattleAction(state, 0, plays(state)[0])

  assert.equal(next.players[1].hand.at(-1).cardId, 'principia-spare-part')

  const skull = scenario('neutral-mercator-skull')
  const revealed = applyBattleAction(skull, 0, plays(skull)[0])
  const nextTurn = applyBattleAction(revealed, 0, { type: 'end-turn' })

  assert.deepEqual(nextTurn.players.map(player => player.opponentHandRevealed), [true, false])
  assert.equal(skull.players[0].opponentHandRevealed, false)
})

test('탐색으로 얻은 사본의 할인과 최저 비용이 사용 판정과 마나 지불에 같이 적용된다', () => {
  const state = scenario('emp-arsenal-ledger')
  const player = state.players[0]
  const discounted = { cardId: 'emp-supply-quartermaster', instanceId: state.nextInstanceId++, costAdjustment: -3, minimumCost: 1 }

  player.deck = [discounted]

  const searched = applyBattleAction(state, 0, plays(state)[0])

  assert.deepEqual(searched.players[0].hand, [discounted])
  searched.players[0].mana = 0
  assert.deepEqual(plays(searched), [])
  searched.players[0].mana = 1

  const played = applyBattleAction(searched, 0, plays(searched)[0])

  assert.equal(played.players[0].mana, 0)
  assert.equal(played.players[0].board[0].instanceId, discounted.instanceId)
})
