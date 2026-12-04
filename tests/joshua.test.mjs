import assert from 'node:assert/strict'
import test from 'node:test'
import { BATTLE_ACTION, COMBAT_TAGS, HERO_TARGET } from '../src/constants/battle/rules.ts'
import { decks } from '../src/data/decks/index.ts'
import { findHero, playableOfficialHeroes } from '../src/data/heroes/index.ts'
import { startAdventureRewards } from '../src/game/adventure/rewards.ts'
import { planningPosition } from '../src/game/ai/planning.ts'
import { applyBattleAction, createBattle, legalBattleActions } from '../src/game/battle/index.ts'
import { refreshAuras } from '../src/game/battle/board/auras.ts'
import { placeUnit } from '../src/game/battle/board/board.ts'
import { revealUnit } from '../src/game/battle/board/concealment.ts'
import { createUserDeck } from '../src/game/decks/userDeck.ts'
import { addUnit, scenario } from './scenario.mjs'

const joshua = findHero('hero-joshua')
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
