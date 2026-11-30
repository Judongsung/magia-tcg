import assert from 'node:assert/strict'
import test from 'node:test'
import { BATTLE_ACTION } from '../src/constants/battle/rules.ts'
import { decks } from '../src/data/decks/index.ts'
import { heroes, playableOfficialHeroes } from '../src/data/heroes/index.ts'
import { startAdventureRewards } from '../src/game/adventure/rewards.ts'
import { planningPosition } from '../src/game/ai/planning.ts'
import { applyBattleAction, createBattle, legalBattleActions } from '../src/game/battle/index.ts'
import { placeUnit } from '../src/game/battle/board/board.ts'
import { revealUnit } from '../src/game/battle/board/concealment.ts'
import { createUserDeck } from '../src/game/decks/userDeck.ts'
import { addUnit, scenario } from './scenario.mjs'

const joshua = heroes.find(hero => hero.id === 'hero-joshua')
const playerDeck = decks.find(deck => deck.id === 'deck-empire')
const opposingDeck = decks.find(deck => deck.id === 'hellfire-joshua')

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

test('감시자들은 아군 정체불명 하수인이 사라지면 다시 공격할 수 있고, 주문은 그전에도 지정할 수 있다', () => {
  const state = scenario('tower-spark', [playerDeck, opposingDeck])
  const attacker = addUnit(state, 0, 'emp-recruit')
  const reserve = addUnit(state, 0, 'emp-recruit')
  const watchers = { cardId: 'principia-bewildering-phantom', instanceId: state.nextInstanceId++ }
  const guard = { cardId: 'principia-anatomists-construct', instanceId: state.nextInstanceId++ }
  const targets = (position, source) => legalBattleActions(position, 0).flatMap(action =>
    action.type === BATTLE_ACTION.ATTACK && action.attackerId === source.instanceId ? [action.target] : [])

  placeUnit(state, 1, 0, watchers)
  assert.deepEqual(targets(state, attacker), [watchers.instanceId])

  placeUnit(state, 1, 1, guard)
  const hidden = state.players[1].board[1]

  assert.notEqual(hidden.concealedCost, undefined)
  assert.deepEqual(targets(state, attacker), [guard.instanceId])
  assert.deepEqual(targets(planningPosition(state, 0).view, attacker), [guard.instanceId])

  const spell = legalBattleActions(state, 0).find(action => action.type === BATTLE_ACTION.CAST
    && Object.values(action.choices ?? {}).includes(watchers.instanceId))

  assert.ok(spell)
  assert.equal(applyBattleAction(state, 0, spell).players[1].board[0].health, 2)

  revealUnit(state, 1, hidden)
  assert.deepEqual(targets(state, attacker), [guard.instanceId])

  const after = applyBattleAction(state, 0, { type: BATTLE_ACTION.ATTACK, attackerId: attacker.instanceId, target: guard.instanceId })

  assert.equal(after.players[1].board[1], null)
  assert.deepEqual(targets(after, reserve), [watchers.instanceId])
})
