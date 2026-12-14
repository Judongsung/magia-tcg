import assert from 'node:assert/strict'
import test from 'node:test'
import { applyStatBuff, refreshAuras } from '../../src/game/battle/board/auras.ts'
import { placeUnit } from '../../src/game/battle/board/board.ts'
import { leaveBoard } from '../../src/game/battle/board/zones.ts'
import { getStatModifiers } from '../../src/game/battle/board/statBreakdown.ts'
import { effectSource } from '../../src/game/battle/board/statModifiers.ts'
import { collectDeaths } from '../../src/game/battle/combat/deaths.ts'
import { statValue } from '../../src/game/battle/resolution/conditions.ts'
import { statModifierGroups } from '../../src/ui/battle/board/statModifierGroups.ts'
import { scenario, addUnit } from '../helpers/scenario.mjs'
import { play, pass } from '../helpers/actions.mjs'

test('같은 출처의 보정도 개별 유지하고 같은 수치와 남은 기간만 묶어 표시한다', () => {
  const spell = { id: 'test-buff', type: 'spell', cost: 1, tags: [], effects: [
    { trigger: 'onPlay', type: 'buff', target: 'allFriendlyUnits', attack: 2, health: 2 },
    { trigger: 'onPlay', type: 'buff', target: 'allFriendlyUnits', attack: -1, duration: 1 },
  ] }
  const state = scenario(spell.id, undefined, [spell])
  const player = state.players[0]
  const first = player.hand[0]
  const second = { cardId: spell.id, instanceId: state.nextInstanceId++ }
  player.hand.push(second)
  const guard = addUnit(state, 0, 'emp-guard')
  guard.health--
  const next = play(play(state))
  const unit = next.players[0].board[0]
  applyStatBuff(next, 0, unit, 3, 3, undefined, effectSource(0, first, 'effects/0'))
  applyStatBuff(next, 0, unit, -1, 0, 2, effectSource(0, second, 'effects/1'))
  refreshAuras(next)
  const before = structuredClone(next)
  const mods = getStatModifiers(next, unit, 0)

  assert.deepEqual(next, before)
  assert.equal(mods.length, 6)
  assert.deepEqual(mods.slice(0, 4).map(m => m.source.instanceId), [first, first, second, second].map(c => c.instanceId))
  assert.deepEqual(mods.slice(0, 2).map(m => m.source.effectPath), ['effects/0', 'effects/1'])
  const groups = statModifierGroups(mods)
  assert.equal(groups.length, 1)
  assert.deepEqual(groups[0].lines.map(l => [l.attack, l.health, l.remainingTurns, l.count]), [
    [2, 2, undefined, 2], [-1, 0, 1, 2], [3, 3, undefined, 1], [-1, 0, 2, 1],
  ])
  assert.deepEqual([unit.attack, unit.health, unit.maxHealth], [6, 10, 11])
  const after = pass(next)
  const remaining = after.players[0].board[0]
  assert.equal(remaining.attack, 8)
  assert.equal(remaining.statModifiers.length, 4)
  assert.equal(remaining.statModifiers.at(-1).remainingTurns, 1)
  remaining.statModifiers.splice(0, 1)
  refreshAuras(after)
  refreshAuras(after)
  assert.deepEqual([remaining.attack, remaining.health, remaining.maxHealth], [6, 8, 9])
  assert.equal(unit.statModifiers.length, 6)
})

test('전장 오라와 장비의 출처는 실제 활성 상태를 따르며 갱신할 때 중복되지 않는다', () => {
  const state = scenario('cult-devotee-contract')
  const player = state.players[0]
  player.mana = 5
  placeUnit(state, 0, 0, { cardId: 'emp-guard', instanceId: state.nextInstanceId++ })
  addUnit(state, 0, 'emp-royal-guard-captain')
  addUnit(state, 0, 'emp-royal-guard-captain')
  addUnit(state, 0, 'emp-pyeonggang')
  const next = play(state)
  const guard = next.players[0].board[0]
  const groups = () => statModifierGroups(getStatModifiers(next, guard, 0))
  const lines = id => groups().find(g => g.cardId === id)?.lines

  assert.equal(lines('cult-devotee-contract')[0].attack, 4)
  assert.equal(lines('emp-pyeonggang')[0].attack, 3)
  assert.equal(lines('emp-royal-guard-captain')[0].count, 2)
  leaveBoard(next, 0, 1)
  refreshAuras(next)
  assert.equal(lines('emp-royal-guard-captain')[0].count, 1)
  assert.equal(guard.attack, 10)
  assert.equal(guard.statModifiers, undefined)
})

test('비공개 대상과 출처를 상대에게 노출하지 않고 공개 시 현재 정보를 표시한다', () => {
  const state = scenario('emp-recruit')
  const hidden = addUnit(state, 1, 'principia-guardian-heracles')
  const other = addUnit(state, 0, 'emp-guard')
  hidden.concealedCost = 6
  const source = effectSource(1, hidden, 'effects/0')
  applyStatBuff(state, 1, other, -1, 0, undefined, source)
  applyStatBuff(state, 1, hidden, 1, 1, undefined, source)

  assert.deepEqual(getStatModifiers(state, hidden, 0), [])
  assert.equal(getStatModifiers(state, other, 0)[0].source, undefined)
  assert.equal(getStatModifiers(state, other, 1)[0].source.cardId, hidden.cardId)
  delete hidden.concealedCost
  assert.equal(getStatModifiers(state, other, 0)[0].source.cardId, hidden.cardId)
})

test('패 강화는 소환 후에도 출처가 남고 전장을 떠날 때 사라진다', () => {
  const state = scenario('emp-martial-training')
  const entry = { cardId: 'emp-guard', instanceId: state.nextInstanceId++ }
  state.players[0].deck = [entry]
  const next = play(play(state))
  const guard = next.players[0].board[0]
  assert.equal(guard.attack, 3)
  assert.equal(getStatModifiers(next, guard, 0)[0].source.cardId, 'emp-martial-training')
  assert.equal(leaveBoard(next, 0, 0).statModifiers, undefined)
})

test('중장기갑 비축은 사본별로 기록하고 기계에 한 번씩 적용한다', () => {
  const state = scenario('emp-recruit')
  const player = state.players[0]
  for (let i = 0; i < 2; i++) addUnit(state, 0, 'principia-advance-armor-carrier').health = 0
  collectDeaths(state)
  assert.equal(statValue(player, 'heavyMachineArmorReserve'), 4)
  placeUnit(state, 0, 0, { cardId: 'principia-apex-colossus', instanceId: state.nextInstanceId++ })
  const unit = player.board[0]
  assert.equal(unit.maxHealth, 13)
  assert.equal(statValue(player, 'heavyMachineArmorReserve'), 0)
  assert.equal(statModifierGroups(getStatModifiers(state, unit, 0))[0].lines[0].count, 2)
})
