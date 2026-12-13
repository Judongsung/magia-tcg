import assert from 'node:assert/strict'
import test from 'node:test'
import { createCardDraft } from '../../src/workshop/cardDraft.ts'
import { parseWorkshopCard } from '../../src/workshop/parseCard.ts'
import { loadWorkshopCards, saveWorkshopCard } from '../../src/storage/workshop/savedCards.ts'
import { loadIncludedWorkshopCards } from '../../src/workshop/includedCards.ts'
import { createHeroDraft, heroDefinition, parseWorkshopHero } from '../../src/workshop/heroDraft.ts'
import { loadHeroDrafts, saveHeroDraft } from '../../src/storage/workshop/savedHeroes.ts'
import { withWorkshopHeroes } from '../../src/workshop/includedHeroes.ts'
import { createAbility } from '../../src/workshop/effects/abilities.ts'
import { findHero, registerTestHero, setWorkshopHeroes, workshopHeroes } from '../../src/game/heroes/registry.ts'
import { getGameText } from '../../src/locales/index.ts'
import { cardsById } from '../../src/game/cards/registry.ts'

test('기존 카드와 영웅의 마나 효과를 중첩 선택지까지 변환한다', () => {
  const effects = [{ type: 'gainMana', amount: 1 }, { type: 'reduceNextMana', side: 'enemy', amount: 2 }]
  const rule = { type: 'chooseOne', trigger: 'onPlay', choiceId: 'pick', options: [{ id: 'mana', effects }] }
  const row = { id: 'choice', rule, kind: 'triggered' }
  const card = parseWorkshopCard({ ...createCardDraft(), abilities: [row] })
  const hero = parseWorkshopHero({ ...createHeroDraft(), name: '영웅', powerName: '선택', abilities: [row] })

  for (const draft of [card, hero]) {
    const [gain, scheduled] = draft.abilities[0].rule.options[0].effects

    assert.deepEqual(gain, { type: 'changeMana', amount: 1 })
    assert.equal(scheduled.type, 'scheduleTurnStart')
    assert.equal(scheduled.side, 'enemy')
    assert.deepEqual(scheduled.effects, [{ type: 'changeMana', amount: -2 }])
  }

  const malformed = structuredClone(row)
  malformed.rule.options[0].effects[0].targetKeey = 'invalid'
  assert.throws(() => parseWorkshopCard({ ...card, abilities: [malformed] }), /Invalid workshop card/)
  assert.throws(() => parseWorkshopHero({ ...hero, abilities: [malformed] }), /Invalid workshop hero/)
})

test('기존 공방의 중첩 카드 생성은 보정이 있는 경우에만 지정 카드 방식으로 변환한다', () => {
  const plain = { type: 'createCard', cardId: 'emp-recruit', zone: 'hand', amount: 1 }
  const discounted = { ...plain, costReduction: 1, minimumCost: 1 }
  const legacy = { type: 'chooseOne', trigger: 'onPlay', choiceId: 'pick', options: [{ id: 'cards', effects: [plain, discounted] }] }
  const abilities = [{ id: 'generate', kind: 'triggered', rule: legacy }]
  const card = parseWorkshopCard({ ...createCardDraft(), abilities })
  const hero = parseWorkshopHero({ ...createHeroDraft(), name: '영웅', powerName: '카드 생성', abilities })

  for (const draft of [card, hero]) {
    assert.deepEqual(draft.abilities[0].rule.options[0].effects, [plain,
      { ...discounted, type: 'createAdjustedCard', cardSource: 'specified' }])
  }
})

test('기존 공방 카드와 영웅의 중첩 효과에서 면역 무시 설정만 제거한다', () => {
  const damage = { type: 'damage', target: 'chosenEnemyUnit', amount: 2 }
  const effect = { ...damage, includeImmune: true }
  const rule = { type: 'chooseOne', trigger: 'onPlay', choiceId: 'pick', options: [{ id: 'hit', effects: [effect] }] }
  const abilities = [{ id: 'choice', kind: 'triggered', rule }]
  const card = parseWorkshopCard({ ...createCardDraft(), abilities })
  const hero = parseWorkshopHero({ ...createHeroDraft(), name: '영웅', powerName: '피해', abilities })

  for (const draft of [card, hero]) {
    assert.deepEqual(draft.abilities[0].rule.options[0].effects, [damage])
  }
})

test('제작 카드·영웅의 정상 항목을 불러오고 편집해도 판독 불가 항목이 보존된다', context => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const entries = new Map()
  const card = { ...createCardDraft(), name: 'Workshop card' }
  const hero = { ...createHeroDraft(), name: 'Workshop hero', powerName: 'Power', abilities: [createAbility.triggered('ability')] }
  const damaged = { id: 'damaged', abilities: false }

  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
  } })
  context.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor)
    else Reflect.deleteProperty(globalThis, 'localStorage')
    setWorkshopHeroes([])
  })
  context.mock.method(console, 'error', () => {})

  const text = getGameText()
  const cardKey = 'magia-tcg.workshop.cards'
  const heroKey = 'magia-tcg.workshop.heroes'

  entries.set(cardKey, JSON.stringify([card, damaged]))
  entries.set(heroKey, JSON.stringify([hero, damaged]))
  assert.deepEqual(loadWorkshopCards(), { entries: [card], loadFailed: true })
  assert.deepEqual(loadHeroDrafts(), { entries: [hero], loadFailed: true })
  assert.deepEqual(loadIncludedWorkshopCards(text).customCards.map(entry => entry.id), [card.id])
  assert.equal(withWorkshopHeroes(text).heroes[hero.id].name, hero.name)
  assert.ok(findHero(hero.id))
  assert.throws(() => saveWorkshopCard({ ...card, id: damaged.id }), /Cannot overwrite/)
  saveWorkshopCard({ ...card, name: 'Edited card' })
  saveHeroDraft({ ...hero, name: 'Edited hero' })
  assert.deepEqual(JSON.parse(entries.get(cardKey))[1], damaged)
  assert.deepEqual(JSON.parse(entries.get(heroKey))[1], damaged)
  assert.equal(loadWorkshopCards().entries[0].name, 'Edited card')
  assert.equal(loadHeroDrafts().entries[0].name, 'Edited hero')

  const resistance = cardsById.get('emp-desperate-resistance')
  const rule = structuredClone(resistance.effects[0])
  const spell = { ...createCardDraft(), name: '결사 항쟁', type: resistance.type, cost: resistance.cost,
    abilities: [{ id: 'reaction', kind: 'triggered', rule }] }

  saveWorkshopCard(spell)
  const restored = loadWorkshopCards().entries.find(draft => draft.id === spell.id)
  saveWorkshopCard(restored)
  for (const invalid of [
    { trigger: 'onPlay', type: 'summon', amount: 1 },
    { ...rule, effects: [{ type: 'summon', amount: 1 }] },
    { ...rule, effects: [] },
    { trigger: 'onPlay', type: 'draw', amount: 1, effects: [{ type: 'draw', amount: 1 }] },
  ]) {
    assert.throws(() => saveWorkshopCard({ ...spell, abilities: [{ ...spell.abilities[0], rule: invalid }] }), /Invalid workshop card/)
  }
  assert.deepEqual(loadWorkshopCards().entries.find(draft => draft.id === spell.id).abilities[0].rule, rule)
})

test('제작 영웅 목록을 갱신해도 테스트 영웅은 전투가 끝날 때까지 조회할 수 있다', context => {
  const hero = heroDefinition(createHeroDraft())
  const unregister = registerTestHero(hero)

  context.after(unregister)
  setWorkshopHeroes([])

  assert.equal(findHero(hero.id), hero)
  assert.ok(!workshopHeroes().some(entry => entry.id === hero.id))

  unregister()
  assert.equal(findHero(hero.id), undefined)
})
