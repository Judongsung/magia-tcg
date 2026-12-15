import assert from 'node:assert/strict'
import test from 'node:test'
import { sampleCandidates } from '../../src/game/ai/strategies/beam/sampleCandidates.ts'
import { actionGroupSize, actionIndex, battleActionGroups } from '../../src/game/battle/actions.ts'
import { applyBattleAction } from '../../src/game/battle/index.ts'
import { selectedTargets } from '../../src/game/battle/resolution/multipleTargets.ts'
import { addUnit, scenario } from '../helpers/scenario.mjs'

const FANATIC = 'cult-fanatic'
const GOD = 'cult-false-god'
const FLAME = 'krapadila-flame-awakening'

function addCards(state, count, cardId = FANATIC) {
  const cards = Array.from({ length: count }, () => ({ cardId, instanceId: state.nextInstanceId++ }))
  state.players[0].hand.push(...cards)

  return cards
}

function sample(state, limit = 100) {
  const source = state.players[0].hand[0].instanceId
  const group = [...battleActionGroups(state, 0)].find(group => group.actions[0]?.instanceId === source)
  const size = actionGroupSize(group)
  const actions = sampleCandidates(state, 0, [group], limit)
  const indices = actions.map(action => actionIndex(group, action))

  assert.equal(actionGroupSize(group), size)
  assert.ok(indices.every(index => index !== undefined))
  assert.equal(new Set(indices).size, actions.length)

  return { size, actions }
}

test('거짓된 신은 동일한 아홉 사본의 선택 수와 소환 위치를 모두 보존하고 원본 선택지는 그대로 둔다', () => {
  const state = scenario(GOD)
  const cards = addCards(state, 9)
  const { actions, size } = sample(state)

  assert.equal(size, 512n * 6n)
  assert.equal(actions.length, 60)
  for (let slot = 0; slot < 6; slot++) {
    const selected = actions.filter(action => action.slot === slot).map(action => selectedTargets('effects/1', action.choices))
    assert.deepEqual(selected.map(ids => ids.length).sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
    for (const ids of selected) assert.deepEqual(ids, cards.slice(0, ids.length).map(card => card.instanceId))
  }
  assert.equal(sample(state, 5).actions.length, 5)
})

test('강화, 비용 보정, 턴 종료 버리기와 중첩된 출처 정보가 다른 사본은 따로 남긴다', () => {
  const state = scenario(FLAME)
  const [, , buffed, reduced, temporary] = addCards(state, 5)
  buffed.statModifiers = [{ attack: 1, health: 1 }]
  reduced.costAdjustment = -1
  temporary.discardAtTurnEnd = true
  assert.equal(sample(state).actions.length, 24)

  const two = scenario(FLAME)
  const [first, second] = addCards(two, 2)
  first.statModifiers = [{ attack: 1, health: 1, source: { cardId: GOD, owner: 0, instanceId: 11, effectPath: 'effects/0' } }]
  second.statModifiers = structuredClone(first.statModifiers)
  assert.equal(sample(two).actions.length, 3)
  second.statModifiers[0].source.instanceId++
  assert.equal(sample(two).actions.length, 4)
})

test('중간 카드의 순서나 예약 효과의 출처가 달라지면 사본을 구별한다', () => {
  const state = scenario(FLAME)
  const [first, middle, last] = addCards(state, 3)
  middle.cardId = 'cult-shaman-yugram'
  assert.equal(sample(state).actions.length, 8)
  middle.cardId = FANATIC
  assert.equal(sample(state).actions.length, 4)
  state.players[1].nextTurnStartEffects = [{ kind: 'trigger', owner: 1, trigger: 'turnStart', source: middle, effects: [] }]
  assert.equal(sample(state).actions.length, 8)
  delete state.players[1].nextTurnStartEffects
  state.players[0].turnReactions = [{ kind: 'trigger', owner: 0, trigger: 'onFriendlyUnitDeath', source: first, effects: [] }]
  const options = sample(state).actions.map(a => selectedTargets('effects/0', a.choices))
  assert.equal(options.length, 6)
  assert.ok(options.some(ids => ids.length === 1 && ids.includes(first.instanceId)))
  assert.ok(options.some(ids => ids.length === 2 && ids.includes(last.instanceId) && !ids.includes(first.instanceId)))
})

test('고해성사의 선택 상한과 저주의 모든 적 대상 조합을 유지한다', () => {
  const confession = scenario('cult-confession')
  addCards(confession, 9)
  const { actions } = sample(confession)
  assert.deepEqual(actions.map(a => selectedTargets('effects/0', a.choices).length), [3, 2, 1, 0])

  const curse = scenario('cult-curse')
  addCards(curse, 3)
  const enemies = [addUnit(curse, 1, 'emp-guard'), addUnit(curse, 1, 'emp-guard')]
  const choices = sample(curse).actions
  assert.equal(choices.length, 8)
  for (const enemy of enemies) {
    const targets = choices.filter(a => a.choices['effects/1'] === enemy.instanceId)
    assert.equal(targets.length, 4)
    for (const action of targets) {
      const after = applyBattleAction(curse, 0, action)
      assert.equal(after.players[0].stats.cardsDiscarded ?? 0, selectedTargets('effects/0', action.choices).length)
    }
  }
})

test('후속 선택에서 특정 사본을 지정할 수 있으면 버리기 조합을 통합하지 않는다', () => {
  const card = { id: 'test-double-choice', type: 'spell', faction: 'cult', cost: 0, tags: [], effects: [
    { trigger: 'onPlay', type: 'moveCard', target: 'chosenFriendlyHandCard', to: 'graveyard', selection: { min: 0 } },
    { trigger: 'onPlay', type: 'moveCard', target: 'chosenFriendlyHandCard', to: 'deck' },
  ] }
  const state = scenario(card.id, undefined, [card])
  addCards(state, 2)
  assert.equal(sample(state).actions.length, 8)
})
