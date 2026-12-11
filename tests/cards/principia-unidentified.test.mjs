import assert from 'node:assert/strict'
import test from 'node:test'
import { BATTLE_EVENT } from '../../src/constants/battle/events.ts'
import { BATTLE_ACTION, BATTLE_RULES, COMBAT_TAGS, HERO_TARGET } from '../../src/constants/battle/rules.ts'
import { refreshAuras } from '../../src/game/battle/board/auras.ts'
import { placeUnit } from '../../src/game/battle/board/board.ts'
import { revealUnit } from '../../src/game/battle/board/concealment.ts'
import { dealAreaDamage, dealDamage } from '../../src/game/battle/combat/damage.ts'
import { collectDeaths } from '../../src/game/battle/combat/deaths.ts'
import { applyBattleAction, legalBattleActions } from '../../src/game/battle/index.ts'
import { runEffects } from '../../src/game/battle/resolution/runEffects.ts'
import { addUnit, scenario } from '../helpers/scenario.mjs'

function defense(cardId, attack) {
  const state = scenario('emp-recruit')
  const attacker = addUnit(state, 0, 'emp-recruit')
  const instanceId = state.nextInstanceId++

  attacker.attack = attack
  attacker.health = attacker.maxHealth = 12
  placeUnit(state, 1, 0, { cardId, instanceId })

  return { state, attacker, action: { type: BATTLE_ACTION.ATTACK, attackerId: attacker.instanceId, target: instanceId } }
}

function fight(cardId, opponentAttack, owner) {
  const { state, attacker: opponent, action } = defense(cardId, opponentAttack)
  const unit = state.players[1].board[0]

  state.active = owner
  unit.summonedTurn = 0

  const attack = owner === 0 ? action : { ...action, attackerId: unit.instanceId, target: opponent.instanceId }

  return { state: applyBattleAction(state, owner, attack), opponent }
}

test('요새의 감시자들은 자신의 턴 종료에 공개 여부와 관계없이 아군 정체불명 하수인을 센다', () => {
  const phantom = 'principia-bewildering-phantom'
  const unidentified = 'principia-mana-absorber'
  const state = scenario(phantom)
  const endTurn = { type: BATTLE_ACTION.END_TURN }
  const enemyHealth = state.players[1].health

  placeUnit(state, 0, 0, { cardId: phantom, instanceId: state.nextInstanceId++ })
  placeUnit(state, 0, 1, { cardId: unidentified, instanceId: state.nextInstanceId++ })
  placeUnit(state, 0, 2, { cardId: unidentified, instanceId: state.nextInstanceId++ })
  placeUnit(state, 0, 3, { cardId: phantom, instanceId: state.nextInstanceId++ })
  placeUnit(state, 1, 0, { cardId: unidentified, instanceId: state.nextInstanceId++ })
  revealUnit(state, 0, state.players[0].board[2])
  refreshAuras(state)

  const afterOwnTurn = applyBattleAction(state, 0, endTurn)
  const afterEnemyTurn = applyBattleAction(afterOwnTurn, 1, endTurn)

  assert.equal(afterOwnTurn.players[1].health, enemyHealth - 4)
  assert.equal(afterEnemyTurn.players[1].health, enemyHealth - 4)
  assert.ok(afterOwnTurn.players[0].board[0].tags.includes(COMBAT_TAGS.STEALTH))
})

test('인체술사의 개조체는 하수인 전투에서 사망하면 치명 피해를 준 하수인에게 피해 3을 준다', () => {
  const { state, action } = defense('principia-anatomists-construct', 2)
  const next = applyBattleAction(state, 0, action)

  assert.equal(next.players[1].board[0], null)
  assert.equal(next.players[0].board[0].health, 7)

  const attacking = { ...state, active: 1 }
  const construct = attacking.players[1].board[0]

  construct.summonedTurn = 0
  const afterRetaliation = applyBattleAction(attacking, 1, {
    ...action, attackerId: construct.instanceId, target: action.attackerId,
  })

  assert.equal(afterRetaliation.players[1].board[0], null)
  assert.equal(afterRetaliation.players[0].board[0].health, 7)

  const other = defense('principia-anatomists-construct', 2)

  dealDamage(other.state, 0, other.attacker.instanceId, other.action.target, 2)
  collectDeaths(other.state)
  runEffects(other.state)

  assert.equal(other.state.players[1].board[0], null)
  assert.equal(other.state.players[0].board[0].health, 12)
})

test('마나 흡수기는 공격과 방어 모두에서 피해 처리 후 상대의 공격력을 깎는다', () => {
  for (const owner of [0, 1]) {
    for (const damage of [3, 4]) {
      const { state } = fight('principia-mana-absorber', damage, owner)

      assert.equal(state.players[1].board[0]?.health ?? 0, 4 - damage)
      assert.equal(state.players[0].board[0].health, 11)
      assert.equal(state.players[0].board[0].attack, damage - 2)
    }
  }
})

test('자동방호기관은 공격과 방어에서 생존하면 상대 하수인에게 추가 피해 3을 준다', () => {
  for (const damage of [5, 6]) {
    const { state, action } = defense('principia-building-fortress', damage)
    const next = applyBattleAction(state, 0, action)

    assert.equal(next.players[0].board[0].health, damage === 5 ? 7 : 10)
  }

  const { state, attacker } = defense('principia-building-fortress', 5)
  const fortress = state.players[1].board[0]

  state.active = 1
  fortress.summonedTurn = 0
  const heroAttack = applyBattleAction(state, 1, {
    type: BATTLE_ACTION.ATTACK, attackerId: fortress.instanceId, target: HERO_TARGET,
  })
  const combat = applyBattleAction(state, 1, {
    type: BATTLE_ACTION.ATTACK, attackerId: fortress.instanceId, target: attacker.instanceId,
  })

  assert.equal(heroAttack.players[0].health, state.players[0].health - 2)
  assert.equal(heroAttack.players[0].board[0].health, attacker.health)
  assert.equal(combat.players[0].board[0].health, attacker.health - 5)
})

test('인형의 거리는 공격과 방어 모두에서 전투 상대를 원래 비용으로 소유자의 패에 돌려보낸다', () => {
  for (const owner of [0, 1]) {
    for (const damage of [5, 6]) {
      const { state, opponent } = fight('principia-doll-street', damage, owner)
      const [player, enemy] = state.players
      const returned = player.hand.find(card => card.instanceId === opponent.instanceId)

      assert.equal(enemy.board[0]?.health ?? 0, 6 - damage)
      assert.equal(player.board[0], null)
      assert.deepEqual(returned, { instanceId: opponent.instanceId, cardId: opponent.cardId })
      assert.equal(enemy.hand.some(card => card.instanceId === opponent.instanceId), false)

      state.active = 0
      player.mana = 1
      assert.ok(legalBattleActions(state, 0).some(candidate =>
        candidate.type === BATTLE_ACTION.SUMMON && candidate.instanceId === opponent.instanceId))
    }
  }
})

test('인형의 거리는 공격자의 손패가 가득 차면 공격자를 전장에 남겨둔다', () => {
  const { state, action } = defense('principia-doll-street', 5)
  const player = state.players[0]

  while (player.hand.length < BATTLE_RULES.HAND_LIMIT) player.hand.push(player.deck.pop())

  const next = applyBattleAction(state, 0, action)

  assert.equal(next.players[0].board[0].instanceId, action.attackerId)
  assert.equal(next.players[0].hand.length, BATTLE_RULES.HAND_LIMIT)
})

test('헤라클레스는 광역 피해로 보호막을 잃어도 공격받기 전까지 비공개 상태를 유지한다', () => {
  const { state, attacker, action } = defense('principia-guardian-heracles', 3)
  const defender = state.players[1].board[0]
  const start = state.history.length

  assert.ok(legalBattleActions(state, 0).some(candidate => candidate.type === BATTLE_ACTION.ATTACK && candidate.target === HERO_TARGET))
  assert.equal(dealAreaDamage(state, 0, attacker.instanceId, defender.instanceId, 4), 0)
  assert.ok(!defender.tags.includes(COMBAT_TAGS.SHIELD))
  assert.ok(defender.concealedCost !== undefined)

  const next = applyBattleAction(state, 0, action)
  const revealed = next.players[1].board[0]
  const events = next.history.slice(start)

  assert.equal(revealed.health, 1)
  assert.ok(!revealed.tags.includes(COMBAT_TAGS.SHIELD))
  assert.equal(revealed.concealedCost, undefined)
  assert.equal(events[0].kind, BATTLE_EVENT.SHIELD)
  assert.ok(events.some(event => event.kind === BATTLE_EVENT.REVEAL))
})

test('유인은 덱과 무덤의 정체불명 하수인만 찾아 같은 사본을 한 번씩 손에 가져온다', () => {
  const state = scenario('principia-lure')
  const player = state.players[0]
  const [lure] = player.hand
  const fromDeck = { cardId: 'principia-mana-absorber', instanceId: state.nextInstanceId++ }
  const fromGraveyard = { cardId: fromDeck.cardId, instanceId: state.nextInstanceId++ }
  const unmatched = { cardId: 'emp-recruit', instanceId: state.nextInstanceId++ }

  player.deck = [unmatched, fromDeck]
  player.graveyard = [fromGraveyard]

  const action = legalBattleActions(state, 0).find(candidate => candidate.type === BATTLE_ACTION.CAST && candidate.instanceId === lure.instanceId)
  const next = applyBattleAction(state, 0, action)

  assert.deepEqual(new Set(next.players[0].hand.map(card => card.instanceId)), new Set([fromDeck.instanceId, fromGraveyard.instanceId]))
  assert.deepEqual(next.players[0].deck, [unmatched])
  assert.deepEqual(next.players[0].graveyard, [lure])
  assert.deepEqual(applyBattleAction(state, 0, action), next)
})

test('불합리한 도시는 내 무덤의 정체불명 하수인만 최대 3마리 무작위로 부활시킨다', () => {
  const unidentified = ['principia-mana-absorber', 'principia-mana-absorber', 'principia-doll-street', 'principia-building-fortress']

  for (const { candidates, openSlots, expected } of [
    { candidates: 4, openSlots: 4, expected: 3 },
    { candidates: 4, openSlots: 2, expected: 2 },
    { candidates: 2, openSlots: 4, expected: 2 },
  ]) {
    const state = scenario('principia-irrational-city')
    const [player, opponent] = state.players
    const [city] = player.hand
    const entry = cardId => ({ cardId, instanceId: state.nextInstanceId++ })
    const eligible = unidentified.slice(0, candidates).map(entry)
    const unmatched = entry('emp-recruit')
    const fromDeck = entry(unidentified[0])
    const fromOpponent = entry(unidentified[0])

    player.graveyard = [unmatched, ...eligible]
    player.deck = [fromDeck]
    opponent.graveyard = [fromOpponent]
    for (let slot = 0; slot < player.board.length - openSlots; slot++) addUnit(state, 0, unmatched.cardId)

    const cast = legalBattleActions(state, 0).find(action => action.type === BATTLE_ACTION.CAST && action.instanceId === city.instanceId)

    assert.ok(cast)

    function resolveCity() {
      let next = applyBattleAction(state, 0, cast)

      while (next.pendingSummon) {
        const place = legalBattleActions(next, 0).find(action => action.type === BATTLE_ACTION.PLACE_SUMMON)

        assert.ok(place)
        next = applyBattleAction(next, 0, place)
      }

      return next
    }

    const next = resolveCity()
    const revived = next.players[0].board.filter(unit => unit && unit.cardId !== unmatched.cardId)
    const revivedIds = new Set(revived.map(unit => unit.instanceId))

    assert.equal(revived.length, expected)
    assert.equal(revivedIds.size, expected)
    assert.ok(revived.every(unit => eligible.some(card => card.instanceId === unit.instanceId) && unit.concealedCost !== undefined))
    assert.deepEqual(next.players[0].graveyard, [unmatched, ...eligible.filter(card => !revivedIds.has(card.instanceId)), city])
    assert.deepEqual(next.players[0].deck, [fromDeck])
    assert.deepEqual(next.players[1].graveyard, [fromOpponent])
    assert.equal(next.players[0].mana, player.mana - 8)
    assert.deepEqual(resolveCity(), next)
  }
})
