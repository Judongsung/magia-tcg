import assert from 'node:assert/strict'
import test from 'node:test'
import { addUnit, scenario } from '../helpers/scenario.mjs'
import { publicReplyPenalty } from '../../src/game/ai/strategies/beam/reply.ts'
import { handUnlockValue } from '../../src/game/ai/strategies/beam/unlocks.ts'
import { directAttackPressure } from '../../src/game/ai/directAttackPressure.ts'
import { planningPosition } from '../../src/game/ai/planning.ts'
import { ACTION_STRATEGIES } from '../../src/game/ai/strategies/index.ts'
import { applyBattleAction } from '../../src/game/battle/index.ts'

test('공개 응수는 작은 공격으로 도발이 제거된 뒤의 영웅 직격을 감지하며 상대 손패 주문은 시도하지 않는다', () => {
  const state = scenario('emp-recruit')
  state.active = 1
  state.players[1].powerUsed = true
  const blocker = addUnit(state, 0, 'emp-recruit', ['taunt'])
  blocker.health = 1
  const small = addUnit(state, 1, 'emp-recruit')
  const large = addUnit(state, 1, 'emp-recruit')
  small.attack = 2
  large.attack = 5
  const budget = { limit: 128, used: 10 }
  const evaluate = next => -directAttackPressure(next, 0)

  assert.equal(directAttackPressure(state, 0), 0)
  assert.equal(publicReplyPenalty(state, 0, budget, 6, evaluate), -5)
  assert.equal(budget.used, 12)
})

test('손에 남은 동일 카드의 사용·등장 조건이 처음 충족된 때만 인스턴스당 한 번 평가한다', () => {
  const root = scenario('tower-analysis')
  const current = structuredClone(root)
  const bonus = handUnlockValue(root, 0)

  current.players[0].stats.spellsPlayed = 2
  assert.equal(bonus(current), 0)
  current.players[0].stats.spellsPlayed = 3
  assert.equal(bonus(current), 1)
  current.players[0].stats.spellsPlayed = 4
  assert.equal(bonus(current), 1)
  assert.equal(handUnlockValue(current, 0)(current), 0)
  current.players[0].hand[0].instanceId++
  assert.equal(bonus(current), 0)
})

test('실험 정책은 같은 예산을 지키며 숨은 손패와 덱 순서가 달라도 같은 수를 선택한다', () => {
  const state = scenario('tower-analysis')
  const hidden = structuredClone(state)
  hidden.players[1].hand[0].cardId = 'emp-recruit'
  hidden.players[1].deck.reverse()

  assert.deepEqual(planningPosition(state, 0), planningPosition(hidden, 0))
  for (const policy of ['beam-reply', 'beam-unlock']) {
    for (const limit of [4, 128]) {
      const budget = { used: 0, limit }
      const action = ACTION_STRATEGIES[policy](state, 0, undefined, budget)

      assert.ok(budget.used <= limit)
      assert.deepEqual(ACTION_STRATEGIES[policy](hidden, 0, undefined, { used: 0, limit }), action)
      assert.doesNotThrow(() => applyBattleAction(state, 0, action))
    }
  }
})
