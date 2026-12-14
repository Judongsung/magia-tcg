import assert from 'node:assert/strict'
import test from 'node:test'
import { applyBattleAction, legalBattleActions } from '../../src/game/battle/index.ts'
import { placeUnit } from '../../src/game/battle/board/board.ts'
import { applyStatBuff, refreshAuras } from '../../src/game/battle/board/auras.ts'
import { calculateBoardAuras } from '../../src/game/battle/board/calculateBoardAuras.ts'
import { dealDamage } from '../../src/game/battle/combat/damage.ts'
import { targetCandidates } from '../../src/game/battle/effects/targets.ts'
import { STAT } from '../../src/constants/battle/stats.ts'
import { BATTLE_ACTION } from '../../src/constants/battle/rules.ts'
import { cardsById } from '../../src/game/cards/registry.ts'
import { collectDeaths } from '../../src/game/battle/combat/deaths.ts'
import { scenario, addUnit } from '../helpers/scenario.mjs'
import { play, plays, place } from '../helpers/actions.mjs'

test('결사 항쟁은 무덤에서 선택한 비용 3 이하 하수인을 빈 칸에 부활시키고 속공을 부여한다', () => {
  for (const [openSlots, eligibleCount] of [[2, 3], [1, 3], [2, 1]]) {
    const state = scenario('emp-desperate-resistance')
    const [player, opponent] = state.players
    const fallen = cardId => ({ cardId, instanceId: state.nextInstanceId++ })
    const eligible = Array.from({ length: eligibleCount }, () => fallen('emp-guard'))
    const excluded = [fallen('emp-martial-instructor'), fallen('emp-command')]
    const enemy = addUnit(state, 1, 'emp-recruit')

    player.graveyard.push(...eligible, ...excluded)
    opponent.graveyard.push(fallen('emp-guard'))
    for (let slot = openSlots; slot < player.board.length; slot++) addUnit(state, 0, 'emp-recruit')

    const selected = eligible.slice(-Math.min(openSlots, eligibleCount)).map(entry => entry.instanceId)
    const choices = plays(state)
    const pick = choices.find(action => selected.every(id => Object.values(action.choices).includes(id)))
    assert.ok(pick)
    assert.ok(choices.some(action => Object.values(action.choices).filter(Number.isInteger).length === 1))
    for (const action of choices) {
      const ids = Object.values(action.choices).filter(Number.isInteger)
      assert.ok(ids.length >= 1 && ids.length <= Math.min(2, openSlots))
      assert.ok(ids.every(id => eligible.some(entry => entry.instanceId === id)))
    }
    let result = applyBattleAction(state, 0, pick)

    for (const id of selected) {
      assert.equal(result.pendingSummon.entry.instanceId, id)
      result = place(result, result.players[0].board.indexOf(null))
    }

    assert.equal(result.players[0].mana, player.mana - 5)
    assert.equal(result.pendingChoice, null)
    assert.equal(result.pendingSummon, null)
    for (const instanceId of selected) {
      const unit = result.players[0].board.find(entry => entry?.instanceId === instanceId)
      const attacks = legalBattleActions(result, 0).filter(action => action.type === BATTLE_ACTION.ATTACK && action.attackerId === instanceId)

      assert.ok(unit.tags.includes('rush'))
      assert.deepEqual(attacks.map(action => action.target), [enemy.instanceId])
    }
    assert.ok(result.players[0].graveyard.every(entry => !selected.includes(entry.instanceId)))
  }
})

test('황실 친위대장은 다른 아군 친위대만 강화하고 서로의 오라는 독립적으로 사라진다', () => {
  const state = scenario('emp-royal-guard-captain')
  const stats = unit => [unit.attack, unit.health]

  placeUnit(state, 0, 0, { cardId: 'emp-guard', instanceId: state.nextInstanceId++ })
  placeUnit(state, 0, 1, { cardId: 'emp-recruit', instanceId: state.nextInstanceId++ })
  placeUnit(state, 1, 0, { cardId: 'emp-guard', instanceId: state.nextInstanceId++ })

  const first = play(state, undefined, 2)
  const player = first.players[0]

  assert.equal(player.mana, 6)
  assert.deepEqual(player.board.slice(0, 3).map(stats), [[3, 5], [1, 2], [3, 5]])
  assert.deepEqual(stats(first.players[1].board[0]), [2, 4])

  player.hand.push({ cardId: 'emp-royal-guard-captain', instanceId: first.nextInstanceId++ })
  const second = play(first, undefined, 3)
  const [guard, , captain, other] = second.players[0].board

  assert.deepEqual([guard, captain, other].map(stats), [[4, 6], [4, 6], [4, 6]])
  captain.health = 0
  collectDeaths(second)
  assert.deepEqual([guard, other].map(stats), [[3, 5], [3, 5]])
  other.health = 0
  collectDeaths(second)
  assert.deepEqual(stats(guard), [2, 4])
})

test('징집령은 빈 칸에 제국 신병을 최대 3장 소환하고 신병의 출전 효과는 발동하지 않는다', () => {
  for (const space of [4, 2, 1, 0]) {
    const state = scenario('emp-conscription')
    const player = state.players[0]
    const start = player.board.length - space

    player.health = 20
    for (let slot = 0; slot < start; slot++) addUnit(state, 0, 'emp-guard')
    if (!space) {
      assert.deepEqual(plays(state), [])
      continue
    }

    const count = Math.min(space, 3)
    let next = play(state)

    for (let index = 0; index < count; index++) next = place(next, start + index)

    assert.equal(next.pendingSummon, null)
    assert.equal(next.players[0].mana, 7)
    assert.equal(next.players[0].health, 20)
    assert.deepEqual(next.players[0].board.slice(start).filter(Boolean).map(unit => unit.cardId), Array(count).fill('emp-recruit'))
  }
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

  princess.statModifiers = princess.statModifiers.filter(modifier => modifier.remainingTurns === undefined)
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
  assert.deepEqual(enemy.board.filter(Boolean).map(unit => unit.instanceId), [equal.instanceId])
  assert.deepEqual(enemy.graveyard.map(card => card.instanceId), [shielded.instanceId, hidden.instanceId, immune.instanceId])
  assert.equal(friendly.stats[STAT.KILLS], 3)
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
