import test from 'node:test'
import assert from 'node:assert/strict'
import { scenario, addUnit } from '../helpers/scenario.mjs'
import { applyBattleAction } from '../../src/game/battle/index.ts'
import { MAX_PER_SOURCE, policyActions, groupIndices } from '../../scripts/ai-training/policy/actions.ts'
import { ENTRY_VERSION, OUTCOME_VERSION, encodeCandidates, policyColumns } from '../../scripts/ai-training/policy/features.ts'
import { selectionCount } from '../../scripts/ai-training/policy/selectionCounts.ts'
import { alternatives } from '../../scripts/ai-training/selfplay/turn.ts'

function pile(state, ids, zone = 'hand') {
  for (const cardId of ids) state.players[0][zone].push({ instanceId: state.nextInstanceId++, cardId })
}

function choices(state) {
  const player = state.players[0]
  const source = player.hand[0].instanceId
  const { candidates } = policyActions(state, 0)

  return candidates.filter(c => c.action.instanceId === source)
}

function features(state, count) {
  const selected = choices(state).find(c => selectionCount(c) === count)
  assert.ok(selected)
  const input = encodeCandidates(state, 0, [selected])
  const previous = encodeCandidates(state, 0, [selected], ENTRY_VERSION)

  assert.equal(previous.length, 180)
  assert.deepEqual(input.slice(0, previous.length), previous)
  assert.deepEqual(encodeCandidates(state, 0, [selected], OUTCOME_VERSION), input)

  return { action: selected.action, ...Object.fromEntries(policyColumns(OUTCOME_VERSION).map((key, i) => [key, input[i]])) }
}

test('거짓된 신의 남은 마나 소모와 실제 선택 장수에 따른 키워드 수를 분리한다', () => {
  const state = scenario('cult-false-god')
  state.players[0].mana = 7
  pile(state, ['cult-fanatic', 'cult-fanatic'])
  const before = structuredClone(state)
  for (const count of [0, 1, 2]) {
    const row = features(state, count)
    const after = applyBattleAction(state, 0, row.action).players[0]
    assert.equal(row.manaAfterEffects, after.mana)
    assert.equal(after.mana, 0)
    assert.equal(row.spentMana, 5)
    assert.equal(row.discarded, count)
    assert.equal(row.randomTags, count)
    assert.equal(row.chosenAttackBuff, 5)
    if (count) assert.equal(row.tagPoolSize, 11)
  }
  assert.deepEqual(state, before)
})

test('연소는 마나 상한과 버린 카드별 소환, 회수, 생성, 강화 보상을 구분한다', () => {
  const state = scenario('krapadila-flame-awakening')
  state.players[0].mana = 8
  addUnit(state, 0, 'emp-recruit')
  pile(state, ['cult-aspiring-martyr', 'cult-special-offering', 'cult-shaman-yugram', 'cult-zealous-evangelist'])
  const row = features(state, 4)
  const pending = applyBattleAction(state, 0, row.action)
  assert.ok(pending.pendingSummon)
  const after = applyBattleAction(pending, 0, { type: 'place-summon', slot: 1 })
  assert.equal(row.manaAfterEffects, after.players[0].mana)
  assert.equal(row.manaAfterEffects, 10)
  assert.equal(row['discard.return'], 1)
  assert.equal(row['discard.summon'], 1)
  assert.equal(row['discard.create'], 2)
  assert.equal(row['discard.buffAttack'], 1)
  assert.equal(row['discard.totalHealth'], 2)
  assert.equal(row['expiry.summon'], 0)
})

test('부활 연극은 턴 종료 보상과 즉시 보상을 분리하며 광란의 축제는 손의 빈자리까지만 센다', () => {
  const state = scenario('cult-staged-resurrection')
  pile(state, ['cult-aspiring-martyr', 'cult-special-offering', 'cult-shaman-yugram'], 'graveyard')
  const row = features(state, 3)
  assert.equal(row.temporaryGains, 3)
  assert.equal(row['discard.summon'], 0)
  assert.equal(row['expiry.summon'], 1)
  assert.equal(row['expiry.buffHealth'], 1)
  assert.equal(row['expiry.return'], 1)
  const festival = scenario('cult-frenzied-festival')
  assert.equal(features(festival).temporaryGains, 3)
  pile(festival, Array(9).fill('cult-fanatic'))
  assert.equal(features(festival).temporaryGains, 1)
})

test('복수 선택은 48개 안에서 배치와 선택 수를 다양화하고 기록된 정답에 의존하지 않는다', () => {
  const state = scenario('cult-false-god')
  pile(state, Array(9).fill('cult-fanatic'))
  state.players[0].hand.slice(1).forEach((c, i) => { c.statModifiers = [{ attack: i, health: 0 }] })
  const samples = choices(state)
  assert.equal(samples.length, MAX_PER_SOURCE)
  assert.equal(new Set(samples.map(c => JSON.stringify(c.action))).size, MAX_PER_SOURCE)
  assert.deepEqual(new Set(samples.map(selectionCount)), new Set(Array.from({ length: 10 }, (_, i) => i)))
  for (const slot of state.players[0].board.keys()) {
    const same = samples.filter(c => c.action.slot === slot)
    assert.equal(new Set(same.map(selectionCount)).size, 8)
  }
  for (const { action } of samples) {
    const { candidates, selected } = policyActions(state, 0, action)
    assert.deepEqual(candidates[selected].action, action)
  }
  const old = policyActions(state, 0, undefined, false, ENTRY_VERSION)
  const prev = policyActions(state, 0, undefined, false, OUTCOME_VERSION)
  assert.deepEqual(old, prev)
})

test('후속 비교는 정책 1순위를 유지하고 같은 배치의 다른 선택 수를 포함한다', () => {
  const state = scenario('cult-false-god')
  pile(state, ['emp-recruit', 'emp-guard', 'cult-fanatic'])
  const { candidates } = policyActions(state, 0)
  const groups = groupIndices(candidates)
  const scores = candidates.map(c => selectionCount(c) === undefined ? 1 : 0)
  const picks = alternatives(scores, groups, 4, { randomState: 44 }, undefined, candidates)
  assert.equal(picks[0], scores.indexOf(1))
  assert.equal(new Set(picks).size, 4)
  const [first, second] = picks.map(i => candidates[i]).filter(c => selectionCount(c) !== undefined)
  assert.equal(first.action.slot, second.action.slot)
  assert.notEqual(selectionCount(first), selectionCount(second))
})
