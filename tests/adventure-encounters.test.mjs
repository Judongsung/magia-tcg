import assert from 'node:assert/strict'
import test from 'node:test'
import { ACT_ONE_ENCOUNTERS } from '../src/data/adventure/encounters.ts'
import { decks } from '../src/data/decks/index.ts'
import { encounterDeck } from '../src/game/adventure/encounter.ts'
import { createBattle } from '../src/game/battle/index.ts'
import { deckSize } from '../src/game/decks/rules.ts'

test('1막의 네 상대는 지정한 카드 수와 생명력으로 시작하고 보스는 지옥불 원본 덱을 사용한다', () => {
  for (const settings of ACT_ONE_ENCOUNTERS) {
    const enemy = encounterDeck(settings)
    const preset = decks.find(deck => deck.id === settings.presetId)
    const battle = createBattle([decks[0], enemy], { seed: 44 })
    const opponent = battle.players[1]

    assert.equal(deckSize(enemy.cards), settings.deckSize)
    assert.equal(opponent.hand.length + opponent.deck.length, settings.deckSize)
    assert.equal(opponent.health, settings.maxHealth)
    assert.equal(opponent.maxHealth, settings.maxHealth)
    assert.equal(opponent.deckId, preset.id)
    assert.equal(opponent.heroId, preset.heroId)
    if (settings.stage === 'boss') {
      assert.equal(preset.difficulty, 'hellfire')
      assert.deepEqual(enemy.cards, preset.cards)
    }
  }
})

test('상대의 생명력과 덱 크기를 독립적으로 조정해도 원본 프리셋과 플레이어는 유지된다', () => {
  const settings = ACT_ONE_ENCOUNTERS[0]
  const preset = decks.find(deck => deck.id === settings.presetId)
  const before = structuredClone(preset)
  const enemy = encounterDeck({ ...settings, deckSize: 18, maxHealth: 12 })
  const { players } = createBattle([preset, enemy], { seed: 44 })

  assert.equal(players[1].hand.length + players[1].deck.length, 18)
  assert.equal(players[1].health, 12)
  assert.equal(players[1].maxHealth, 12)
  assert.equal(players[0].health, 30)
  assert.equal(players[0].hand.length + players[0].deck.length, 30)
  assert.deepEqual(preset, before)
})
