import assert from 'node:assert/strict'
import test from 'node:test'
import { cardsById, registerBattleCards } from '../src/data/cards/index.ts'
import { createCardDraft } from '../src/data/workshop/cardDraft.ts'
import { parseWorkshopCard, saveWorkshopCard, loadWorkshopCards } from '../src/data/workshop/savedCards.ts'
import { loadIncludedWorkshopCards, workshopBattleLibrary } from '../src/data/workshop/includedCards.ts'
import { createAbility } from '../src/data/workshop/effects/abilities.ts'
import { draftPreview } from '../src/data/workshop/effects/effectCopy.ts'
import { newRule } from '../src/data/workshop/effects/effectRules.ts'
import { placeUnit } from '../src/game/battle/board/board.ts'
import { refreshAuras } from '../src/game/battle/board/auras.ts'
import { dealDamage } from '../src/game/battle/combat/damage.ts'
import { applyBattleAction, legalBattleActions } from '../src/game/battle/index.ts'
import { getGameText } from '../src/locales/index.ts'
import { scenario } from './scenario.mjs'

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
  assert.equal(cardsById.get('principia-engineer-heart-anchor').positionBonuses[0].adjacentReduction, 1)
})
