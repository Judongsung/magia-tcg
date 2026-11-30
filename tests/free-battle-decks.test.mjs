import assert from 'node:assert/strict'
import test from 'node:test'
import { cardsById } from '../src/data/cards/index.ts'
import { decks } from '../src/data/decks/index.ts'
import { loadDeckLibrary, saveUserDeck } from '../src/data/decks/edits.ts'
import { loadDeckSelection, saveDeckSelection } from '../src/data/decks/selection.ts'
import { heroes } from '../src/data/heroes/index.ts'
import { createBattle } from '../src/game/battle/index.ts'
import { createUserDeck } from '../src/game/decks/userDeck.ts'

test('미완성 덱과 양쪽 선택을 복원하고 전투 진입에는 30장 규칙을 적용한다', context => {
  const entries = {}
  const storage = {
    getItem: key => entries[key] ?? null,
    setItem: (key, value) => {
      entries[key] = value
      Object.defineProperty(storage, key, { value, enumerable: true, configurable: true })
    },
  }

  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')

  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage })
  context.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  })

  const hero = heroes.find(entry => entry.id === 'hero-pyeonggang')
  const draft = createUserDeck(hero, '미완성 덱', 'test-draft')
  const selection = { player: draft.id, opponent: 'hellfire-abraham' }

  assert.deepEqual(loadDeckSelection(), {})
  saveUserDeck(draft, cardsById)
  saveDeckSelection(selection)
  draft.cards = [{ cardId: 'emp-recruit', count: 1 }]
  saveUserDeck(draft, cardsById)

  const { library, loadFailed } = loadDeckLibrary(deck => deck.id, cardsById)
  const saved = library.find(deck => deck.id === draft.id)
  const opponent = library.find(deck => deck.id === selection.opponent)

  assert.equal(loadFailed, false)
  assert.deepEqual(saved, draft)
  assert.deepEqual(loadDeckSelection(), selection)
  assert.throws(() => createBattle([saved, opponent]), /Invalid battle deck/)
  assert.throws(() => createBattle([decks[0], saved]), /Invalid battle deck/)
  assert.throws(() => saveUserDeck({ ...draft, cards: [{ cardId: 'emp-recruit', count: 3 }] }, cardsById), /Invalid user deck/)
})
