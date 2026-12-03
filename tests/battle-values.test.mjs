import { applyBattleAction, previewBattleAction } from '../src/game/battle/index.ts'
import { applyStatus } from '../src/game/battle/effects/applyStatus.ts'
import { cardsById } from '../src/data/cards/index.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { BATTLE_VALUE as V } from '../src/constants/battle/values.ts'
import { registerBattleTestCard } from '../src/data/cards/index.ts'
import { placeUnit } from '../src/game/battle/board/board.ts'
import { leaveBoard } from '../src/game/battle/board/zones.ts'
import { applyStatBuff, refreshAuras } from '../src/game/battle/board/auras.ts'
import { dealDamage } from '../src/game/battle/combat/damage.ts'
import { createBattleSample, SAMPLE_DECKS } from '../src/samples/battle.ts'

function summon(state, owner, slot, cardId) {
  placeUnit(state, owner, slot, { cardId, instanceId: state.nextInstanceId++ })

  return state.players[owner].board[slot]
}

test('전장 체력 보정은 받은 피해를 유지하고 강화량 보정은 적용한 만큼 남는다', () => {
  const state = createBattleSample(SAMPLE_DECKS)
  const modifiers = [V.UNIT_HEALTH, V.BUFF_ATTACK].map(value => ({ value, side: 'friendly', amount: 2 }))
  const release = registerBattleTestCard({ id: 'test-stat-source', type: 'unit', cost: 1, attack: 1,
    health: 4, effects: [], tags: [], faction: 'neutral', valueModifiers: modifiers })

  try {
    summon(state, 0, 0, 'test-stat-source')
    const unit = summon(state, 0, 5, 'suwume-poison-vessel')
    refreshAuras(state)
    refreshAuras(state)
    assert.equal(unit.maxHealth, 5)
    unit.health -= 2
    applyStatBuff(state, 0, unit, 1, 0)
    applyStatBuff(state, 0, unit, 0, 1)
    assert.equal(unit.attack, 6)
    const source = leaveBoard(state, 0, 0)
    refreshAuras(state)
    assert.deepEqual([unit.attack, unit.health, unit.maxHealth], [6, 2, 4])
    placeUnit(state, 0, 0, source)
    refreshAuras(state)
    assert.deepEqual([unit.health, unit.maxHealth], [4, 6])
  } finally {
    release()
  }
})

test('효과 피해 보정은 연결 분배 전 한 번만 적용되고 일반 공격에는 적용되지 않는다', () => {
  const state = createBattleSample(SAMPLE_DECKS)
  const a = summon(state, 1, 0, 'suwume-poison-vessel')
  const b = summon(state, 1, 5, 'suwume-poison-vessel')
  a.links = [b.instanceId]
  b.links = [a.instanceId]
  state.valueModifiers = [{ owner: 0, modifier: { value: V.EFFECT_DAMAGE, side: 'friendly', amount: 1 } }]
  const source = state.players[0].board[2].instanceId

  dealDamage(state, 0, source, a.instanceId, 1)
  assert.deepEqual([a.health, b.health], [2, 2])
  dealDamage(state, 0, source, a.instanceId, 1, 'combat')
  assert.equal(a.health + b.health, 3)
})

test('계시는 사용한 전투에만 누적되며 양측의 기본 중독만 바꾼다', () => {
  let state = createBattleSample(SAMPLE_DECKS)
  const vessel = cardsById.get('suwume-poison-vessel')
  const source = summon(state, 0, 0, vessel.id)
  const cardId = 'suwume-divine-revelation'

  source.statuses = { poison: { stacks: 3, applier: 0, sourceId: source.instanceId, duration: null } }
  for (const owner of [0, 1]) {
    state.active = owner
    state.players[owner].mana = 6
    const instanceId = state.nextInstanceId++
    state.players[owner].hand.push({ cardId, instanceId })
    const action = { type: 'cast', instanceId }
    const preview = previewBattleAction(state, owner, state.randomState, action)
    const next = applyBattleAction(state, owner, action)

    assert.deepEqual(preview, next)
    assert.equal(state.valueModifiers?.length ?? 0, owner)
    state = next
  }
  assert.equal(state.players[0].board[0].statuses.poison.stacks, 3)
  for (const owner of [0, 1]) {
    const unit = state.players[owner].board[2]
    delete unit.statuses?.poison
    const context = { state, owner, source: unit, effect: vessel.effects[0], choices: {}, path: '', targetIds: [unit.instanceId] }
    applyStatus.apply(context)
    assert.equal(unit.statuses.poison.stacks, 3)
    applyStatus.apply({ ...context, effect: cardsById.get('suwume-burst').effects[0] })
    assert.equal(unit.statuses.explosivePoison.stacks, 1)
    assert.equal(unit.statuses.poison.stacks, 3)
  }
})
