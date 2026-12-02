import assert from 'node:assert/strict'
import test from 'node:test'
import { cardsById } from '../src/data/cards/index.ts'
import { refreshAuras } from '../src/game/battle/board/auras.ts'
import { placeUnit } from '../src/game/battle/board/board.ts'
import { dealDamage } from '../src/game/battle/combat/damage.ts'
import { collectDeaths } from '../src/game/battle/combat/deaths.ts'
import { runEffects } from '../src/game/battle/resolution/runEffects.ts'
import { applyBattleAction } from '../src/game/battle/index.ts'
import { addUnit, scenario } from './scenario.mjs'

const TOME = 'principia-infi-forbidden-tome'

function setup() {
  const state = scenario(TOME)
  const attacker = addUnit(state, 0, 'emp-recruit')
  const entry = { cardId: TOME, instanceId: state.nextInstanceId++ }

  attacker.attack = 4
  attacker.health = attacker.maxHealth = 12
  placeUnit(state, 1, 0, entry)

  return { state, attacker, tome: state.players[1].board[0] }
}

function attack(state, attacker, target) {
  return applyBattleAction(state, state.active, { type: 'attack', attackerId: attacker.instanceId, target: target.instanceId })
}

function attacks(state) {
  return state.history.filter(entry => entry.kind === 'attack')
}

test('금서는 양쪽 하수인을 공격하게 하며 반격·보호막·공개·로그 소유자와 시드 순서를 보존한다', () => {
  const { state, attacker, tome } = setup()
  const ally = addUnit(state, 0, 'emp-recruit', ['shield'])
  const enemy = addUnit(state, 1, 'emp-recruit', ['stealth'])
  const heroes = state.players.map(player => player.health)
  const result = attack(state, attacker, tome)
  const sequence = attacks(result)

  assert.equal(tome.concealedCost, 6)
  assert.deepEqual(cardsById.get(TOME).tags, ['unique', 'unidentified', 'principia'])
  assert.deepEqual(sequence.map(entry => entry.target).sort(), [tome.instanceId, ally.instanceId, ally.instanceId, enemy.instanceId].sort())
  assert.ok(sequence.every(entry => entry.attackerId === attacker.instanceId))
  assert.ok(sequence.filter(entry => entry.target === ally.instanceId).every(entry => entry.targets[0].owner === 0))
  assert.deepEqual(attacks(attack(state, attacker, tome)), sequence)

  const firstTargets = [1, 0x80000000].map(seed => {
    const seeded = { ...state, randomState: seed }

    return attacks(attack(seeded, attacker, tome))[1].target
  })

  assert.deepEqual(new Set(firstTargets), new Set([ally.instanceId, enemy.instanceId]))
  assert.deepEqual(result.players.map(player => player.health), heroes)
  assert.equal(result.players.flatMap(player => player.board).filter(Boolean).length, 1)
  assert.equal(result.players[0].board[0].health, attacker.health - 3)
  assert.ok(result.history.findIndex(entry => entry.kind === 'reveal') < result.history.indexOf(sequence[0]))
})

test('반격으로 공격자가 죽거나 금서가 죽고 공격자만 남으면 즉시 끝난다', () => {
  const { state, attacker, tome } = setup()

  assert.equal(attacks(attack(state, attacker, tome)).length, 1)

  const ally = addUnit(state, 0, 'emp-recruit')

  ally.attack = attacker.health
  ally.health = ally.maxHealth = 10

  const result = attack(state, attacker, tome)

  assert.equal(attacks(result).length, 2)
  assert.equal(result.players[0].board[0], null)
  assert.equal(result.players[0].board[1].health, 6)
})

test('금서의 연속 공격은 은신 상태의 감시자들에게도 전투 피해를 준다', () => {
  const { state, attacker, tome } = setup()
  const watchers = { cardId: 'principia-bewildering-phantom', instanceId: state.nextInstanceId++ }
  const guard = { cardId: 'principia-anatomists-construct', instanceId: state.nextInstanceId++ }

  placeUnit(state, 1, 1, watchers)
  placeUnit(state, 1, 2, guard)
  refreshAuras(state)
  state.randomState = 1

  const result = attack(state, attacker, tome)

  assert.deepEqual(attacks(result).map(entry => entry.target), [tome.instanceId, watchers.instanceId, watchers.instanceId, guard.instanceId])
  assert.equal(result.players[1].board[1], null)
})

test('비치명 공격 뒤 효과 피해로 죽거나 금서가 공격을 걸어 반격으로 죽으면 발동하지 않는다', () => {
  const { state, attacker, tome } = setup()

  attacker.attack = 3
  addUnit(state, 0, 'emp-recruit')

  const result = attack(state, attacker, tome)

  assert.equal(result.players[1].board[0].health, 1)
  dealDamage(result, 0, attacker.instanceId, tome.instanceId, 1)
  collectDeaths(result)
  runEffects(result)
  assert.equal(attacks(result).length, 1)
  assert.equal(result.players[1].board[0], null)

  state.active = 1
  tome.summonedTurn = 0
  tome.attack = 1
  attacker.attack = 4

  const retaliation = attack(state, tome, attacker)

  assert.equal(retaliation.players[1].board[0], null)
  assert.equal(attacks(retaliation).length, 1)
})

test('두 번째 금서도 같은 공격자를 중복 실행하지 않으며 긴 연속 공격을 끝까지 해결한다', () => {
  const { state, attacker, tome } = setup()
  const second = { cardId: TOME, instanceId: state.nextInstanceId++ }
  const ally = addUnit(state, 0, 'emp-recruit')

  placeUnit(state, 1, 1, second)
  ally.attack = 0
  ally.health = ally.maxHealth = 800

  const result = attack(state, attacker, tome)

  assert.equal(attacks(result).length, 202)
  assert.equal(result.players[0].board[1], null)
  assert.ok(result.players[1].board.every(unit => unit === null))
  assert.deepEqual(result.actionSteps, [])
})

test('흡수기가 공격력을 0으로 만들고 남은 대상과 전투해도 변화가 없으면 조작권을 돌려준다', () => {
  const { state, attacker, tome } = setup()
  const absorber = addUnit(state, 1, 'principia-mana-absorber')
  const watchers = addUnit(state, 1, 'principia-bewildering-phantom')

  attacker.attack = 2
  attacker.health = 3
  tome.health = absorber.health = 2
  for (const randomState of [1, 2, 3, 4, 44, 60103667]) {
    const result = attack({ ...state, randomState }, attacker, tome)

    assert.deepEqual(result.actionSteps, [])
    assert.equal(result.players[0].board[0].attack, 0)
    assert.ok(result.players[1].board.some(unit => unit?.instanceId === watchers.instanceId))
    assert.doesNotThrow(() => applyBattleAction(result, 0, { type: 'end-turn' }))
  }
})

test('공격력이 양쪽 모두 0이어도 요괴의 피격 생존 효과와 다음 반격을 해결한다', () => {
  const { state, attacker } = setup()
  const yokai = addUnit(state, 1, 'principia-unleashed-yokai')

  // Enter the forced attack after the tome has died.
  state.players[1].board[0] = null
  attacker.attack = yokai.attack = 0
  attacker.health = 3
  state.actionSteps.push({ kind: 'rampage-attack', owner: 0, attackerId: attacker.instanceId })
  runEffects(state)

  assert.equal(state.players[0].board[0], null)
  assert.equal(attacks(state).length, 2)
  assert.ok(yokai.attack > 0)
})

test('연속 공격 재생용 전장은 직전 공격의 처리 결과만 담고 최종 판정은 동일하다', () => {
  const { state, attacker, tome } = setup()
  const ally = addUnit(state, 0, 'emp-recruit')
  const enemy = addUnit(state, 1, 'emp-recruit')
  const checkpoints = []
  const action = { type: 'attack', attackerId: attacker.instanceId, target: tome.instanceId }

  const result = applyBattleAction(state, 0, action, snapshot => checkpoints.push(snapshot))
  const sequence = attacks(result)

  assert.deepEqual(result, applyBattleAction(state, 0, action))
  assert.deepEqual(checkpoints.map(snapshot => attacks(snapshot).length), [1, 2])
  assert.equal(checkpoints[0].players[1].board[0], null)
  assert.deepEqual(checkpoints[0].players.flatMap(player => player.board.filter(Boolean).map(unit => unit.instanceId)),
    [attacker.instanceId, ally.instanceId, enemy.instanceId])
  assert.ok(checkpoints[1].players.flatMap(player => player.board).every(unit => unit?.instanceId !== sequence[1].target))
  assert.equal(state.players[1].board[0].concealedCost, 6)
})
