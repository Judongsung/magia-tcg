import assert from 'node:assert/strict'
import test from 'node:test'
import { applyBattleAction, legalBattleActions, previewBattleAction } from '../../src/game/battle/index.ts'
import { actionAt, actionGroupSize, actionIndex, battleActionGroups } from '../../src/game/battle/actions.ts'
import { nextEffectChoices } from '../../src/ui/battle/input/effectChoices.ts'
import { selectedTargets } from '../../src/game/battle/resolution/multipleTargets.ts'
import { validDefinitionEffects } from '../../src/game/cards/validateEffect.ts'
import { createCardDraft, draftCardDefinition } from '../../src/workshop/cardDraft.ts'
import { parseWorkshopCard } from '../../src/workshop/parseCard.ts'
import { addUnit, scenario } from '../helpers/scenario.mjs'
import { place, play, plays } from '../helpers/actions.mjs'

const HARVEST = 'emp-soul-harvest'
const REUNION = 'principia-engineer-heart-reunion'

function decision(state, ids = [], picked = {}) {
  const group = [...battleActionGroups(state, 0)].find(group => group.actions.some(action =>
    state.pendingChoice ? action.type === 'select-effect' : action.instanceId === state.players[0].hand[0].instanceId))

  return nextEffectChoices(group, group.actions[0], picked, state, new Set(ids))
}

function customBattle(effect) {
  const draft = { ...createCardDraft(), name: '여러 대상', type: 'spell',
    abilities: [{ id: 'test', kind: 'triggered', rule: { ...effect, trigger: 'onPlay' } }] }
  const card = draftCardDefinition(parseWorkshopCard(draft))

  return scenario(card.id, undefined, [card])
}

test('취혼경은 전장 6칸의 63가지 조합을 한 번씩만 허용하고 확정할 때까지 희생하지 않는다', () => {
  const state = scenario(HARVEST)
  const player = state.players[0]
  player.mana = 0
  assert.deepEqual(plays(state), [])
  const ids = player.board.map(() => addUnit(state, 0, 'emp-recruit').instanceId)
  const before = structuredClone(state)
  const actions = plays(state)

  assert.equal(actions.length, 63)
  assert.equal(new Set(actions.map(a => selectedTargets('effects/0', a.choices).join(','))).size, 63)
  assert.equal(decision(state).confirmed, undefined)
  const selected = [ids[0], ids[2], ids[5]]
  const picked = decision(state, selected).confirmed
  assert.deepEqual(decision(state, selected.toReversed()).confirmed, picked)
  assert.equal(decision(state, selected.slice(1)).options[0].selected, false)
  assert.deepEqual(state, before)

  const action = decision(state, [], picked).complete
  const next = applyBattleAction(state, 0, action)
  assert.deepEqual(previewBattleAction(state, 0, state.randomState, action), next)
  assert.deepEqual(next.players[0].board.map(unit => unit?.instanceId), ids.map(id => selected.includes(id) ? undefined : id))
  assert.equal(next.players[0].mana, 3)
  assert.equal(next.players[0].maxMana, player.maxMana)
  assert.equal(next.players[0].stats.friendlyDeathsThisTurn, 3)
  assert.equal(next.players[0].hand.length, 0)
})

test('취혼경은 면역 대상을 제외하고 실제 희생에 성공한 수만큼만 마나를 얻는다', () => {
  const state = scenario(HARVEST)
  const player = state.players[0]
  const protectedUnit = addUnit(state, 0, 'principia-engineer-heart-spark')
  protectedUnit.equipment = [{ cardId: 'principia-engineer-heart-jacket', instanceId: state.nextInstanceId++ }]
  const ally = addUnit(state, 0, 'emp-guard')
  addUnit(state, 0, 'emp-recruit', ['immune'])
  addUnit(state, 1, 'emp-recruit')
  const ids = [protectedUnit.instanceId, ally.instanceId]
  const { options, confirmed } = decision(state, ids)
  assert.deepEqual(options.map(option => option.value), ids)

  const action = decision(state, [], confirmed).complete
  for (const mana of [0, 9, 10]) {
    player.mana = mana
    const after = applyBattleAction(state, 0, action).players[0]

    assert.equal(after.mana, Math.min(10, mana + 1))
    assert.equal(after.board[0].health, 1)
    assert.equal(after.board[1], null)
    assert.ok(after.board[2])
  }
})

test('극적인 재결합은 같은 전용 칸의 사본 중 하나만 허용하고 해제하면 다른 사본을 고를 수 있다', () => {
  const state = scenario(REUNION)
  const pile = ['spark', 'spark', 'anchor'].map(name => ({
    cardId: 'principia-engineer-heart-' + name, instanceId: state.nextInstanceId++,
  }))
  state.players[0].graveyard = pile
  const pending = play(state)
  const [first, second, anchor] = pile.map(card => card.instanceId)
  const one = decision(pending, [first])

  assert.deepEqual(one.options.map(option => option.unavailable), [false, true, false])
  assert.equal(decision(pending).options[1].unavailable, false)
  assert.equal(decision(pending, [first, second]).confirmed, undefined)
  assert.equal(pending.players[0].board.filter(Boolean).length, 0)
  const actions = legalBattleActions(pending, 0)
  assert.equal(actions.length, 5)
  assert.ok(actions.every(action => !Object.values(action.choices).includes(first) || !Object.values(action.choices).includes(second)))
  const choices = decision(pending, [second, anchor]).confirmed
  const action = decision(pending, [], choices).complete
  const forged = Object.fromEntries(Object.keys(choices).map((key, index) => [key, [first, second][index]]))

  assert.throws(() => applyBattleAction(pending, 0, { ...action, choices: forged }), /Illegal battle action/)
  const next = applyBattleAction(pending, 0, action)
  assert.deepEqual(next.players[0].board.filter(Boolean).map(unit => unit.instanceId), [second, anchor])
  assert.deepEqual(next.players[0].graveyard.filter(card => card.cardId === pile[0].cardId), [pile[0]])
})

test('결사 항쟁은 전용 칸이 겹치면 하나만 선택하고 자유 배치보다 먼저 소환한다', () => {
  const state = scenario('emp-desperate-resistance')
  const cards = ['emp-guard', 'principia-engineer-heart-neon', 'principia-engineer-heart-neon', 'emp-guard']
    .map(cardId => ({ cardId, instanceId: state.nextInstanceId++ }))
  const [guard, first, second, other] = cards.map(card => card.instanceId)
  state.players[0].graveyard = cards

  assert.equal(decision(state, [first, second]).confirmed, undefined)
  assert.ok(decision(state, [guard, other]).confirmed)
  const choices = decision(state, [guard, second]).confirmed
  const pending = applyBattleAction(state, 0, decision(state, [], choices).complete)
  assert.equal(pending.players[0].board[0].instanceId, second)
  assert.equal(pending.pendingSummon.entry.instanceId, guard)
  const next = place(pending, 1)
  assert.equal(next.players[0].board[1].instanceId, guard)
  assert.equal(next.pendingSummon, null)
})

test('공방의 복수 선택은 패와 유폐 공간에서도 개별 사본과 선택 수 제한을 구분한다', () => {
  for (const [zone, target] of [['hand', 'chosenFriendlyHandCard'], ['exile', 'chosenFriendlyExileCard']]) {
    const state = customBattle({ type: 'moveCard', target, to: 'graveyard', allowExileRecovery: true, selection: { min: 2, max: 2 } })
    const player = state.players[0]
    const cards = Array.from({ length: 3 }, () => ({ instanceId: state.nextInstanceId++, cardId: 'emp-guard' }))
    player[zone].push(cards[0])
    assert.deepEqual(plays(state).filter(action => action.type === 'cast'), [])
    player[zone].push(...cards.slice(1))

    const ids = cards.map(card => card.instanceId)
    assert.equal(decision(state, [ids[0]]).confirmed, undefined)
    assert.equal(decision(state, ids).confirmed, undefined)
    const batch = decision(state, ids.slice(1))
    assert.equal(batch.options[0].unavailable, true)
    assert.equal(batch.options[0].direct, zone === 'hand')
    const next = applyBattleAction(state, 0, decision(state, [], batch.confirmed).complete)

    assert.deepEqual(next.players[0][zone], [cards[0]])
    assert.deepEqual(next.players[0].graveyard.slice(-2), cards.slice(1))
  }
})

test('대형 무덤 선택은 모든 조합을 펼치지 않고 첫 수와 마지막 수를 조회한다', () => {
  const state = customBattle({ type: 'moveCard', target: 'chosenFriendlyGraveyardUnit', to: 'deck', selection: { min: 1 } })
  state.players[0].graveyard = Array.from({ length: 60 }, () => ({ instanceId: state.nextInstanceId++, cardId: 'emp-guard' }))
  const group = [...battleActionGroups(state, 0)].find(group => group.actions[0]?.type === 'cast')
  const size = actionGroupSize(group)
  assert.equal(size, 2n ** 60n - 1n)

  for (const index of [0n, size / 2n, size - 1n]) {
    const action = actionAt(group, index)
    assert.equal(actionIndex(group, action), index)
  }
})

test('복수 선택은 지원하는 지정 대상과 유효한 수량만 허용한다', () => {
  const base = { type: 'sacrificeUnit', trigger: 'onPlay', target: 'chosenFriendlyUnit', selection: { min: 1 } }
  const valid = changes => validDefinitionEffects([{ ...base, ...changes }], 'effects')
  assert.ok(valid({}))
  assert.ok(valid({ selection: { min: 0 } }))
  for (const selection of [null, {}, { min: -1 }, { min: 0, max: 0 }, { min: 3, max: 2 }, { min: 1, max: 1.5 }, { min: 1, extra: 2 }]) {
    assert.equal(valid({ selection }), false)
  }
  assert.equal(valid({ target: 'allOtherFriendlyUnits' }), false)
  assert.equal(valid({ type: 'redirectAttack', target: 'chosenOtherFriendlyUnit' }), false)
})
