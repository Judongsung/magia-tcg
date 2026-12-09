import assert from 'node:assert/strict'
import test from 'node:test'
import { directAttackPressure } from '../../src/game/ai/directAttackPressure.ts'
import { planningPosition } from '../../src/game/ai/planning.ts'
import { ACTION_STRATEGIES } from '../../src/game/ai/strategies/index.ts'
import { applyBattleAction } from '../../src/game/battle/index.ts'
import { attackActions } from '../../src/game/battle/combat/combat.ts'
import { registerHeroPower } from '../../src/game/battle/hooks.ts'
import { addUnit, scenario } from '../helpers/scenario.mjs'

test('표준 AI는 만화경에 막히는 거짓 킬각에서는 교환하고, 작은 선타로 처치할 수 있으면 순서대로 공격한다', () => {
  const state = scenario('emp-recruit')
  const [player, enemy] = state.players
  const heavy = addUnit(state, 0, 'emp-recruit')
  const threat = addUnit(state, 1, 'emp-recruit')

  enemy.heroId = 'hero-hanna'
  enemy.health = 5
  registerHeroPower(state.hooks, 1, enemy.heroId)
  player.powerUsed = true
  player.hand = []
  heavy.attack = 5
  Object.assign(threat, { attack: 9, health: 5, maxHealth: 5 })

  assert.equal(ACTION_STRATEGIES.standard(state, 0).target, threat.instanceId)
  const light = addUnit(state, 0, 'emp-recruit')
  const first = ACTION_STRATEGIES.standard(state, 0)

  assert.deepEqual(first, { type: 'attack', attackerId: light.instanceId, target: 'hero' })
  const next = applyBattleAction(state, 0, first)
  const second = ACTION_STRATEGIES.standard(next, 0)

  assert.equal(next.players[1].health, 5)
  assert.deepEqual(second, { type: 'attack', attackerId: heavy.instanceId, target: 'hero' })
  assert.equal(applyBattleAction(next, 0, second).result.winner, 0)
})

test('체력 1에서 다음 턴에도 냉각된 적과는 교환하지 않고, 냉각이 풀릴 적은 먼저 제거한다', () => {
  const state = scenario('emp-recruit')
  const player = state.players[0]
  const attacker = addUnit(state, 0, 'emp-recruit')
  const enemy = addUnit(state, 1, 'emp-recruit')
  const candidate = ACTION_STRATEGIES['standard-attack-threat']

  player.health = 1
  player.hand = []
  player.powerUsed = true
  Object.assign(attacker, { attack: 4, health: 2, maxHealth: 2 })
  Object.assign(enemy, { attack: 5, health: 4, maxHealth: 4 })
  enemy.statuses = { cooling: { duration: 2, stacks: 1, applier: 0, sourceId: 0 } }

  assert.equal(ACTION_STRATEGIES.standard(state, 0).target, enemy.instanceId)
  assert.equal(candidate(state, 0).target, 'hero')
  enemy.statuses.cooling.duration = 1
  assert.equal(candidate(state, 0).target, enemy.instanceId)
})

test('다음 턴의 공격권 초기화와 냉각 만료가 실제 턴 종료 후의 공격 가능 여부와 일치한다', () => {
  for (const duration of [1, 2, null]) {
    const state = scenario('emp-recruit')
    const attacker = addUnit(state, 1, 'emp-recruit')

    attacker.attacked = true
    attacker.statuses = { cooling: { applier: 0, sourceId: 0, duration, stacks: 1 } }
    const before = structuredClone(state)
    const pressure = directAttackPressure(state, 0)

    assert.deepEqual(state, before)
    const next = applyBattleAction(state, 0, { type: 'end-turn' })
    const ready = attackActions(next, 1).some(action => action.attackerId === attacker.instanceId && action.target === 'hero')

    assert.equal(ready, duration === 1)
    assert.equal(pressure, ready ? attacker.attack : 0)
    assert.equal(directAttackPressure(next, 0), pressure)
  }
})

test('현재 턴에 이미 공격한 하수인과 방금 소환된 속공 하수인은 영웅 피해로 세지 않는다', () => {
  const state = scenario('emp-recruit')
  const attacker = addUnit(state, 0, 'emp-recruit', ['rush'])

  attacker.summonedTurn = state.turn
  assert.equal(directAttackPressure(state, 1), 0)
  attacker.tags = ['charge']
  assert.equal(directAttackPressure(state, 1), attacker.attack)
  attacker.attacked = true
  assert.equal(directAttackPressure(state, 1), 0)
})

test('상대 턴 첫 피해 무효는 가장 작은 직격 한 번을 흡수하고 이미 소모됐으면 다시 막지 않는다', () => {
  const state = scenario('emp-recruit')
  const defender = state.players[0]

  defender.heroId = 'hero-hanna'
  registerHeroPower(state.hooks, 0, defender.heroId)
  addUnit(state, 1, 'emp-recruit').attack = 2
  addUnit(state, 1, 'emp-recruit').attack = 5
  assert.equal(directAttackPressure(state, 0), 5)

  state.active = 1
  defender.damagePreventedTurn = state.turn
  assert.equal(directAttackPressure(state, 0), 7)
})

test('공개 도발과 적 연결은 영웅 직격을 막고 비공개 도발은 허용한다', () => {
  const state = scenario('emp-recruit')
  const blocker = addUnit(state, 0, 'principia-guardian-heracles', ['taunt'])
  const attacker = addUnit(state, 1, 'emp-recruit')

  assert.equal(directAttackPressure(state, 0), 0)
  blocker.concealedCost = 6
  assert.equal(directAttackPressure(state, 0), attacker.attack)
  attacker.links = [blocker.instanceId]
  assert.equal(directAttackPressure(state, 0), 0)
})

test('비공개 적의 카드 ID와 실제 공격력이 달라도 공개 비용이 같으면 위험 추정이 같다', () => {
  const state = scenario('emp-recruit')
  const hidden = addUnit(state, 1, 'principia-infi-forbidden-tome')
  hidden.concealedCost = 6

  const first = directAttackPressure(planningPosition(state, 0).view, 0)
  hidden.cardId = 'principia-guardian-heracles'
  hidden.attack = 12

  assert.equal(first, 6)
  assert.equal(directAttackPressure(planningPosition(state, 0).view, 0), first)
})
