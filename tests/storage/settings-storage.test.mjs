import assert from 'node:assert/strict'
import test from 'node:test'
import { clearSavedGameData } from '../../src/storage/settings/savedData.ts'

test('저장 데이터 삭제는 기존 게임 키만 제거하고 같은 사이트의 다른 키를 보존한다', () => {
  const gameData = {
    'magia-tcg.adventure': 'checkpoint',
    'magia-tcg.free-battle.deck.legacy': 'old deck',
    'magia-tcg.free-battle.user-deck.local': 'new deck',
    'magia-tcg.free-battle.user-deck-order': 'deck order',
    'magia-tcg.free-battle.deck-selection': 'free battle selection',
    'magia-tcg.challenge.deck-selection': 'challenge selection',
    'magia-tcg.workshop.cards': 'card drafts',
    'magia-tcg.workshop.heroes': 'hero drafts',
    'magia-tcg.battle-history.local': 'battle history',
    'magia-tcg.settings.language': 'ko',
    'magia-tcg.settings.opponentPlaySpeed': 'fast',
  }
  const otherData = { 'site.preferences': 'theme', 'magia-tcg-tools.preferences': 'editor' }
  const storage = { ...gameData, ...otherData }

  Object.defineProperty(storage, 'removeItem', {
    value(key) { delete storage[key] },
  })

  clearSavedGameData(storage)
  clearSavedGameData(storage)

  assert.deepEqual(storage, otherData)
})
