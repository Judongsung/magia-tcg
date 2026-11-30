import assert from 'node:assert/strict'
import test from 'node:test'
import { createCardDraft } from '../src/data/workshop/cardDraft.ts'
import { loadWorkshopCards, saveWorkshopCard } from '../src/data/workshop/savedCards.ts'
import { loadIncludedWorkshopCards } from '../src/data/workshop/includedCards.ts'
import { createHeroDraft, loadHeroDrafts, saveHeroDraft, withWorkshopHeroes } from '../src/data/workshop/heroDraft.ts'
import { createAbility } from '../src/data/workshop/effects/abilities.ts'
import { heroes, setWorkshopHeroes } from '../src/data/heroes/index.ts'
import { getGameText } from '../src/locales/index.ts'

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
  assert.ok(heroes.some(entry => entry.id === hero.id))
  assert.throws(() => saveWorkshopCard({ ...card, id: damaged.id }), /Cannot overwrite/)
  saveWorkshopCard({ ...card, name: 'Edited card' })
  saveHeroDraft({ ...hero, name: 'Edited hero' })
  assert.deepEqual(JSON.parse(entries.get(cardKey))[1], damaged)
  assert.deepEqual(JSON.parse(entries.get(heroKey))[1], damaged)
  assert.equal(loadWorkshopCards().entries[0].name, 'Edited card')
  assert.equal(loadHeroDrafts().entries[0].name, 'Edited hero')
})
