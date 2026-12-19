import assert from 'node:assert/strict'
import test from 'node:test'
import { addUnit, scenario } from '../helpers/scenario.mjs'
import { policyActions } from '../../scripts/ai-training/policy/actions.ts'
import { ATTACK_COLUMNS, entityInputs } from '../../scripts/ai-training/policy/entities.ts'
import { consequences, OBJECT_COLUMNS, RESOURCE_COLUMNS } from '../../scripts/ai-training/policy/consequences.ts'

function inspect(state, select) {
  const owner = state.active
  const { candidates } = policyActions(state, owner)
  const { entities: { zones } } = entityInputs(state, owner, candidates, ATTACK_COLUMNS, true)
  const moves = candidates.map(c => c.action).filter(select)
  const results = consequences(state, owner, moves, zones)
  assert.deepEqual(consequences(state, owner, moves.toReversed(), zones), results.toReversed())
  return results.map(({ resources, changes }) => {
    assert.equal(resources.length, RESOURCE_COLUMNS.length)
    assert.equal(new Set(changes.map(c => c[0])).size, changes.length)
    for (const change of changes) assert.equal(change.length, OBJECT_COLUMNS.length + 1)

    return {
      resource: key => resources[RESOURCE_COLUMNS.indexOf(key)],
      value: (zone, index, key) => changes.find(c => c[0] === zones[zone][index])?.[OBJECT_COLUMNS.indexOf(key) + 1] ?? 0,
    }
  })
}

test('같은 상대에 대한 유폐와 전투 처치를 서로 다른 객체 변화로 기록한다', () => {
  const state = scenario('hanna-vanishing-trick')
  const ally = addUnit(state, 0, 'emp-guard')
  const enemy = addUnit(state, 1, 'emp-recruit')
  const [spell, attack] = inspect(state, a => a.type === 'cast' || a.target === enemy.instanceId)
  assert.equal(spell.resource('enemy.scheduledReturns'), 1)
  assert.equal(spell.resource('hand'), -1)
  assert.equal(spell.value(1, 1, 'toExile'), 1)
  assert.ok(spell.value(1, 1, 'returnIn') > 0)
  assert.equal(spell.value(1, 1, 'toGraveyard'), 0)
  assert.equal(attack.value(1, 1, 'toGraveyard'), 1)
  assert.equal(attack.resource('enemy.graveyard'), 1)
  assert.equal(attack.value(0, 1, 'health'), -1)
  assert.equal(ally.health, 4)
  assert.equal(state.players[1].board[0], enemy)
})

test('등장 효과가 배치를 기다리면 추가 하수인은 미리 세지 않는다', () => {
  const state = scenario('emp-nagne-duo')
  const [result] = inspect(state, a => a.type === 'summon' && a.slot === 0)
  assert.equal(result.value(2, 0, 'toBoard'), 1)
  assert.equal(result.resource('boardAttack'), 2)
  assert.equal(result.value(0, 0, 'newBoardCards'), 0)
})

test('상대 비공개 카드와 미공개 전장 수치가 변해도 관계없는 행동의 결과는 같다', () => {
  const state = scenario('emp-guard')
  const enemy = addUnit(state, 1, 'emp-recruit')
  enemy.concealedCost = 1
  const { candidates } = policyActions(state, 0)
  const { entities: { zones } } = entityInputs(state, 0, candidates, ATTACK_COLUMNS, true)
  const read = () => consequences(state, 0, [candidates[0].action], zones)
  const before = read()
  enemy.attack += 10
  state.players[1].hand[0].cardId = 'emp-nagne'
  state.players[1].deck.reverse()
  assert.deepEqual(read(), before)
})
