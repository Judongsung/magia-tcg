import assert from 'node:assert/strict'
import test from 'node:test'
import { CREATED_CARD_SOURCE, EFFECT, EFFECT_TARGET, TRIGGER, CARD_ZONE } from '../../src/constants/cards/effects.ts'
import { CARD_TYPES } from '../../src/constants/cards/definition.ts'
import { BATTLE_RULES } from '../../src/constants/battle/rules.ts'
import { DEVELOPMENT_UPDATE } from '../../src/constants/development.ts'
import { parseCatalogSource } from '../../src/data/developmentCatalog.ts'
import { cardsById, registerBattleTestCard } from '../../src/data/cards/index.ts'
import { createCardDraft, draftCardDefinition } from '../../src/data/workshop/cardDraft.ts'
import { EFFECT_SPECS } from '../../src/data/workshop/effects/effectSpecs.ts'
import { newRule, searchCardReferences, searchCardSelection } from '../../src/data/workshop/effects/effectDraft.ts'
import { validDraftEffects } from '../../src/data/workshop/effects/effectValidation.ts'
import { draftPreview } from '../../src/data/workshop/effects/effectCopy.ts'
import { getGameText } from '../../src/locales/index.ts'
import { createTestBattle, TEST_BATTLE_DECKS } from '../../src/game/battle/setup/testBattle.ts'
import { applyBattleAction, legalBattleActions } from '../../src/game/battle/index.ts'
import { placeUnit } from '../../src/game/battle/board/board.ts'
import { collectDeaths } from '../../src/game/battle/combat/deaths.ts'
import { runEffects } from '../../src/game/battle/resolution/runEffects.ts'

test('공방과 개발자 도구는 전장에 존재하는 칸 번호만 허용한다', () => {
  const last = BATTLE_RULES.BOARD_SLOTS
  const card = cardsById.get('emp-recruit')
  const valid = fields => Boolean(parseCatalogSource(DEVELOPMENT_UPDATE.CARD, { ...card, ...fields }, { name: 'test', text: '' }))

  assert.equal(EFFECT_SPECS[EFFECT.EFFECT_AT_SLOT].maxCount, last)
  for (const slot of [1, last, 0, last + 1, 1.5, '1']) {
    const expected = slot === 1 || slot === last
    const rule = { ...newRule(EFFECT.EFFECT_AT_SLOT), slot }

    assert.equal(validDraftEffects([{ id: 'position', rule }], CARD_TYPES.UNIT), expected)
    assert.equal(valid({ effects: [rule] }), expected)
    assert.equal(valid({ designatedSlot: slot }), expected)
    assert.equal(valid({ positionBonuses: [{ slot, attack: 1 }] }), expected)
  }
})

test('등록된 모든 효과를 개별 제작하고 조건·템플릿·기본 실행을 검증한다', () => {
  const text = getGameText()

  assert.deepEqual(Object.keys(EFFECT_SPECS).sort(), Object.values(EFFECT).sort())
  for (const type of Object.values(EFFECT)) {
    const rule = newRule(type)
    const draft = { ...createCardDraft(), attack: 1, abilities: [{ kind: 'triggered', id: type, rule }] }
    const definition = draftCardDefinition(draft)
    const preview = draftPreview(draft, text)

    assert.ok(validDraftEffects(draft.abilities, draft.type), type)
    assert.ok(preview.valid && preview.copy.text && text.workshopEffects.names[type], type)
    for (const target of EFFECT_SPECS[type].targets) assert.ok(text.workshopEffects.targets[target], target)
    const release = registerBattleTestCard(definition)

    try {
      let state = createTestBattle(TEST_BATTLE_DECKS)
      const instanceId = state.nextInstanceId++
      const searchTarget = type === EFFECT.SEARCH_CARD ? state.nextInstanceId++ : undefined

      if (searchTarget !== undefined) state.players[0].deck.push({ cardId: rule.cardId, instanceId: searchTarget })

      state.players[0].hand.push({ cardId: draft.id, instanceId })
      const play = legalBattleActions(state, 0).find(action => action.instanceId === instanceId)

      assert.ok(play, `No legal play for workshop effect ${type}`)
      state = applyBattleAction(state, 0, play)
      for (let i = 0; i < 15 && (state.pendingChoice || state.pendingSummon); i++) {
        const owner = state.pendingChoice?.owner ?? state.pendingSummon.controller
        const [next] = legalBattleActions(state, owner)

        assert.ok(next, type)
        state = applyBattleAction(state, owner, next)
      }
      assert.ok(!state.pendingChoice && !state.pendingSummon, type)
      if (searchTarget !== undefined) assert.ok(state.players[0].hand.some(card => card.instanceId === searchTarget), type)
      if (rule.trigger === TRIGGER.ATTACKING) {
        const unit = state.players[0].board.find(unit => unit?.instanceId === instanceId)
        assert.ok(unit, type)
        unit.summonedTurn = state.turn - 1

        const attack = legalBattleActions(state, 0).find(action => action.type === 'attack' && action.attackerId === instanceId)
        assert.ok(attack, type)

        const result = applyBattleAction(state, 0, attack)
        assert.equal(result.history.findLast(entry => entry.kind === 'attack').attackPower, unit.attack + rule.amount)
      }
    } finally {
      release()
    }
  }
})

test('카드 찾기 편집은 지정 카드 목록과 탐색 순서를 보존하고 대상 이름을 설명에 표시한다', () => {
  const official = cardsById.get('association-executive-call').effects[0]
  const invitation = cardsById.get('bloodline-invitation').effects[0]
  const selected = searchCardReferences(official)
  const rule = { ...invitation, ...searchCardSelection(selected), fromZones: [CARD_ZONE.GRAVEYARD, CARD_ZONE.DECK] }
  const draft = { ...createCardDraft(), type: CARD_TYPES.SPELL, abilities: [{ kind: 'triggered', id: 'search', rule }] }
  const preview = draftPreview(draft, getGameText())

  assert.deepEqual(selected, ['association-sigmund', 'association-arakin'])
  assert.deepEqual(searchCardReferences(invitation), ['bloodline-natalia'])
  assert.deepEqual(searchCardSelection(selected.slice(1)), { cardId: 'association-arakin', cardIds: undefined })
  assert.deepEqual(searchCardSelection([]), { cardId: undefined, cardIds: undefined })
  assert.equal(rule.cardId, undefined)
  assert.deepEqual(draftCardDefinition(draft).effects[0].cardIds, selected)
  assert.deepEqual(draftCardDefinition(draft).effects[0].fromZones, [CARD_ZONE.GRAVEYARD, CARD_ZONE.DECK])
  assert.ok(preview.valid)
  assert.match(preview.copy.text, /무덤 또는 덱.*‘협회장 지그문트’ 또는 ‘아라킨 린스테드’/)
  assert.equal(validDraftEffects([{ id: 'missing', rule: { ...rule, cardIds: ['missing-card'] } }], draft.type), false)
})

test('보정한 복사본은 대상 카드 지정 없이 편집할 수 있고 설정한 비용과 섞기를 설명한다', () => {
  const rule = { ...newRule(EFFECT.CREATE_ADJUSTED_CARD, TRIGGER.ENTER), cardSource: CREATED_CARD_SOURCE.SELF, cardId: undefined,
    zone: CARD_ZONE.DECK, shuffle: true, costReduction: 1, minimumCost: 1 }
  const draft = { ...createCardDraft(), abilities: [{ kind: 'triggered', id: 'adjusted-copy', rule }] }
  const preview = draftPreview(draft, getGameText())

  assert.equal(rule.cardId, undefined)
  assert.ok(preview.valid)
  assert.match(preview.copy.text, /생성된 카드의 비용이 1 감소한다\. 최소 1\. 덱을 섞는다\./)
})

test('제작 카드로 무대 뒤의 대역의 사망 유폐와 같은 시드의 손패 할인 결과를 재현한다', () => {
  const original = cardsById.get('hanna-backstage-double')
  const rule = newRule(EFFECT.REDUCE_RANDOM_HAND_COST, TRIGGER.EXILE)
  const draft = { ...createCardDraft(), attack: 1, health: 3, abilities: [{ kind: 'triggered', id: 'discount', rule }, { id: 'death', kind: 'replacement', destination: CARD_ZONE.EXILE }] }
  const custom = draftCardDefinition(draft)
  const release = registerBattleTestCard(custom)

  function resolve(cardId, empty) {
    const state = createTestBattle(TEST_BATTLE_DECKS)
    const player = state.players[0]
    const entry = { instanceId: state.nextInstanceId++, cardId }

    player.hand = empty ? [] : Array.from({ length: 4 }, () => ({ instanceId: state.nextInstanceId++, cardId: original.id }))
    placeUnit(state, 0, 0, entry)
    player.board[0].health = 0
    collectDeaths(state)
    runEffects(state)
    assert.ok(player.exile.some(card => card.instanceId === entry.instanceId))

    return player.hand.map(card => card.costAdjustment ?? 0)
  }

  try {
    const expected = resolve(original.id, false)

    assert.equal(custom.deathReplacement, CARD_ZONE.EXILE)
    assert.equal(expected.filter(value => value === -1).length, 1)
    assert.deepEqual(resolve(custom.id, false), expected)
    assert.deepEqual(resolve(custom.id, true), [])
  } finally {
    release()
  }
})

test('손패 카드를 직접 선택해 선택한 사본의 비용만 줄인다', () => {
  const rule = { ...newRule(EFFECT.REDUCE_RANDOM_HAND_COST), target: EFFECT_TARGET.CHOSEN_HAND_CARD, targetKey: 'hand' }
  const draft = { ...createCardDraft(), type: CARD_TYPES.SPELL, abilities: [{ kind: 'triggered', id: 'discount', rule }] }
  const release = registerBattleTestCard(draftCardDefinition(draft))

  try {
    const state = createTestBattle(TEST_BATTLE_DECKS)
    const source = { cardId: draft.id, instanceId: state.nextInstanceId++ }
    const other = () => ({ cardId: 'hanna-backstage-double', instanceId: state.nextInstanceId++ })
    const first = other()
    const second = other()

    state.players[0].hand = [source, first, second]
    const plays = legalBattleActions(state, 0).filter(action => action.instanceId === source.instanceId)
    assert.deepEqual(plays.map(action => action.choices.hand), [first.instanceId, second.instanceId])
    const result = applyBattleAction(state, 0, plays[1])

    assert.deepEqual(result.players[0].hand.map(entry => entry.costAdjustment ?? 0), [0, -1])
  } finally {
    release()
  }
})
