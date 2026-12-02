import assert from 'node:assert/strict'
import test from 'node:test'
import { AI_SETTINGS, SEARCH_POLICY } from '../src/constants/battle/ai.ts'
import { planningPosition } from '../src/game/ai/planning.ts'
import { winningHeroAttack } from '../src/game/ai/search.ts'
import { ACTION_STRATEGIES } from '../src/game/ai/strategies/index.ts'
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

test('도발 제거와 영웅 공격에 정확히 필요한 프리뷰 두 회만 남아도 승리를 확인한다', () => {
  const { state, first, second, taunt } = blockedAttack()
  const budget = { used: 5, limit: 7 }

  state.players[0].board[state.players[0].board.indexOf(second)] = null
  taunt.health = 1
  assert.equal(probe(state, { used: 6, limit: 7 }), undefined)
  assert.deepEqual(probe(state, budget), { type: 'attack', attackerId: first.instanceId, target: taunt.instanceId })
  assert.equal(budget.used, budget.limit)
})

test('공격 보류 하수인의 비치명 공격은 프리뷰를 쓰지 않고 최초 탐색의 일반 행동 예산을 보존한다', () => {
  const state = scenario('emp-recruit')
  const unit = addUnit(state, 0, 'principia-mana-absorber')
  const ampleBudget = { used: 0, limit: AI_SETTINGS.MAX_PREVIEWS }
  const budget = { used: 2, limit: 3 }
  const ready = attackActions(state, 0)
  const holding = new Set([unit.instanceId])

  assert.equal(winningHeroAttack(state, 0, ready, holding, ampleBudget), undefined)
  assert.equal(ampleBudget.used, 0)

  state.players[1].health = unit.attack
  assert.equal(winningHeroAttack(state, 0, ready, holding, budget, AI_SETTINGS.ORDINARY_PLAY_MIN_PREVIEWS), undefined)
  assert.equal(budget.used, 2)
  assert.deepEqual(winningHeroAttack(state, 0, ready, holding, budget),
    { type: 'attack', attackerId: unit.instanceId, target: 'hero' })
  assert.equal(budget.used, 3)
})

test('일반 하수인이 게헨나의 마지막 공격을 할 수 있으면 그 한 수로 특수 승리를 검증한다', () => {
  const state = scenario('emp-recruit')
  const ally = addUnit(state, 0, 'emp-recruit')
  const carrier = addUnit(state, 0, 'emp-recruit')
  const weapon = { cardId: 'neutral-golden-sword-gehenna', instanceId: state.nextInstanceId++, heroAttackCount: 1 }
  const budget = { used: 0, limit: 1 }
  const holding = new Set()

  carrier.equipment = [weapon]
  const ready = attackActions(state, 0)

  assert.equal(winningHeroAttack(state, 0, ready, holding, budget), undefined)
  assert.equal(budget.used, 0)
  weapon.heroAttackCount++
  carrier.attacked = true
  assert.equal(winningHeroAttack(state, 0, attackActions(state, 0), holding, budget), undefined)
  assert.equal(budget.used, 0)

  carrier.attacked = false
  const expected = { type: 'attack', attackerId: carrier.instanceId, target: 'hero' }
  const action = winningHeroAttack(state, 0, ready, holding, budget)

  assert.deepEqual(action, expected)
  assert.equal(budget.used, 1)
  assert.deepEqual(ACTION_STRATEGIES[SEARCH_POLICY.TAUNT_FINISH](state, 0), expected)
  assert.deepEqual(applyBattleAction(state, 0, action).result, { winner: 0, reason: 'gehenna-victory' })
  assert.equal(weapon.heroAttackCount, 2)
  assert.equal(ally.attacked, false)
})

test('결합 빔이 남은 예산으로 도발 제거 후 같은 턴의 처치를 완성한다', () => {
  for (const small of [1, 2]) {
    for (const large of [1, 2, 3, 4]) {
      for (const shield of small === 1 ? [false] : [false, true]) {
        let state = scenario('emp-recruit')
        const [own, enemy] = state.players

        own.hand = []
        own.mana = 0
        own.powerUsed = true
        enemy.health = 5 * large
        for (let i = 0; i < small; i++) addUnit(state, 0, 'emp-recruit')
        for (let i = 0; i < large; i++) addUnit(state, 0, 'emp-guard').attack = 5
        addUnit(state, 1, 'emp-guard', shield ? ['taunt', 'shield'] : ['taunt']).health = small - Number(shield)

        for (let i = 0; i < small + large && !state.result; i++) {
          const budget = { used: 0, limit: AI_SETTINGS.MAX_PREVIEWS }
          const action = ACTION_STRATEGIES[SEARCH_POLICY.TAUNT_FINISH](state, 0, undefined, budget)

          assert.equal(action?.type, 'attack')
          assert.ok(budget.used <= budget.limit)
          state = applyBattleAction(state, 0, action)
        }
        assert.equal(state.result?.winner, 0)
      }
    }
  }
})

test('도발 제거가 승리로 이어지지 않으면 기본 빔의 결정을 보존한다', () => {
  const { state } = blockedAttack()

  state.players[1].health = 30
  for (const limit of [1, 8, AI_SETTINGS.MAX_PREVIEWS]) {
    const baseline = { used: 0, limit }
    const candidate = { used: 0, limit }
    const expected = ACTION_STRATEGIES[SEARCH_POLICY.COMBINED](state, 0, undefined, baseline)
    const action = ACTION_STRATEGIES[SEARCH_POLICY.TAUNT_FINISH](state, 0, undefined, candidate)

    assert.deepEqual(action, expected)
    assert.ok(candidate.used >= baseline.used && candidate.used <= limit)
  }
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
