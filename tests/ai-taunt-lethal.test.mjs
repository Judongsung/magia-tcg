import assert from 'node:assert/strict'
import test from 'node:test'
import { planningPosition } from '../src/game/ai/planning.ts'
import { chooseStandardAction } from '../src/game/ai/strategies/standard.ts'
import { winningAttackThroughTaunt } from '../src/game/ai/tauntLethal.ts'
import { attackActions } from '../src/game/battle/combat/combat.ts'
import { applyBattleAction } from '../src/game/battle/index.ts'
import { addUnit, scenario } from './scenario.mjs'

function blockedAttack() {
  const state = scenario('emp-recruit')
  const [own, enemy] = state.players
  const first = addUnit(state, 0, 'emp-recruit')
  const second = addUnit(state, 0, 'emp-recruit')
  const large = addUnit(state, 0, 'emp-guard')
  const taunt = addUnit(state, 1, 'emp-guard', ['taunt'])

  own.hand = []
  own.mana = 0
  own.powerUsed = true
  enemy.health = 5
  large.attack = 5
  taunt.health = 2

  return { state, first, second, large, taunt }
}

function probe(state, budget = { used: 0, limit: 24 }) {
  const { view } = planningPosition(state, 0)

  return winningAttackThroughTaunt(view, 0, attackActions(state, 0), new Set(), budget)
}

test('도발을 두 번 공격한 뒤 영웅을 처치하는 첫 수가 탐색 후보에 남는다', () => {
  const { state, first, taunt } = blockedAttack()

  assert.deepEqual(probe(state), { type: 'attack', attackerId: first.instanceId, target: taunt.instanceId })
})

test('표준 AI가 작은 하수인 둘로 도발을 제거하고 큰 하수인으로 승리한다', () => {
  const { state, first, second, large, taunt } = blockedAttack()
  let position = state

  for (const [attacker, target] of [[first, taunt.instanceId], [second, taunt.instanceId], [large, 'hero']]) {
    const chosen = chooseStandardAction(position, 0)

    assert.deepEqual(chosen, { type: 'attack', attackerId: attacker.instanceId, target })
    position = applyBattleAction(position, 0, chosen)
  }
  assert.equal(position.result?.winner, 0)
})

test('예산 부족이나 도발의 보호막으로 처치를 확인할 수 없으면 승리 후보에서 제외한다', () => {
  const { state, taunt } = blockedAttack()
  const budget = { used: 2, limit: 3 }

  assert.equal(probe(state, budget), undefined)
  assert.equal(budget.used, budget.limit)
  taunt.tags.push('shield')
  assert.equal(probe(state), undefined)
})

test('도발 제거로 상대의 소환 선택이 열리면 미결 전장을 승리로 판정하지 않는다', () => {
  const { state, first, taunt } = blockedAttack()

  state.deferOpponentChoices = true
  taunt.cardId = 'seria-funeral-cocoon'
  taunt.health = 1

  const interrupted = applyBattleAction(state, 0, { type: 'attack', attackerId: first.instanceId, target: taunt.instanceId })

  assert.equal(interrupted.pendingSummon?.controller, 1)
  assert.equal(probe(state), undefined)
})
