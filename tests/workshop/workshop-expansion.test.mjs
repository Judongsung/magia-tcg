import { cardStatBonus } from '../../src/game/battle/board/statModifiers.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { registerBattleCards } from '../../src/game/cards/registry.ts'
import { createCardDraft } from '../../src/workshop/cardDraft.ts'
import { parseWorkshopCard } from '../../src/workshop/parseCard.ts'
import { saveWorkshopCard, loadWorkshopCards } from '../../src/storage/workshop/savedCards.ts'
import { loadIncludedWorkshopCards, workshopBattleLibrary } from '../../src/workshop/includedCards.ts'
import { createAbility } from '../../src/workshop/effects/abilities.ts'
import { draftPreview } from '../../src/workshop/effects/effectCopy.ts'
import { newRule } from '../../src/workshop/effects/effectDraft.ts'
import { placeUnit } from '../../src/game/battle/board/board.ts'
import { refreshAuras } from '../../src/game/battle/board/auras.ts'
import { dealDamage } from '../../src/game/battle/combat/damage.ts'
import { applyBattleAction, legalBattleActions } from '../../src/game/battle/index.ts'
import { getGameText } from '../../src/locales/index.ts'
import { addUnit, scenario } from '../helpers/scenario.mjs'

const text = getGameText()

test('저장한 도시 미궁과 감시자 제작본이 정체불명 사용 횟수와 전장 수를 따로 센다', context => {
  const records = new Map()
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')

  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => records.get(key) ?? null, setItem: (key, value) => records.set(key, value),
  } })
  context.after(() => previous ? Object.defineProperty(globalThis, 'localStorage', previous) : Reflect.deleteProperty(globalThis, 'localStorage'))

  const city = { ...createCardDraft(), type: 'project', projectGoal: 2, projectStat: 'unidentifiedCardsPlayed',
    abilities: [{ kind: 'triggered', id: 'complete', rule: newRule('gainEmptyManaCrystal', 'onProjectComplete') }] }
  const watcher = { ...createCardDraft(), health: 5, abilities: [
    { ...createAbility.aura('stealth'), conditions: [{ type: 'unitCount', side: 'friendly', min: 1, filter: { tag: 'unidentified' } }] },
    { kind: 'continuous', id: 'end', rule: { ...newRule('damage', 'turnEnd'), target: 'enemyHero', amountPerFriendlyUnit: { tag: 'unidentified' } } },
  ] }

  saveWorkshopCard(city)
  saveWorkshopCard(watcher)
  assert.deepEqual(loadWorkshopCards().entries.map(card => card.abilities), [city.abilities, watcher.abilities])
  const library = loadIncludedWorkshopCards(text)

  assert.equal(library.loadFailed, false)
  context.after(registerBattleCards(library.customCards))
  let state = scenario(city.id)

  const play = id => {
    const action = legalBattleActions(state, 0).find(entry => entry.instanceId === id)

    state = applyBattleAction(state, 0, action)
  }
  play(state.players[0].hand[0].instanceId)
  placeUnit(state, 0, 0, { instanceId: state.nextInstanceId++, cardId: watcher.id })
  refreshAuras(state)
  assert.ok(!state.players[0].board[0].tags.includes('stealth'))
  const maxMana = state.players[0].maxMana

  for (let index = 1; index <= 2; index++) {
    const instanceId = state.nextInstanceId++

    state.players[0].hand.push({ instanceId, cardId: 'principia-mana-absorber' })
    play(instanceId)
    assert.equal(state.players[0].project.progress, index)
    assert.ok(state.players[0].board[0].tags.includes('stealth'))
  }
  assert.equal(state.players[0].maxMana, maxMana + 1)
  const health = state.players[1].health
  const ended = applyBattleAction(state, 0, { type: 'end-turn' })

  assert.equal(ended.players[1].health, health - 2)
})

test('제작 소환 대상은 저장 순서와 무관하게 연결하고 누락된 참조의 의존 카드만 제외한다', context => {
  context.mock.method(console, 'error', () => {})
  const token = { ...createCardDraft(), name: '제작 토큰', collectible: false }
  const summoner = { ...createCardDraft(), abilities: [{ kind: 'triggered', id: 'summon',
    rule: { ...newRule('summon'), cardId: token.id } }] }
  const restored = parseWorkshopCard(JSON.parse(JSON.stringify(summoner)))
  const library = workshopBattleLibrary(text, [restored, token])

  assert.equal(library.loadFailed, false)
  assert.ok(library.text.cards[summoner.id].text.includes(token.name))
  assert.equal(workshopBattleLibrary(text, [restored]).customCards.length, 0)
  context.after(registerBattleCards(library.customCards))
  const state = scenario(summoner.id)
  const play = legalBattleActions(state, 0).find(action => action.instanceId === state.players[0].hand[0].instanceId)
  const pending = applyBattleAction(state, 0, play)
  const placed = applyBattleAction(pending, 0, legalBattleActions(pending, 0)[0])

  assert.ok(placed.players[0].board.some(unit => unit?.cardId === token.id))
})

test('발동 시점에 없는 대상과 드로우의 잘못된 대상은 가져오기에서 거절한다', () => {
  for (const rule of [
    { ...newRule('damage'), target: 'eventSourceUnit' },
    { ...newRule('draw'), target: 'chosenUnknownProbe', targetKey: 'target' },
  ]) {
    assert.throws(() => parseWorkshopCard({ ...createCardDraft(), type: 'spell', abilities: [{ kind: 'triggered', id: 'invalid', rule }] }))
  }
  assert.equal(draftPreview({ ...createCardDraft(), type: 'spell', abilities: [createAbility.continuous('cost')] }, text).valid, false)
})

test('지정 칸에서 양옆 일반 하수인을 보호하고 영웅 공격 후에도 보호막을 얻는다', context => {
  const clone = { ...createCardDraft(), attack: 2, health: 3, abilities: [
    { ...createAbility.positionBonus('position'), bonus: { slot: 3, attack: 1, adjacentReduction: 1, afterAttackTag: 'shield' } },
  ] }
  const library = workshopBattleLibrary(text, [clone])

  context.after(registerBattleCards(library.customCards))
  for (const owner of [0, 1]) {
    const state = scenario('emp-recruit')
    const slot = owner === 0 ? 2 : 3
    const attackerId = state.nextInstanceId++
    const allyId = state.nextInstanceId++

    state.active = owner
    placeUnit(state, owner, slot, { instanceId: attackerId, cardId: clone.id })
    placeUnit(state, owner, slot - 1, { instanceId: allyId, cardId: 'emp-recruit' })
    state.players[owner].board[slot].summonedTurn--
    refreshAuras(state)
    assert.equal(state.players[owner].board[slot].attack, 3)
    assert.equal(dealDamage(state, 1 - owner, -1, allyId, 1), 0)
    const next = applyBattleAction(state, owner, { type: 'attack', attackerId, target: 'hero' })

    assert.ok(next.players[owner].board[slot].tags.includes('shield'))
  }
})

test('공방은 생략한 조건과 강화 수치에 전투 기본값을 사용하고 대상 키가 없는 효과를 독립적으로 처리한다', () => {
  const abilities = [{ attack: 2 }, { health: 3 }].map((stats, index) => ({
    id: String(index), kind: 'triggered', rule: {
      trigger: 'onPlay', type: 'buff', target: 'chosenFriendlyUnit', conditions: [{ type: 'unitCount' }], ...stats,
    },
  }))
  const draft = parseWorkshopCard({ ...createCardDraft(), name: '시험', type: 'spell', abilities })
  const preview = draftPreview(draft, text)

  assert.equal(preview.valid, true)
  assert.doesNotMatch(preview.copy.text, /undefined|NaN/)
  const state = scenario(draft.id, undefined, workshopBattleLibrary(text, [draft]).customCards)
  const first = addUnit(state, 0, 'emp-recruit')
  const second = addUnit(state, 0, 'emp-recruit')
  const play = legalBattleActions(state, 0).find(action => action.instanceId === state.players[0].hand[0].instanceId
    && Object.values(action.choices).join() === [first.instanceId, second.instanceId].join())

  assert.ok(play)
  const [a, b] = applyBattleAction(state, 0, play).players[0].board

  assert.deepEqual([a.attack, a.health, b.attack, b.health], [first.attack + 2, first.health, second.attack, second.health + 3])
})

test('공방의 두 번째 유폐 대상은 중복을 막고 후보가 없으면 생략할 수 있다', () => {
  const rule = { type: 'exile', trigger: 'onPlay', target: 'chosenEnemyUnit', secondaryTarget: 'chosenEnemyUnit',
    distinctSecondaryTarget: true, optionalSecondaryTarget: true }
  const draft = parseWorkshopCard({ ...createCardDraft(), type: 'spell', abilities: [{ kind: 'triggered', id: 'a', rule }] })
  const library = workshopBattleLibrary(text, [draft])

  assert.equal(library.loadFailed, false)
  for (const count of [1, 2]) {
    const state = scenario(draft.id, undefined, library.customCards)

    for (let i = 0; i < count; i++) addUnit(state, 1, 'emp-recruit')
    const plays = legalBattleActions(state, 0).filter(action => action.instanceId === state.players[0].hand[0].instanceId)

    assert.equal(plays.length, count)
    for (const play of plays) {
      assert.equal(new Set(Object.values(play.choices)).size, count)
      assert.equal(applyBattleAction(state, 0, play).players[1].exile.length, count)
    }
  }
})

test('필수 수치 누락, 잘못된 대상 키와 조건은 공방에서 계속 거절한다', () => {
  const damage = { type: 'damage', trigger: 'onPlay', target: 'chosenEnemyUnit', amount: 1 }

  for (const changes of [
    { amount: undefined }, { amount: null }, { amount: -1 }, { targetKey: 0 }, { targetKey: '' },
    { conditions: [{ type: 'unitCount', side: 'unknown' }] }, { conditions: [{ type: 'unitCount', min: null }] },
    { secondaryTarget: 'chosenEnemyUnit' }, { optionalTarget: 'yes' },
  ]) {
    const rule = { ...damage, ...changes }

    assert.throws(() => parseWorkshopCard({ ...createCardDraft(), abilities: [{ kind: 'triggered', id: 'a', rule }] }))
  }
})

test('공방에서 검색한 하수인은 패와 전장에 맞는 보정을 받고 제외 카드는 덱에 남는다', () => {
  const search = { trigger: 'onPlay', type: 'searchCard', fromZones: ['deck'], filter: { type: 'unit', excludeCardId: 'emp-haran' } }
  const handStatBonus = { attack: 1, health: 2 }
  const summonTransform = { baseAttack: 0, baseHealth: 4, statBonus: { attack: 2, health: 1 },
    grantTags: ['rush', 'taunt'], suppressIntrinsicAuras: true }

  for (const changes of [{ to: 'hand', handStatBonus }, { to: 'board', summonTransform }]) {
    const draft = parseWorkshopCard({ ...createCardDraft(), type: 'spell', abilities: [
      { kind: 'triggered', id: 'search', rule: { ...search, ...changes } },
    ] })
    const state = scenario(draft.id, undefined, workshopBattleLibrary(text, [draft]).customCards)

    state.players[0].deck = ['emp-haran', 'emp-recruit'].map(cardId => ({ cardId, instanceId: state.nextInstanceId++ }))
    const play = legalBattleActions(state, 0).find(action => action.instanceId === state.players[0].hand[0].instanceId)
    const next = applyBattleAction(state, 0, play)

    if (changes.to === 'hand') {
      assert.deepEqual(cardStatBonus(next.players[0].hand[0]), handStatBonus)
      assert.deepEqual(next.players[0].deck.map(card => card.cardId), ['emp-haran'])
    } else {
      const placed = applyBattleAction(next, 0, legalBattleActions(next, 0)[0])
      const unit = placed.players[0].board.find(Boolean)

      assert.deepEqual([unit.cardId, unit.attack, unit.health], ['emp-recruit', 2, 5])
      assert.ok(unit.suppressIntrinsicAuras && unit.tags.includes('rush') && unit.tags.includes('taunt'))
      assert.deepEqual(placed.players[0].deck.map(card => card.cardId), ['emp-haran'])
    }
  }
})

test('공방은 목적지와 맞지 않는 보정과 잘못된 소환 능력치, 존재하지 않는 필터 참조를 거부한다', () => {
  const search = { trigger: 'onPlay', type: 'searchCard', fromZones: ['deck'], to: 'board' }
  const draft = changes => ({ ...createCardDraft(), type: 'spell', abilities: [
    { kind: 'triggered', id: 'search', rule: { ...search, ...changes } },
  ] })

  for (const changes of [
    { handStatBonus: { attack: 1, health: 1 } }, { to: 'hand', summonTransform: { baseAttack: 1 } },
    { summonTransform: { baseHealth: 0 } }, { summonTransform: { baseAttack: -1 } },
    { summonTransform: { suppressIntrinsicAuras: 'false' } }, { summonTransform: { grantTags: [null] } },
    { summonTransform: { statBonus: { attack: 2 } } },
  ]) assert.throws(() => parseWorkshopCard(draft(changes)))

  assert.equal(draftPreview(draft({ filter: { excludeCardId: 'missing' } }), text).valid, false)
})

test('공방의 조건부 피해는 대상의 기존 상태에 따라 기본 피해와 대체 피해 중 하나만 적용한다', () => {
  const rule = { type: 'damage', trigger: 'onPlay', target: 'allEnemyUnits', amount: 2,
    amountIfTargetHasStatus: { status: 'poison', amount: 3 } }
  const draft = parseWorkshopCard({ ...createCardDraft(), type: 'spell', abilities: [{ kind: 'triggered', id: 'damage', rule }] })
  const library = workshopBattleLibrary(text, [draft])

  assert.match(library.text.cards[draft.id].text, /2 피해.*중독 상태라면 대신 3 피해/)
  const state = scenario(draft.id, undefined, library.customCards)
  const normal = addUnit(state, 1, 'emp-recruit')
  const poisoned = addUnit(state, 1, 'emp-recruit')

  for (const unit of [normal, poisoned]) unit.health = unit.maxHealth = 6
  poisoned.statuses = { poison: { applier: 0, sourceId: 1, stacks: 1, duration: null } }

  const play = legalBattleActions(state, 0).find(action => action.instanceId === state.players[0].hand[0].instanceId)
  const next = applyBattleAction(state, 0, play)

  assert.deepEqual(next.players[1].board.slice(0, 2).map(unit => unit.health), [4, 3])
})

test('상태 대체와 추가 드로우는 부여 전 상태로 판단하고 부여 주체와 지속 시간을 보존한다', () => {
  const rule = { type: 'applyStatus', trigger: 'onPlay', target: 'allEnemyUnits', status: 'poison', stacks: 1,
    applierSide: 'enemy', ifTargetHasStatus: { status: 'poison', applyStatus: 'cooling', duration: 3, stacks: 1 },
    drawIfTargetAlreadyHasStatus: { status: 'poison', amount: 2 } }
  const draft = parseWorkshopCard({ ...createCardDraft(), type: 'spell', abilities: [{ kind: 'triggered', id: 'status', rule }] })
  const library = workshopBattleLibrary(text, [draft])

  assert.match(library.text.cards[draft.id].text, /대신 냉각.*3턴 뒤.*상대가 부여.*2장 더/)
  for (const alreadyPoisoned of [false, true]) {
    const state = scenario(draft.id, undefined, library.customCards)

    state.players[0].deck = Array.from({ length: 3 }, () => ({ cardId: 'emp-recruit', instanceId: state.nextInstanceId++ }))
    for (let index = 0; index < 2; index++) {
      const unit = addUnit(state, 1, 'emp-recruit')

      if (alreadyPoisoned) unit.statuses = { poison: { applier: 0, sourceId: 1, stacks: 1, duration: null } }
    }
    const play = legalBattleActions(state, 0).find(action => action.instanceId === state.players[0].hand[0].instanceId)
    const next = applyBattleAction(state, 0, play)
    const statuses = next.players[1].board[0].statuses

    assert.equal(next.players[0].hand.length, alreadyPoisoned ? 2 : 0)
    assert.equal(statuses.poison.stacks, 1)
    assert.equal(statuses.cooling?.duration, alreadyPoisoned ? 3 : undefined)
    assert.equal((statuses.cooling ?? statuses.poison).applier, 1)
  }
})

test('상태 조건이 잘못된 효과는 중첩 효과에서도 거부한다', () => {
  const draft = changes => {
    const effect = { type: 'applyStatus', target: 'enemyHero', status: 'poison', ...changes }
    const rule = { type: 'scheduleTurnStart', trigger: 'onPlay', effects: [effect] }

    return { ...createCardDraft(), abilities: [{ kind: 'triggered', id: 'timer', rule }] }
  }

  assert.doesNotThrow(() => parseWorkshopCard(draft({ ifTargetHasStatus: { status: 'poison', applyStatus: 'cooling' } })))
  for (const changes of [
    { ifTargetHasStatus: { status: 'missing', applyStatus: 'cooling' } },
    { ifTargetHasStatus: { status: 'poison', applyStatus: 'cooling', duration: 0 } },
    { drawIfTargetAlreadyHasStatus: { status: 'poison', amount: -1 } },
    { amountIfTargetHasStatus: { status: 'poison', amount: 1 } }, { applierSide: 'missing' },
  ]) assert.throws(() => parseWorkshopCard(draft(changes)))
})
