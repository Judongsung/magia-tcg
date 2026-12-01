import assert from 'node:assert/strict'
import test from 'node:test'
import { ACT_ONE_ENCOUNTERS } from '../src/data/adventure/encounters.ts'
import { decks } from '../src/data/decks/index.ts'
import { officialHeroes } from '../src/data/heroes/index.ts'
import { encounterDeck } from '../src/game/adventure/encounter.ts'
import { applyBattleAction, createBattle } from '../src/game/battle/index.ts'
import { deckSize } from '../src/game/decks/rules.ts'

test('1막의 네 상대는 지정한 카드 수와 생명력으로 시작하고 보스는 지옥불 원본 덱을 사용한다', () => {
  for (const settings of ACT_ONE_ENCOUNTERS) {
    const enemy = encounterDeck(settings)
    const preset = settings.deck ?? decks.find(deck => deck.id === settings.presetId)
    const expectedSize = settings.deckSize ?? deckSize(preset.cards)
    const battle = createBattle([decks[0], enemy], { seed: 44 })
    const opponent = battle.players[1]

    assert.equal(deckSize(enemy.cards), expectedSize)
    assert.equal(opponent.hand.length + opponent.deck.length, expectedSize)
    assert.equal(opponent.health, settings.maxHealth)
    assert.equal(opponent.maxHealth, settings.maxHealth)
    assert.equal(opponent.deckId, preset.id)
    assert.equal(opponent.heroId, preset.heroId)
    if (settings.stage === 'boss') {
      const abraham = officialHeroes.find(hero => hero.id === opponent.heroId)

      assert.equal(preset.difficulty, 'hellfire')
      assert.deepEqual(enemy.cards, preset.cards)
      assert.equal(abraham.id, 'hero-abraham')
      assert.equal(abraham.opponentOnly, true)
      assert.throws(() => createBattle([preset, decks[0]], { seed: 44 }), /Opponent-only hero/)
    }
  }
})

test('1막 정예 닐스 보어는 버질이 든 20장 덱과 체력 25로 시작하고 마나 2로 단서 기록을 생성한다', () => {
  const elite = encounterDeck(ACT_ONE_ENCOUNTERS.find(encounter => encounter.stage === 'elite'))
  const mulligan = { type: 'mulligan', replace: [] }

  assert.equal(elite.heroId, 'hero-niels-bohr')
  assert.equal(deckSize(elite.cards), 20)
  assert.deepEqual(elite.cards.find(card => card.cardId === 'tower-virgil'), { cardId: 'tower-virgil', count: 1 })
  assert.equal(officialHeroes.find(hero => hero.id === elite.heroId).opponentOnly, true)
  assert.throws(() => createBattle([elite, decks[0]], { seed: 44 }), /Opponent-only hero/)

  let state = createBattle([decks[0], elite], { seed: 44, startingPlayer: 1 })
  state = applyBattleAction(state, 0, mulligan)
  state = applyBattleAction(state, 1, mulligan)
  state.players[1].mana = 2

  const originalHand = state.players[1].hand
  const result = applyBattleAction(state, 1, { type: 'hero-power' })

  assert.equal(result.players[1].health, 25)
  assert.equal(result.players[1].mana, 0)
  assert.deepEqual(result.players[1].hand.slice(0, -1), originalHand)
  assert.equal(result.players[1].hand.at(-1).cardId, 'neutral-clue-record')
})

test('아브라함의 탈피는 마나 2를 사용해 자신의 체력을 최대 4 회복한다', () => {
  const boss = encounterDeck(ACT_ONE_ENCOUNTERS.find(encounter => encounter.stage === 'boss'))
  const mulligan = { type: 'mulligan', replace: [] }
  let state = createBattle([decks[0], boss], { seed: 44, startingPlayer: 1 })

  state = applyBattleAction(state, 0, mulligan)
  state = applyBattleAction(state, 1, mulligan)
  state.players[1].mana = 2

  for (const [health, expected] of [[20, 24], [28, 30]]) {
    state.players[1].health = health

    const result = applyBattleAction(state, 1, { type: 'hero-power' })

    assert.equal(result.players[1].health, expected)
    assert.equal(result.players[1].mana, 0)
    assert.equal(result.players[0].health, state.players[0].health)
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
