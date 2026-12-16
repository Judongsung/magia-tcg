import assert from 'node:assert/strict'
import test from 'node:test'
import { officialCards, officialCardsById } from '../../src/catalog/cards/index.ts'
import { validCatalogLinks } from '../../src/workshop/developmentCatalog.ts'
import { DEVELOPMENT_UPDATE } from '../../src/constants/development.ts'
import { copyOfficialCard } from '../../src/workshop/catalogAbilities.ts'
import { createCardDraft, draftCardDefinition, validCardAbilities, workshopCardReferences } from '../../src/workshop/cardDraft.ts'
import { draftPreview } from '../../src/workshop/effects/effectCopy.ts'
import { workshopReferenceText, workshopBattleLibrary } from '../../src/workshop/includedCards.ts'
import { parseWorkshopCard } from '../../src/workshop/parseCard.ts'
import { applyBattleAction, legalBattleActions } from '../../src/game/battle/index.ts'
import { battleCardView } from '../../src/locales/battleAbility.ts'
import { canBuildWith } from '../../src/game/decks/rules.ts'
import { getGameText } from '../../src/locales/index.ts'
import { addUnit, scenario } from '../helpers/scenario.mjs'

const text = getGameText()
const copy = id => copyOfficialCard(officialCardsById.get(id), text.cardTemplates[id])

test('소모전의 자체 비용 보정은 공방에서 통계와 배율을 변경하거나 제거할 수 있다', () => {
  const draft = copy('emp-war-of-attrition')
  delete draft.description
  const modifier = { stat: 'attacksThisTurn', multiplier: 2 }
  draft.traits.selfCostModifier = modifier

  const restored = parseWorkshopCard(JSON.parse(JSON.stringify(draft)))
  assert.deepEqual(draftCardDefinition(restored).selfCostModifier, modifier)
  assert.match(draftPreview(restored, text).copy.text, /이번 턴 공격 횟수.*2만큼 증가/)
  for (const invalid of [{ ...modifier, stat: 'unknown' }, { ...modifier, multiplier: 0 }, { ...modifier, multiplier: 0.5 }]) {
    restored.traits.selfCostModifier = invalid
    assert.throws(() => parseWorkshopCard(restored))
  }
  delete restored.traits.selfCostModifier
  assert.equal(draftCardDefinition(restored).selfCostModifier, undefined)
  assert.doesNotMatch(draftPreview(restored, text).copy.text, /비용/)
})

test('분골쇄신의 생명력 설정과 감소량 참조를 복원하고 잘못된 값이나 대상을 거부한다', () => {
  const draft = copy('emp-bone-shattering')
  delete draft.description
  const rule = draft.abilities[0].rule
  rule.amount = 2

  const restored = parseWorkshopCard(JSON.parse(JSON.stringify(draft)))
  const preview = draftPreview(restored, text)
  assert.ok(preview.valid)
  assert.match(preview.copy.text, /생명력을 2로.*잃은 생명력/)
  assert.equal(draftCardDefinition(restored).effects[1].resultRefs.attack.field, 'healthLost')
  rule.amount = 0
  assert.throws(() => parseWorkshopCard(draft))
  rule.amount = 1
  rule.target = 'friendlyHero'
  assert.throws(() => parseWorkshopCard(draft))
})

test('공방에서 한나의 임시 유폐와 복귀 취소를 독립적으로 편집하고 자동 설명에 반영한다', () => {
  const draft = copy('hanna-trickster')
  delete draft.description
  const restored = parseWorkshopCard(JSON.parse(JSON.stringify(draft)))
  const preview = workshopBattleLibrary(text, [restored])

  assert.equal(preview.customCards[0].blocksEnemyExileReturn, true)
  assert.match(preview.text.cards[draft.id].text, /비용 6 이하 적 하수인.*임시 유폐한다.*복귀를 취소한다/)
  delete restored.traits.blocksEnemyExileReturn
  const edited = workshopBattleLibrary(text, [restored])
  assert.equal(edited.customCards[0].blocksEnemyExileReturn, undefined)
  assert.doesNotMatch(edited.text.cards[draft.id].text, /복귀를 취소한다/)
  assert.equal(edited.customCards[0].effects[0].temporaryExile, true)
})

test('자동 복귀 시 등장 생략은 하수인 특성으로 저장하고 임시 유폐 효과와 독립적으로 편집한다', () => {
  const draft = copy('hanna-doomed-standin')
  delete draft.description
  const restored = parseWorkshopCard(JSON.parse(JSON.stringify(draft)))
  const card = draftCardDefinition(restored)

  assert.equal(card.skipEnterOnExileReturn, true)
  assert.match(draftPreview(restored, text).copy.text, /자동으로 복귀할 때는 등장 효과가 발동하지 않는다/)

  restored.traits.skipEnterOnExileReturn = 'true'
  assert.throws(() => parseWorkshopCard(restored))
  delete restored.traits.skipEnterOnExileReturn
  assert.equal(draftCardDefinition(restored).skipEnterOnExileReturn, undefined)
  assert.deepEqual(draftCardDefinition(restored).effects, card.effects)
  assert.doesNotMatch(draftPreview(restored, text).copy.text, /자동으로 복귀/)
})

test('모신의 대망 직조는 공방에서 연결 상대와 태그를 함께 보존하고 두 조건을 표시한다', () => {
  const draft = copy('seria-grand-web-project')
  delete draft.description
  const modifier = draft.abilities.find(row => row.rule?.type === 'addValueModifier').rule.modifier

  assert.equal(modifier.linkedToSide, 'friendly')
  modifier.tag = 'machine'
  const restored = parseWorkshopCard(JSON.parse(JSON.stringify(draft)))
  const library = workshopBattleLibrary(text, [restored])
  const card = library.customCards[0]

  assert.deepEqual(card.effects.find(effect => effect.type === 'addValueModifier').modifier, modifier)
  assert.match(library.text.cards[card.id].text, /기계 하수인 공격력 .*아군 하수인과 연결된 경우만/)
})

test('화로 개방의 공방 복사본은 자동 설명에서도 저장한 태그의 보정 배율을 표시한다', () => {
  const draft = copy('krapadila-open-brazier')
  delete draft.description
  const ref = draft.abilities[1].rule.resultRefs.amount
  ref.multiplier = { base: 2, value: 'effectDamage', tag: 'machine' }

  const restored = parseWorkshopCard(JSON.parse(JSON.stringify(draft)))
  const library = workshopBattleLibrary(text, [restored])
  const card = library.customCards[0]
  const state = scenario(card.id, undefined, library.customCards)

  assert.deepEqual(card.effects[1].resultRefs.amount.multiplier, ref.multiplier)
  assert.match(library.text.cards[card.id].text, /× 2 .*기계/)
  state.valueModifiers = [{ owner: 0, modifier: { value: 'effectDamage', side: 'friendly', tag: 'machine', amount: 1 } }]
  assert.match(battleCardView(state, 0, card, library.text).copy.text, /× 3 .*기계/)
})

test('모든 공식 카드는 새 ID로 복사하고 공식 일러스트를 유지한 채 저장하고 복원할 수 있다', () => {
  for (const card of officialCards) {
    const draft = parseWorkshopCard(JSON.parse(JSON.stringify(copy(card.id))))
    const preview = draftPreview(draft, workshopReferenceText(text, [draft]), workshopCardReferences([draft]))

    assert.equal(officialCardsById.has(draft.id), false, card.id)
    assert.equal(draft.artwork?.url, card.artUrl, card.id)
    assert.equal(preview.valid, true, card.id)
  }
})

test('공식 카드를 여러 번 가져와도 원본과 다른 복사본의 참조 및 대전당 제한을 공유하지 않는다', () => {
  const first = copy('emp-emperor-martial')
  const next = copy('emp-emperor-martial')

  assert.notEqual(first.id, next.id)
  assert.notEqual(first.abilities[0].rule.oncePerGameKey, next.abilities[0].rule.oncePerGameKey)
  first.abilities[0].rule.amount = 4
  assert.equal(next.abilities[0].rule.amount, 1)
  assert.equal(officialCardsById.get('emp-emperor-martial').effects[0].amount, 1)
  const self = copy('neutral-clue-record')

  assert.equal(self.abilities[0].rule.filter.excludeCardId, self.id)
  assert.throws(() => parseWorkshopCard({ ...self, artwork: { ...self.artwork, url: 'unknown.webp' } }))
})

test('NPC 카드는 일반 덱에 편성되지 않으며 프로젝트 교체는 순환하거나 존재하지 않는 참조를 거부한다', () => {
  const first = copy('npc-iron-mountain-phase-1')
  const second = copy('npc-iron-mountain-phase-2')

  assert.equal(canBuildWith({ ...draftCardDefinition(first), collectible: true }, 'empire'), false)
  first.projectOptions.nextProjectId = second.id
  const valid = () => {
    const local = validCardAbilities(first, workshopCardReferences([first, second]))
    const official = validCatalogLinks({ type: DEVELOPMENT_UPDATE.CARD, definition: draftCardDefinition(first) },
      [...officialCards, draftCardDefinition(second)].map(definition => ({ definition })))

    assert.equal(official, local)

    return local
  }

  assert.equal(valid(), true)
  second.projectOptions.nextProjectId = first.id
  assert.equal(valid(), false)
  first.projectOptions.nextProjectId = 'missing'
  assert.equal(valid(), false)
  first.projectOptions.nextProjectId = 'emp-haran'
  assert.equal(valid(), false)
})

test('유폐 결과에 의존하는 후속 효과는 같은 시점의 앞선 효과를 참조해야 한다', () => {
  const draft = copy('hanna-prison-merchant')

  assert.equal(validCardAbilities(draft), true)
  draft.abilities.reverse()
  assert.equal(validCardAbilities(draft), false)
  draft.abilities.reverse()
  draft.abilities[0].rule.trigger = 'onPlay'
  assert.equal(validCardAbilities(draft), false)
  draft.abilities.shift()
  assert.equal(validCardAbilities(draft), false)
  delete draft.abilities[0].rule.resultRefs
  assert.equal(validCardAbilities(draft), true)
})

test('선행 대상을 선택한 경우에만 드로우하고, 대전당 한 번 제한된 소환은 두 번째 사용을 건너뛴다', () => {
  const draft = { ...createCardDraft(), type: 'spell', abilities: [
    { id: 'first', kind: 'triggered', rule: { type: 'damage', trigger: 'onPlay', amount: 1, target: 'chosenEnemyUnit', optionalTarget: true, targetKey: 'victim' } },
    { id: 'second', kind: 'triggered', rule: { type: 'draw', trigger: 'onPlay', amount: 1, requiresTargetKey: 'victim' } },
    { id: 'third', kind: 'triggered', rule: { type: 'summon', trigger: 'onPlay', amount: 1, cardId: 'emp-recruit', oncePerGameKey: 'firstSummon' } },
  ] }
  const library = workshopBattleLibrary(text, [draft])
  let state = scenario(draft.id, undefined, library.customCards)

  state.players[0].deck = [{ cardId: 'emp-recruit', instanceId: state.nextInstanceId++ }]
  const play = () => {
    const action = legalBattleActions(state, 0).find(action => action.instanceId === state.players[0].hand[0].instanceId)

    state = applyBattleAction(state, 0, action)
  }
  play()
  assert.equal(state.players[0].hand.length, 0)
  state = applyBattleAction(state, 0, legalBattleActions(state, 0)[0])
  addUnit(state, 1, 'emp-recruit')
  state.players[0].hand.push({ cardId: draft.id, instanceId: state.nextInstanceId++ })
  play()
  assert.equal(state.players[0].hand[0].cardId, 'emp-recruit')
  assert.equal(state.players[0].board.filter(Boolean).length, 1)
  assert.equal(state.pendingSummon, null)
})

test('핏빛 재초대장은 나탈리아도 희생 대상으로 선택할 수 있다', () => {
  const state = scenario('bloodline-reinvitation')
  const natalia = addUnit(state, 0, 'bloodline-natalia', ['bloodline'])
  const plays = legalBattleActions(state, 0).filter(action => action.instanceId === state.players[0].hand[0].instanceId)

  assert.ok(plays.some(play => Object.values(play.choices).includes(natalia.instanceId)))
})
