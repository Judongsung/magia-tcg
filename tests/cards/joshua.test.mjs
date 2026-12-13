import assert from 'node:assert/strict'
import test from 'node:test'
import { BATTLE_ACTION, COMBAT_TAGS, HERO_TARGET } from '../../src/constants/battle/rules.ts'
import { STATUS } from '../../src/constants/battle/mechanics.ts'
import { decks } from '../../src/catalog/decks/index.ts'
import { findHero } from '../../src/game/heroes/registry.ts'
import { playableOfficialHeroes } from '../../src/catalog/heroes/index.ts'
import { startAdventureRewards } from '../../src/game/adventure/rewards.ts'
import { planningPosition } from '../../src/game/ai/planning.ts'
import { applyBattleAction, createBattle, legalBattleActions } from '../../src/game/battle/index.ts'
import { refreshAuras } from '../../src/game/battle/board/auras.ts'
import { placeUnit } from '../../src/game/battle/board/board.ts'
import { revealUnit } from '../../src/game/battle/board/concealment.ts'
import { createUserDeck } from '../../src/game/decks/userDeck.ts'
import { addUnit, scenario } from '../helpers/scenario.mjs'

const joshua = findHero('hero-joshua')
const playerDeck = decks.find(deck => deck.id === 'deck-empire')
const opposingDeck = decks.find(deck => deck.id === 'hellfire-joshua')

test('정밀타격 드론은 돌진하고 아군 정체불명 하수인이 있는 동안 은신을 얻는다', () => {
  const start = scenario('principia-alley-pursuer')
  const absorber = 'principia-mana-absorber'
  const endTurn = { type: BATTLE_ACTION.END_TURN }
  const stealth = state => state.players[0].board[0].tags.includes(COMBAT_TAGS.STEALTH)

  placeUnit(start, 1, 0, { cardId: absorber, instanceId: start.nextInstanceId++ })

  const summon = legalBattleActions(start, 0).find(action => action.type === BATTLE_ACTION.SUMMON && action.slot === 0)
  const state = applyBattleAction(start, 0, summon)
  const [pursuer] = state.players[0].board

  assert.ok(legalBattleActions(state, 0).some(action => action.type === BATTLE_ACTION.ATTACK
    && action.attackerId === pursuer.instanceId && action.target === HERO_TARGET))
  assert.ok(!stealth(state))

  const ally = { cardId: absorber, instanceId: state.nextInstanceId++ }
  state.players[0].hand.push(ally)
  const summonAlly = legalBattleActions(state, 0).find(action => action.type === BATTLE_ACTION.SUMMON && action.slot === 1)
  const protectedState = applyBattleAction(state, 0, summonAlly)

  assert.ok(stealth(protectedState))

  revealUnit(protectedState, 0, protectedState.players[0].board[1])
  const attack = { type: BATTLE_ACTION.ATTACK, attackerId: pursuer.instanceId, target: HERO_TARGET }
  const afterAttack = applyBattleAction(protectedState, 0, attack)

  assert.ok(stealth(afterAttack))

  const opponentTurn = applyBattleAction(afterAttack, 0, endTurn)
  const attacker = opponentTurn.players[1].board[0]
  attacker.attack = opponentTurn.players[0].board[1].health
  const afterLoss = applyBattleAction(opponentTurn, 1, { ...attack, attackerId: attacker.instanceId, target: ally.instanceId })

  assert.equal(afterLoss.players[0].board[1], null)
  assert.ok(!stealth(afterLoss))
})

test('선교사 조슈아는 상대 편으로만 전투에 들어갈 수 있다', () => {
  assert.equal(joshua.faction, 'principia')
  assert.equal(opposingDeck.difficulty, 'hellfire')
  assert.equal(opposingDeck.systemOpponent, true)
  assert.ok(!playableOfficialHeroes.includes(joshua))
  assert.throws(() => createUserDeck(joshua, '조슈아 덱'), /Opponent-only hero/)
  assert.throws(() => startAdventureRewards(joshua.id, 44), /Unavailable adventure hero/)
  assert.throws(() => createBattle([opposingDeck, playerDeck], { seed: 44 }), /Opponent-only hero/)

  const state = createBattle([playerDeck, opposingDeck], { seed: 44 })

  assert.equal(state.players[1].heroId, joshua.id)
})

test('조슈아의 정체불명 공격력 보너스는 공개 전후 모두 아군에게만 한 번 적용된다', () => {
  const state = scenario('emp-recruit', [playerDeck, opposingDeck])
  const entry = cardId => ({ cardId, instanceId: state.nextInstanceId++ })
  const cardId = 'principia-mana-absorber'

  placeUnit(state, 0, 0, entry(cardId))
  placeUnit(state, 1, 0, entry(cardId))
  placeUnit(state, 1, 1, entry('emp-recruit'))
  const [hidden, recruit] = state.players[1].board
  const baseAttack = hidden.attack
  const recruitAttack = recruit.attack

  refreshAuras(state)
  assert.notEqual(hidden.concealedCost, undefined)
  assert.equal(hidden.attack, baseAttack + 1)
  assert.equal(state.players[0].board[0].attack, baseAttack)
  assert.equal(recruit.attack, recruitAttack)

  revealUnit(state, 1, hidden)
  refreshAuras(state)
  assert.equal(hidden.concealedCost, undefined)
  assert.equal(hidden.attack, baseAttack + 1)
})

test('선교사 조슈아 카드는 양쪽 진영에서 배치된 칸을 기준으로 출전 효과를 적용한다', () => {
  const cardId = 'principia-missionary-joshua'
  const sourceSlot = 2

  for (const owner of [0, 1]) {
    for (const leftTag of [null, undefined, COMBAT_TAGS.IMMUNE]) {
      const state = scenario(cardId)
      const enemy = 1 - owner
      const direction = owner === 0 ? 1 : -1
      const leftSlot = sourceSlot - direction
      const rightSlot = sourceSlot + direction
      const distantSlot = leftSlot - direction
      const place = (side, slot, tag) => {
        const entry = { cardId: 'emp-recruit', instanceId: state.nextInstanceId++ }

        placeUnit(state, side, slot, entry, tag && { grantTags: [tag] })

        return state.players[side].board[slot]
      }

      state.active = owner
      state.players[owner].mana = 10
      state.players[owner].hand = [{ cardId, instanceId: state.nextInstanceId++ }]

      const left = leftTag === null ? null : place(owner, leftSlot, leftTag)
      const right = place(owner, rightSlot, leftTag)
      const distant = place(owner, distantSlot)
      place(enemy, sourceSlot, COMBAT_TAGS.STEALTH)
      place(enemy, rightSlot)

      const summon = legalBattleActions(state, owner).find(action => action.type === BATTLE_ACTION.SUMMON && action.slot === sourceSlot)

      assert.ok(summon)
      const next = applyBattleAction(state, owner, summon)
      const allies = next.players[owner].board
      const enemies = next.players[enemy].board

      assert.equal(allies[distantSlot].attack, distant.attack)
      assert.ok(!allies[distantSlot].tags.includes(COMBAT_TAGS.SHIELD))
      if (left) {
        assert.equal(allies[leftSlot].attack, left.attack + 4)
        assert.ok(allies[leftSlot].tags.includes(COMBAT_TAGS.SHIELD))
      }
      assert.equal(allies[rightSlot].health, right.health + 6)
      assert.equal(allies[rightSlot].tags.includes(COMBAT_TAGS.TAUNT), true)
      assert.equal(enemies[sourceSlot].statuses[STATUS.COOLING].duration, 2)
      assert.equal(enemies[rightSlot].statuses?.[STATUS.COOLING], undefined)
    }
  }
})

test('엄호는 아군이 있으면 조슈아를 공격에서 보호하고 마지막 아군이 쓰러지면 즉시 해제된다', () => {
  const state = scenario('krapadila-kindling', [playerDeck, opposingDeck])
  const attacker = addUnit(state, 0, 'emp-recruit')
  const reserve = addUnit(state, 0, 'emp-recruit')
  const guard = addUnit(state, 1, 'principia-utility-drone', ['stealth'])
  const faceAttack = unit => ({ type: 'attack', attackerId: unit.instanceId, target: 'hero' })

  assert.throws(() => applyBattleAction(state, 0, faceAttack(attacker)), /Illegal battle action/)

  const spell = legalBattleActions(state, 0).find(action => action.type === 'cast' && Object.values(action.choices ?? {}).includes('hero'))

  assert.ok(spell, '조슈아는 지정 주문의 대상으로 선택할 수 있다')
  assert.ok(applyBattleAction(state, 0, spell).players[1].health < state.players[1].health)

  guard.tags = []
  attacker.attack = guard.health

  const after = applyBattleAction(state, 0, { ...faceAttack(attacker), target: guard.instanceId })

  assert.equal(after.players[1].board[0], null)
  assert.deepEqual(legalBattleActions(after, 0).find(action => action.type === 'attack'), faceAttack(reserve))
})

test('감시자들의 은신은 일반 공격과 지정 주문을 피하고 마지막 정체불명 하수인이 쓰러지면 해제된다', () => {
  const state = scenario('tower-spark', [playerDeck, opposingDeck])
  const attacker = addUnit(state, 0, 'emp-recruit')
  const reserve = addUnit(state, 0, 'emp-recruit')
  const watchers = { cardId: 'principia-bewildering-phantom', instanceId: state.nextInstanceId++ }
  const guard = { cardId: 'principia-anatomists-construct', instanceId: state.nextInstanceId++ }
  const targets = (position, source) => legalBattleActions(position, 0).flatMap(action =>
    action.type === BATTLE_ACTION.ATTACK && action.attackerId === source.instanceId ? [action.target] : [])
  const findSpell = position => legalBattleActions(position, 0).find(action => action.type === BATTLE_ACTION.CAST
    && Object.values(action.choices ?? {}).includes(watchers.instanceId))

  placeUnit(state, 1, 0, watchers)
  const watcherUnit = state.players[1].board[0]

  assert.equal(watcherUnit.health, 5)
  assert.deepEqual(targets(state, attacker), [watchers.instanceId])
  assert.ok(findSpell(state))

  placeUnit(state, 1, 1, guard)
  const hidden = state.players[1].board[1]
  const { view } = planningPosition(state, 0)

  refreshAuras(state)
  refreshAuras(view)
  assert.notEqual(hidden.concealedCost, undefined)
  assert.ok(watcherUnit.tags.includes(COMBAT_TAGS.STEALTH))
  assert.ok(view.players[1].board[0].tags.includes(COMBAT_TAGS.STEALTH))
  assert.deepEqual(targets(state, attacker), [guard.instanceId])
  assert.deepEqual(targets(view, attacker), [guard.instanceId])
  assert.equal(findSpell(state), undefined)

  revealUnit(state, 1, hidden)
  refreshAuras(state)
  assert.ok(watcherUnit.tags.includes(COMBAT_TAGS.STEALTH))

  attacker.attack = hidden.health

  const after = applyBattleAction(state, 0, { type: BATTLE_ACTION.ATTACK, attackerId: attacker.instanceId, target: guard.instanceId })

  assert.equal(after.players[1].board[1], null)
  assert.ok(!after.players[1].board[0].tags.includes(COMBAT_TAGS.STEALTH))
  assert.deepEqual(targets(after, reserve), [watchers.instanceId])
  assert.ok(findSpell(after))
})

test('감시자들은 조건을 충족하면 스스로 공격해도 은신을 유지하고 광역 피해는 받는다', () => {
  const state = scenario('emp-volley', [playerDeck, opposingDeck])
  const entry = { cardId: 'principia-bewildering-phantom', instanceId: state.nextInstanceId++ }
  const guard = { cardId: 'principia-mana-absorber', instanceId: state.nextInstanceId++ }

  placeUnit(state, 1, 0, entry, { baseAttack: 1 })
  placeUnit(state, 1, 1, guard)
  refreshAuras(state)

  const spell = legalBattleActions(state, 0).find(action => action.type === BATTLE_ACTION.CAST)
  const afterSpell = applyBattleAction(state, 0, spell)
  const watchers = afterSpell.players[1].board[0]

  assert.equal(watchers.health, 2)
  assert.ok(watchers.tags.includes(COMBAT_TAGS.STEALTH))

  afterSpell.active = 1
  watchers.attackReady = true

  const afterAttack = applyBattleAction(afterSpell, 1, { type: BATTLE_ACTION.ATTACK, attackerId: entry.instanceId, target: HERO_TARGET })

  assert.equal(afterAttack.players[0].health, state.players[0].health - 1)
  assert.ok(afterAttack.players[1].board[0].tags.includes(COMBAT_TAGS.STEALTH))
})
