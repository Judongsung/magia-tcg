import assert from 'node:assert/strict'
import test from 'node:test'
import { CARD_TYPES } from '../../src/constants/cards/definition.ts'
import { EFFECT, EFFECT_TARGET, TRIGGER } from '../../src/constants/cards/effects.ts'
import { placeUnit } from '../../src/game/battle/board/board.ts'
import { cardsById, registerBattleTestCard } from '../../src/data/cards/index.ts'
import { createCardDraft, draftCardDefinition } from '../../src/data/workshop/cardDraft.ts'
import { draftPreview } from '../../src/data/workshop/effects/effectCopy.ts'
import { EFFECT_SPECS, WORKSHOP_STATS } from '../../src/data/workshop/effects/effectSpecs.ts'
import { newCondition, newRule } from '../../src/data/workshop/effects/effectDraft.ts'
import { validDraftEffects } from '../../src/data/workshop/effects/effectValidation.ts'
import { applyBattleAction, legalBattleActions } from '../../src/game/battle/index.ts'
import { getEffectHandler } from '../../src/game/battle/effects/registry.ts'
import { getGameText } from '../../src/locales/index.ts'
import { createTestBattle, TEST_BATTLE_DECKS } from '../../src/game/battle/setup/testBattle.ts'
import { effectiveCardCost } from '../../src/game/battle/cards/cardCost.ts'
import { collectDeaths } from '../../src/game/battle/combat/deaths.ts'
import { statLabel } from '../../src/locales/battleText.ts'

test('내 주문 사용 시 전장에 있던 아군 하수인마다 무작위 적에게 피해를 준다', () => {
  const reaction = { ...newRule(EFFECT.DAMAGE, TRIGGER.FRIENDLY_SPELL_PLAYED), target: EFFECT_TARGET.RANDOM_ENEMY, amount: 2 }
  const draft = { ...createCardDraft(), abilities: [{ kind: 'triggered', id: 'reaction', rule: reaction }] }
  const heal = { ...newRule(EFFECT.HEAL), target: EFFECT_TARGET.ENEMY_HERO, amount: 1 }
  const spell = { ...createCardDraft(), type: CARD_TYPES.SPELL, abilities: [{ kind: 'triggered', id: 'cast', rule: heal }] }
  const unregisterUnit = registerBattleTestCard(draftCardDefinition(draft))
  const unregisterSpell = registerBattleTestCard(draftCardDefinition(spell))

  function play(state, cardId) {
    const entry = { cardId, instanceId: state.nextInstanceId++ }

    state.players[0].hand.push(entry)
    const action = legalBattleActions(state, 0).find(candidate => candidate.instanceId === entry.instanceId)

    return applyBattleAction(state, 0, action)
  }

  try {
    assert.ok(validDraftEffects(draft.abilities, draft.type))
    assert.match(draftPreview(draft, getGameText()).copy.text, /주문을 사용할 때마다.*무작위 적.*2/)
    const initial = createTestBattle(TEST_BATTLE_DECKS)

    for (const player of initial.players) player.board.fill(null)
    initial.players[1].health = initial.players[1].maxHealth
    let state = play(initial, draft.id)
    state = play(state, draft.id)
    const maxHealth = state.players[1].maxHealth

    assert.equal(state.players[1].health, maxHealth)
    state = play(state, spell.id)
    assert.equal(state.players[1].health, maxHealth - 3)
    state = play(state, spell.id)
    assert.equal(state.players[1].health, maxHealth - 6)

    const enemy = state.players[1]
    const listener = state.players[0].board.find(Boolean)
    placeUnit(state, 1, 0, { instanceId: state.nextInstanceId++, cardId: draft.id })
    enemy.board[0].health = enemy.board[0].maxHealth = 20
    listener.health = 0
    collectDeaths(state)
    const friendlyHealth = state.players[0].health
    const total = enemy.board[0].health + enemy.health
    const next = play(structuredClone(state), spell.id)

    assert.equal(next.players[1].board[0].health + next.players[1].health, total - 1)
    assert.deepEqual(next, play(structuredClone(state), spell.id))
    assert.equal(next.players[0].health, friendlyHealth)
    assert.equal(next.players[0].board.find(Boolean).health, draft.health)
    next.players[0].board.find(Boolean).health = 0
    collectDeaths(next)
    const withoutListener = play(next, spell.id)

    assert.equal(withoutListener.players[1].health, next.players[1].health + 1)
  } finally {
    unregisterSpell()
    unregisterUnit()
  }
})

test('지속 능력을 여러 개 조합하면 진영별 비용이 바뀌고 설명은 능력 목록 순서를 따른다', () => {
  const draft = { ...createCardDraft(), abilities: [
    { kind: 'continuous', id: 'raise', side: 'enemy', type: CARD_TYPES.SPELL, effect: 'costIncrease', amount: 2, template: '상대 +{amount}' },
    { kind: 'triggered', id: 'draw', rule: newRule(EFFECT.DRAW), template: '드로우 {amount}' },
    { kind: 'continuous', id: 'lower', side: 'friendly', type: CARD_TYPES.SPELL, effect: 'costDecrease', amount: 1, template: '아군 -{amount}' },
  ] }
  const definition = draftCardDefinition(draft)
  const release = registerBattleTestCard(definition)

  try {
    assert.equal(draftPreview(draft, getGameText()).copy.text, '상대 +2 드로우 1 아군 -1')
    const state = createTestBattle(TEST_BATTLE_DECKS)
    const spell = cardsById.get('association-field-order')
    const entry = { cardId: spell.id, instanceId: 0 }
    const source = { cardId: draft.id, instanceId: state.nextInstanceId++ }
    const base = [0, 1].map(side => effectiveCardCost(entry, spell, state, side))

    state.players[0].hand.push(source)
    const play = legalBattleActions(state, 0).find(action => action.instanceId === source.instanceId)
    const result = applyBattleAction(state, 0, play)

    assert.equal(effectiveCardCost(entry, spell, result, 0), base[0] - 1)
    assert.equal(effectiveCardCost(entry, spell, result, 1), base[1] + 2)
  } finally {
    release()
  }
})

test('현장 진압 명령의 두 조건은 같은 대상에게 2 또는 4 피해만 준다', () => {
  const original = cardsById.get('association-field-order')
  const draft = { ...createCardDraft(), type: CARD_TYPES.SPELL, abilities: original.effects.map((rule, i) => ({ kind: 'triggered', id: String(i), rule })) }
  const definition = draftCardDefinition(draft)
  const text = getGameText()
  const release = registerBattleTestCard(definition)

  try {
    for (const stat of WORKSHOP_STATS) assert.ok(statLabel(text, stat))
    assert.ok(validDraftEffects(draft.abilities, draft.type))
    assert.match(draftPreview(draft, text).copy.text, /적 하수인 파괴 수.*1 미만/)
    for (const [kills, damage] of [[0, 2], [1, 4], [3, 4]]) {
      const state = createTestBattle(TEST_BATTLE_DECKS)
      const target = state.players[1].board.find(Boolean)
      const entry = { cardId: draft.id, instanceId: state.nextInstanceId++ }

      target.health = target.maxHealth = 10
      target.tags = []
      state.players[0].stats.unitsDestroyed = kills
      state.players[0].hand.push(entry)
      const play = legalBattleActions(state, 0).find(action => action.instanceId === entry.instanceId && action.choices.fieldOrderTarget === target.instanceId)
      const result = applyBattleAction(state, 0, play)

      assert.equal(result.players[1].board.find(unit => unit?.instanceId === target.instanceId).health, 10 - damage)
    }
  } finally {
    release()
  }
})

test('제작한 미리암은 연구 메모를 생성하고 전장에 있는 동안만 아군 주문을 할인한다', () => {
  const original = cardsById.get('tower-miriam')
  const draft = { ...createCardDraft(), abilities: [{ kind: 'triggered', id: 'note', rule: original.effects[0] },
    { kind: 'continuous', id: 'aura', side: 'friendly', type: CARD_TYPES.SPELL, effect: 'costDecrease', amount: 1 }] }
  const definition = draftCardDefinition(draft)
  const release = registerBattleTestCard(definition)

  try {
    assert.deepEqual(definition.costModifiers, original.costModifiers)
    const state = createTestBattle(TEST_BATTLE_DECKS)
    const entry = { instanceId: state.nextInstanceId++, cardId: draft.id }
    const spell = cardsById.get('association-field-order')
    const cost = (board, side) => effectiveCardCost({ cardId: spell.id, instanceId: 0 }, spell, board, side)
    const initial = cost(state, 0)
    const notes = board => board.players[0].hand.filter(item => item.cardId === 'tower-research-note').length

    state.players[0].hand.push(entry)
    const play = legalBattleActions(state, 0).find(action => action.instanceId === entry.instanceId)
    const result = applyBattleAction(state, 0, play)

    assert.equal(notes(result), notes(state) + 1)
    assert.equal(cost(result, 0), initial - 1)
    assert.equal(cost(result, 1), cost(state, 1))
    result.players[0].board[play.slot].health = 0
    collectDeaths(result)
    assert.equal(cost(result, 0), initial)
  } finally {
    release()
  }
})

test('제작 조건의 설명은 현재 수치로 표시되며 저장 규칙에 섞이지 않는다', () => {
  const draft = createCardDraft()
  const condition = { ...newCondition(), min: 2, template: '하수인 {min}마리가 필요하다' }
  const effectCondition = { ...newCondition(), min: 4, template: '{side} 하수인 {min}마리 이상일 때' }
  const rule = { ...newRule(EFFECT.DAMAGE), conditions: [effectCondition] }
  const card = { ...draft, conditions: [condition], abilities: [{ kind: 'triggered', id: 'hit', rule }] }
  const preview = draftPreview(card, getGameText())
  const definition = draftCardDefinition(card)

  assert.equal(preview.valid, true)
  assert.match(preview.copy.text, /하수인 2마리가 필요하다/)
  assert.match(preview.copy.text, /아군 하수인 4마리 이상일 때/)
  assert.equal(definition.conditions[0].template, undefined)
  assert.equal(definition.effects[0].conditions[0].template, undefined)
  assert.equal(draftPreview({ ...card, conditions: [{ ...condition, template: '{unknown}' }] }, getGameText()).valid, false)
})

test('제작 효과의 순서가 설명과 실제 전투 결과에 함께 반영된다', () => {
  const text = getGameText()
  const damage = { kind: 'triggered', id: 'hit', rule: { ...newRule(EFFECT.DAMAGE), target: EFFECT_TARGET.ENEMY_HERO, amount: 3 }, template: '피해 {amount}.' }
  const heal = { kind: 'triggered', id: 'heal', rule: { ...newRule(EFFECT.HEAL), target: EFFECT_TARGET.ENEMY_HERO, amount: 2 }, template: '회복 {amount}.' }
  const draft = { ...createCardDraft(), type: CARD_TYPES.SPELL, effectText: '기존 {설명}' }

  for (const [rows, description, lost] of [
    [[damage, heal], '피해 3. 회복 2.', 1],
    [[heal, damage], '회복 2. 피해 3.', 3],
  ]) {
    const card = { ...draft, abilities: rows }
    const preview = draftPreview(card, text)
    const unregister = registerBattleTestCard(draftCardDefinition(card))

    try {
      assert.equal(preview.copy.text, '기존 {설명} ' + description)
      const state = createTestBattle(TEST_BATTLE_DECKS)
      const entry = { cardId: card.id, instanceId: state.nextInstanceId++ }
      const enemy = state.players[1]

      state.players[0].hand.push(entry)
      enemy.health = enemy.maxHealth
      const action = legalBattleActions(state, 0).find(item => item.instanceId === entry.instanceId)
      const result = applyBattleAction(state, 0, action)

      assert.equal(result.players[1].health, enemy.maxHealth - lost)
    } finally {
      unregister()
    }
    assert.equal(cardsById.has(card.id), false)
  }
})

test('편집 가능한 효과는 엔진에 등록되며 대상 공유와 조건을 보존한다', () => {
  const draft = createCardDraft()
  const rows = Object.keys(EFFECT_SPECS).map(type => ({ kind: 'triggered', id: type, rule: newRule(type) }))

  for (const row of rows) assert.ok(getEffectHandler(row.rule.type))
  assert.equal(validDraftEffects(rows, draft.type), true)
  assert.equal(draftPreview({ ...draft, abilities: rows }, getGameText()).valid, true)
  assert.equal(draftPreview({ ...draft, abilities: [{ ...rows[0], template: '{unknown}' }] }, getGameText()).valid, false)

  const first = newRule(EFFECT.DAMAGE)
  const second = { ...first, conditions: [newCondition()] }
  const card = draftCardDefinition({ ...draft, abilities: [{ kind: 'triggered', id: 'a', rule: first }, { kind: 'triggered', id: 'b', rule: second }] })
  const unregister = registerBattleTestCard(card)

  try {
    const state = createTestBattle(TEST_BATTLE_DECKS)
    const entry = { cardId: card.id, instanceId: state.nextInstanceId++ }

    state.players[0].hand.push(entry)
    const actions = legalBattleActions(state, 0).filter(action => action.instanceId === entry.instanceId)
    assert.ok(actions.length)
    for (const action of actions) assert.deepEqual(Object.keys(action.choices), [first.targetKey])
    const restricted = { ...card, conditions: [{ ...newCondition(), min: 99 }] }
    const other = createTestBattle(TEST_BATTLE_DECKS, [restricted])
    const restrictedEntry = { cardId: card.id, instanceId: other.nextInstanceId++ }

    other.players[0].hand.push(restrictedEntry)
    assert.equal(legalBattleActions(other, 0).some(action => action.instanceId === restrictedEntry.instanceId), false)
    assert.ok(legalBattleActions(state, 0).some(action => action.instanceId === entry.instanceId))
  } finally {
    unregister()
  }
})
