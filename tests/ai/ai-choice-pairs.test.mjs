import assert from 'node:assert/strict'
import test from 'node:test'
import { choiceGroups, targetAlternatives } from '../../scripts/ai-training/policy/choicePairs.ts'
import { balancedSample } from '../../scripts/ai-training/policy/collectChoices.ts'

function cast(instanceId, take, target = 9) {
  return {
    action: { type: 'cast', instanceId, choices: { member: take ? 7 : 'skip', target } },
    displays: new Map([['member', { multiple: { key: 'discard' } }], ['target', { kind: 'target' }]]),
  }
}

test('복수 선택 시점을 대조할 때 같은 카드의 다른 사본은 미루는 수로 세지 않는다', () => {
  const hand = [1, 2].map(instanceId => ({ instanceId, cardId: 'curse' }))
  const state = { players: [{ hand }] }
  const actions = [cast(1, true), cast(2, false), cast(1, true, 12), cast(1, false), { action: { type: 'end-turn' } }]
  const groups = choiceGroups(state, 0, actions, [5, 4, 3, 2, 1])
  assert.equal(groups.length, 1)
  assert.equal(groups[0].best, 0)
  assert.equal(groups[0].others, 4)
  assert.deepEqual(groups[0].targets, [0, 3])
})

test('같은 효과의 후속 선택만 남은 경우에는 사용 시점 쌍을 만들지 않는다', () => {
  const state = { players: [{ hand: [] }] }
  const actions = [cast(1, false), cast(1, true)]
  const [group] = choiceGroups(state, 0, actions, [1, 2])
  assert.equal(group.others, undefined)
  assert.deepEqual(group.targets, [1, 0])
  assert.deepEqual(targetAlternatives(actions, group.targets, 0, new Int8Array([5, 5])), [1])
  assert.deepEqual(targetAlternatives(actions, group.targets, 0, new Int8Array([5, 6])), [1, 0])
})

test('선택 빈도가 높은 출처가 표본을 독점하지 않고 표본 부족은 명시한다', () => {
  const row = source => ({ source, targets: [0, 1], timing: [] })
  const rows = [row('first'), row('first'), row('second')]
  assert.deepEqual([...balancedSample(rows, 'targets', 2)], [rows[0], rows[2]])
  assert.throws(() => balancedSample(rows, 'timing', 1), /Too few eligible/)
})
