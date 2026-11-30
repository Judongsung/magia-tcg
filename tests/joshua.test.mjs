import assert from 'node:assert/strict'
import test from 'node:test'
import { decks } from '../src/data/decks/index.ts'
import { heroes, playableOfficialHeroes } from '../src/data/heroes/index.ts'
import { startAdventureRewards } from '../src/game/adventure/rewards.ts'
import { applyBattleAction, createBattle, legalBattleActions } from '../src/game/battle/index.ts'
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
