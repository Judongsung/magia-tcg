import { findHero } from '../../src/data/heroes/index.ts'
import { battleCardView, battlePowerText } from '../../src/locales/battleAbility.ts'
import { getGameText } from '../../src/locales/index.ts'
import { createCardDraft } from '../../src/data/workshop/cardDraft.ts'
import { workshopBattleLibrary } from '../../src/data/workshop/includedCards.ts'
import { newRule } from '../../src/data/workshop/effects/effectDraft.ts'
import { heroDefinition, heroPowerPreview } from '../../src/data/workshop/heroDraft.ts'
import { turnStep } from '../../src/game/battle/turn/turnEffects.ts'
import { applyBattleAction, legalBattleActions, previewBattleAction } from '../../src/game/battle/index.ts'
import { applyStatus } from '../../src/game/battle/effects/status/applyStatus.ts'
import { cardsById } from '../../src/data/cards/index.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { BATTLE_VALUE as V } from '../../src/constants/battle/values.ts'
import { registerBattleTestCard } from '../../src/data/cards/index.ts'
import { placeUnit } from '../../src/game/battle/board/board.ts'
import { leaveBoard } from '../../src/game/battle/board/zones.ts'
import { applyStatBuff, refreshAuras } from '../../src/game/battle/board/auras.ts'
import { dealDamage } from '../../src/game/battle/combat/damage.ts'
import { createTestBattle, TEST_BATTLE_DECKS } from '../../src/game/battle/setup/testBattle.ts'

function summon(state, owner, slot, cardId) {
  placeUnit(state, owner, slot, { cardId, instanceId: state.nextInstanceId++ })

  return state.players[owner].board[slot]
}

test('폭독 사냥충은 같은 출전 효과에서 대상의 중독 여부에 따라 피해량을 한 번 결정한다', () => {
  const state = createTestBattle(TEST_BATTLE_DECKS)
  const hunter = { cardId: 'suwume-explosive-hunter', instanceId: state.nextInstanceId++ }
  const ordinary = summon(state, 1, 0, 'suwume-poison-vessel')
  const poisoned = summon(state, 1, 5, 'suwume-poison-vessel')
  state.players[0].hand = [hunter]
  state.valueModifiers = [{ owner: 0, modifier: { value: V.EFFECT_DAMAGE, side: 'friendly', amount: 1 } }]
  poisoned.statuses = { poison: { applier: 0, sourceId: hunter.instanceId, stacks: 1, duration: null } }
  ordinary.health = poisoned.health = 6
  ordinary.maxHealth = poisoned.maxHealth = 6

  const copy = battleCardView(state, 0, cardsById.get(hunter.cardId), getGameText()).copy
  assert.match(copy.text, /3 피해를 준다.*대신 4 피해를 준다/)

  for (const [target, damage] of [[ordinary, 3], [poisoned, 4]]) {
    const action = legalBattleActions(state, 0).find(candidate => candidate.instanceId === hunter.instanceId
      && Object.values(candidate.choices ?? {}).includes(target.instanceId))
    assert.ok(action)
    const next = applyBattleAction(state, 0, action)
    assert.equal(next.players[1].board.find(unit => unit?.instanceId === target.instanceId).health, 6 - damage)
    assert.equal(next.players[1].board.find(unit => unit?.instanceId === (target === ordinary ? poisoned : ordinary).instanceId).health, 6)
    assert.equal(next.players[0].board.find(unit => unit?.instanceId === hunter.instanceId).health, 3)
    assert.ok(!legalBattleActions(next, 0).some(candidate => candidate.attackerId === hunter.instanceId))
  }
})

test('역병을 부르는 자는 중독이 풀린 대상에 피해 보정을 적용하지 않는다', () => {
  const state = createTestBattle(TEST_BATTLE_DECKS)
  const entry = { cardId: 'suwume-plaguecaller', instanceId: state.nextInstanceId++ }
  const expired = summon(state, 1, 0, 'suwume-poison-vessel')
  const poisoned = summon(state, 1, 5, 'suwume-poison-vessel')
  const poison = { applier: 0, sourceId: entry.instanceId, stacks: 1, duration: null }

  state.players[0].hand = [entry]
  state.valueModifiers = [{ owner: 0, modifier: { value: V.EFFECT_DAMAGE, side: 'friendly', amount: 1 } }]
  expired.statuses = { poison: { ...poison } }
  turnStep(state, { phase: 'poison', owner: 1 })

  const action = legalBattleActions(state, 0).find(candidate => candidate.instanceId === entry.instanceId)
  assert.ok(action)

  const withoutPoison = applyBattleAction(state, 0, action)
  assert.equal(withoutPoison.players[0].hand.length, 0)
  assert.equal(withoutPoison.players[1].board[0].health, 2)

  poisoned.statuses = { poison }
  const withPoison = applyBattleAction(state, 0, action)
  assert.equal(withPoison.players[0].hand.length, 1)
  assert.equal(withPoison.players[1].board[0].health, 2)
  assert.equal(withPoison.players[1].board[5].health, 1)
})

test('면역 하수인의 전장 능력치와 패 미리보기는 허용한 보정만 포함한다', () => {
  const state = createTestBattle(TEST_BATTLE_DECKS)
  const card = cardsById.get('principia-guardian-heracles')
  const unit = summon(state, 0, 0, card.id)
  state.valueModifiers = [
    { owner: 0, modifier: { value: V.UNIT_ATTACK, side: 'friendly', tag: 'unidentified', amount: 1 } },
    { owner: 0, modifier: { value: V.UNIT_HEALTH, side: 'friendly', amount: 2, includeImmune: true } },
  ]

  refreshAuras(state)
  const preview = battleCardView(state, 0, card, getGameText()).card

  assert.equal(unit.attack, card.attack)
  assert.equal(unit.maxHealth, card.health + 2)
  assert.deepEqual([preview.attack, preview.health], [unit.attack, unit.maxHealth])
})

test('전장 체력 보정은 받은 피해를 유지하고 강화량 보정은 적용한 만큼 남는다', () => {
  const modifiers = [V.UNIT_HEALTH, V.BUFF_ATTACK].map(value => ({ value, side: 'friendly', amount: 2 }))
  const release = registerBattleTestCard({ id: 'test-stat-source', type: 'unit', cost: 1, attack: 1,
    health: 4, effects: [], tags: [], faction: 'neutral', valueModifiers: modifiers })

  try {
    const state = createTestBattle(TEST_BATTLE_DECKS)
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
  const state = createTestBattle(TEST_BATTLE_DECKS)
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
  let state = createTestBattle(TEST_BATTLE_DECKS)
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

test('양측의 중독 부여량과 기존 중독 피해는 별도로 계산한다', () => {
  const state = createTestBattle(TEST_BATTLE_DECKS)
  state.valueModifiers = [{ owner: 0, modifier: { value: V.STATUS_STACKS, side: 'both', status: 'poison', amount: 1 } }]
  const unit = summon(state, 1, 0, 'suwume-fragment')
  const player = state.players[1]
  player.statuses.poison = { applier: 0, sourceId: unit.instanceId, stacks: 3, duration: null }
  const health = player.health
  turnStep(state, { phase: 'poison', owner: 1 })
  assert.equal(player.health, health - 3)
  assert.equal(player.statuses.poison.stacks, 2)
})

test('공식과 제작 카드의 설명은 같은 보정을 읽고 도감 원문과 드로우 수를 유지한다', () => {
  const baseText = getGameText()
  const state = createTestBattle(TEST_BATTLE_DECKS)
  state.valueModifiers = [{ owner: 0, modifier: { value: V.STATUS_STACKS, side: 'friendly', status: 'poison', amount: 1 } }]
  const vessel = cardsById.get('suwume-poison-vessel')
  const fragment = cardsById.get('suwume-fragment')
  assert.match(battleCardView(state, 0, vessel, baseText).copy.text, /중독 2중첩.*1장/s)
  assert.match(battleCardView(state, 1, vessel, baseText).copy.text, /중독 1중첩/)
  assert.match(battleCardView(state, 1, fragment, baseText).copy.text, /중독 2중첩/)
  assert.match(baseText.cards[vessel.id].text, /중독 1중첩/)

  const draft = { ...createCardDraft(), abilities: [{ kind: 'triggered', id: 'poison', rule: newRule('applyStatus'),
    template: '나만의 문구. {status}을 {stacks} 부여한다.' }] }
  const library = workshopBattleLibrary(baseText, [draft])
  assert.equal(library.loadFailed, false)
  const copy = battleCardView(state, 0, library.customCards[0], library.text).copy
  assert.match(copy.text, /나만의 문구. 중독을 2/)
  assert.ok(copy.textParts.some(part => part.keywordId === 'poison'))
})

test('제작 영웅의 상시 보정과 발동 효과 원문을 독립적으로 복원한다', () => {
  const draft = { id: 'hero-values', powerName: '검증', conditions: [], dialogues: [], cost: 1, faction: 'cult',
    abilities: [
      { id: 'passive', kind: 'continuous', effect: 'addValueModifier', modifier: { value: V.UNIT_HEALTH, side: 'friendly', amount: 2 } },
      { id: 'damage', kind: 'triggered', rule: newRule('damage') },
    ] }
  const text = getGameText()
  const hero = heroDefinition(draft)
  const preview = heroPowerPreview(draft, text)
  assert.deepEqual(hero.power.passive.valueModifiers, [draft.abilities[0].modifier])
  assert.ok(preview.valid)

  const state = createTestBattle(TEST_BATTLE_DECKS)
  state.valueModifiers = [{ owner: 0, modifier: { value: V.EFFECT_DAMAGE, side: 'friendly', amount: 2 } }]
  text.powerTemplates[hero.id] = preview.source
  const copy = battlePowerText(state, 0, hero, text)
  assert.match(copy.text, /3/)
  assert.match(copy.text, /지속 능력/)
})

test('소환 설명과 선택지는 하수인이 놓일 진영의 스탯 보정을 사용한다', () => {
  const text = getGameText()
  const state = createTestBattle(TEST_BATTLE_DECKS)
  state.valueModifiers = [
    { owner: 0, modifier: { value: V.UNIT_ATTACK, side: 'friendly', amount: 2 } },
    { owner: 0, modifier: { value: V.UNIT_HEALTH, side: 'enemy', amount: 3 } },
  ]

  const helper = summon(state, 0, 0, 'principia-field-helper')
  const rabbit = summon(state, 1, 0, 'tower-trickster-rabbit')
  refreshAuras(state)
  const power = battlePowerText(state, 0, findHero('hero-aurelio'), text)
  const commotion = battleCardView(state, 0, cardsById.get('tower-trickster-commotion'), text)
  const assignment = battlePowerText(state, 0, findHero('hero-sigmund'), text)

  assert.ok(power.text.includes(`${helper.attack}/${helper.maxHealth}`))
  assert.ok(commotion.copy.text.includes(`${rabbit.attack}/${rabbit.maxHealth}`))
  assert.match(assignment.text, /3\/2/)
  assert.match(assignment.effects['hero-sigmund-assignment'].options.deploy.text, /3\/2/)
  assert.match(text.heroes['hero-aurelio'].power.text, /1\/1/)
})
