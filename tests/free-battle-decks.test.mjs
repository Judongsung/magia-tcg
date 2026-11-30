import assert from 'node:assert/strict'
import test from 'node:test'
import { cardsById } from '../src/data/cards/index.ts'
import { decks } from '../src/data/decks/index.ts'
import { loadDeckLibrary, saveUserDeck } from '../src/data/decks/edits.ts'
import { loadDeckSelection, saveDeckSelection } from '../src/data/decks/selection.ts'
import { heroes } from '../src/data/heroes/index.ts'
import { createBattle } from '../src/game/battle/index.ts'
import { createUserDeck } from '../src/game/decks/userDeck.ts'

function useTestStorage(context) {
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

  return storage
}

test('미완성 덱과 양쪽 선택을 복원하고 전투 진입에는 30장 규칙을 적용한다', context => {
  useTestStorage(context)

  const hero = heroes.find(entry => entry.id === 'hero-pyeonggang')
  const draft = createUserDeck(hero, '미완성 덱', 'test-draft')
  const selection = { player: draft.id, opponent: 'hellfire-abraham' }

  assert.deepEqual(loadDeckSelection(), {})
  saveUserDeck(draft, cardsById)
  saveDeckSelection(selection)
  draft.cards = [{ cardId: 'emp-recruit', count: 1 }]
  saveUserDeck(draft, cardsById)

  const { library, loadFailed } = loadDeckLibrary(deck => deck.id)
  const saved = library.find(deck => deck.id === draft.id)
  const opponent = library.find(deck => deck.id === selection.opponent)

  assert.equal(loadFailed, false)
  assert.deepEqual(saved, draft)
  assert.deepEqual(loadDeckSelection(), selection)
  assert.throws(() => createBattle([saved, opponent]), /Invalid battle deck/)
  assert.throws(() => createBattle([decks[0], saved]), /Invalid battle deck/)
  assert.throws(() => saveUserDeck({ ...draft, cards: [{ cardId: 'emp-recruit', count: 3 }] }, cardsById), /Invalid user deck/)
})

test('예전 덱은 사용할 수 없는 카드나 영웅이 있어도 원본 내용을 유지한 채 불러온다', context => {
  const storage = useTestStorage(context)
  const prefix = 'magia-tcg.free-battle.user-deck.'
  const records = {
    'missing-card': { heroId: 'hero-pyeonggang', userName: '제작 카드 덱', cards: [{ cardId: 'removed-card', count: 2 }] },
    'missing-hero': { heroId: 'removed-hero', userName: '제작 영웅 덱', cards: [{ cardId: 'neutral-archivist', count: 1 }] },
    'changed-rules': { heroId: 'hero-pyeonggang', userName: '공식 카드 덱', cards: [{ cardId: 'emp-recruit', count: 3 }] },
  }
  const legacyCards = [{ cardId: 'emp-recruit', count: 2 }]

  for (const [id, deck] of Object.entries(records)) storage.setItem(prefix + id, JSON.stringify(deck))
  storage.setItem('magia-tcg.free-battle.deck.deck-empire', JSON.stringify(legacyCards))

  const { library, loadFailed } = loadDeckLibrary(deck => deck.id)

  assert.equal(loadFailed, false)
  for (const [id, record] of Object.entries(records)) {
    const deck = library.find(deck => deck.id === id)

    assert.equal(deck.userName, record.userName)
    assert.equal(deck.heroId, record.heroId)
    assert.deepEqual(deck.cards, record.cards)
    assert.equal(storage.getItem(prefix + id), JSON.stringify(record))
  }
  assert.deepEqual(library.find(deck => deck.id === 'legacy-deck-empire').cards, legacyCards)

  const repaired = { ...library.find(deck => deck.id === 'missing-card'), cards: [{ cardId: 'emp-recruit', count: 1 }] }

  saveUserDeck(repaired, cardsById)
  assert.deepEqual(loadDeckLibrary(deck => deck.id).library.find(deck => deck.id === repaired.id).cards, repaired.cards)
})
