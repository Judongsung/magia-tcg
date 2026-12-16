import test from 'node:test'
import assert from 'node:assert/strict'
import { scenario, addUnit } from '../helpers/scenario.mjs'
import { policyActions } from '../../scripts/ai-training/policy/actions.ts'
import { transitionTargets, TRANSITION_COLUMNS } from '../../scripts/ai-training/policy/transitions.ts'

const targets = values => Object.fromEntries(TRANSITION_COLUMNS.map((k, i) => [k, values[i]]))
const end = () => ({ type: 'end-turn' })

test('같은 국면의 교환과 영웅 공격 결과를 독립적으로 수집하고 다음 진영으로 넘어가면 멈춘다', () => {
  const s = scenario('emp-guard')
  const attacker = addUnit(s, 0, 'emp-guard')
  const foe = addUnit(s, 1, 'emp-recruit')
  const attacks = policyActions(s, 0).candidates.map(c => c.action).filter(a => a.type === 'attack')
  const before = structuredClone(s)
  let calls = 0
  const results = transitionTargets(s, attacks, (state, owner) => {
    calls++
    assert.equal(owner, 0)
    return end()
  })
  assert.equal(calls, 2)
  assert.deepEqual(s, before)
  for (const [i, [now, later]] of results.entries()) {
    const trade = attacks[i].target === foe.instanceId
    assert.equal(targets(now).enemyHealth, trade ? 0 : -attacker.attack)
    assert.equal(targets(now).enemyUnits, trade ? -1 : 0)
    assert.equal(targets(now).readyAttack, -attacker.attack)
    assert.equal(targets(now).passed, 0)
    assert.equal(targets(later).passed, 1)
  }
})

test('확정 승리와 턴 종료를 구분하고 종료된 전투에서는 후속 정책을 호출하지 않는다', () => {
  const s = scenario('emp-guard')
  const attacker = addUnit(s, 0, 'emp-guard')
  s.players[1].health = attacker.attack
  const attack = { type: 'attack', attackerId: attacker.instanceId, target: 'hero' }
  const [kill, pass] = transitionTargets(s, [attack, end()], () => assert.fail())
  assert.deepEqual(kill[0], kill[1])
  assert.equal(targets(kill[0]).terminal, 1)
  assert.equal(targets(pass[0]).terminal, 0)
  assert.equal(targets(pass[1]).passed, 1)
})

test('소환 대기 시점과 배치까지 마친 턴 결과를 구분한다', () => {
  const s = scenario('emp-nagne-duo')
  const move = policyActions(s, 0).candidates.find(c => c.action.type === 'summon').action
  const [[first, last]] = transitionTargets(s, [move], state =>
    state.pendingSummon ? { type: 'place-summon', slot: 1 } : end())
  assert.equal(targets(first).pending, 1)
  assert.equal(targets(first).units, 1)
  assert.equal(targets(last).pending, 0)
  assert.equal(targets(last).units, 2)
})
