import assert from 'node:assert/strict'
import test from 'node:test'
import { decisionBudget } from '../../src/game/ai/gameplay.ts'
import { encounterDifficulty } from '../../src/game/decks/opponentRoles.ts'
import { DECK_MODE } from '../../src/constants/decks.ts'
import { ACT_ONE_ENCOUNTERS } from '../../src/game/adventure/encounters.ts'
import { officialCards as catalog } from '../../src/catalog/cards/index.ts'
import { decks } from '../../src/catalog/decks/index.ts'
import { opponentDecks } from '../../src/catalog/decks/opponents.ts'
import { officialHeroes } from '../../src/catalog/heroes/index.ts'
import { encounterDeck } from '../../src/game/adventure/encounter.ts'
import { applyBattleAction, createBattle } from '../../src/game/battle/index.ts'
import { changeCardCount, deckSize } from '../../src/game/decks/rules.ts'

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
      assert.equal(preset.difficulty, 'hellfire')
      assert.equal(preset.hellfireOpponent, true)
      assert.deepEqual(enemy.cards, preset.cards)
    }
  }
})

test('NPC 닐스 보어는 마나 2로 단서 기록을 생성한다', () => {
  const source = opponentDecks.find(deck => deck.heroId === 'hero-niels-bohr')
  const elite = { ...source, mode: DECK_MODE.ADVENTURE }
  const mulligan = { type: 'mulligan', replace: [] }

  assert.equal(officialHeroes.find(hero => hero.id === elite.heroId).opponentOnly, true)
  assert.throws(() => createBattle([elite, decks[0]], { seed: 44 }), /Opponent-only hero/)

  let state = createBattle([decks[0], elite], { seed: 44, startingPlayer: 1 })
  state = applyBattleAction(state, 0, mulligan)
  state = applyBattleAction(state, 1, mulligan)
  state.players[1].mana = 2

  const originalHand = state.players[1].hand
  const result = applyBattleAction(state, 1, { type: 'hero-power' })

  assert.equal(result.players[1].mana, 0)
  assert.deepEqual(result.players[1].hand.slice(0, -1), originalHand)
  assert.equal(result.players[1].hand.at(-1).cardId, 'neutral-clue-record')
})

test('아브라함의 탈피는 마나 2를 사용해 자신의 체력을 최대 4 회복한다', () => {
  const source = opponentDecks.find(deck => deck.heroId === 'hero-abraham')
  const boss = { ...source, mode: DECK_MODE.ADVENTURE, maxHealth: 30 }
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

test('개발용으로 편성한 타 세력 카드는 지옥불 상대 덱에서 시작 패 또는 덱에 들어간다', () => {
  const deck = decks.find(deck => deck.id === 'hellfire-joshua')
  const imported = catalog.find(card => card.faction === 'tower' && card.collectible !== false
    && !card.tags.includes('lead') && card.type === 'unit' && !deck.cards.some(entry => entry.cardId === card.id))
  const cards = changeCardCount(changeCardCount(deck.cards, deck.cards[0].cardId, -1), imported.id, 1)
  const battle = createBattle([decks[0], { ...deck, cards }], { seed: 44 })
  const opponent = battle.players[1]

  assert.equal(deckSize(cards), 30)
  assert.equal([...opponent.hand, ...opponent.deck].filter(card => card.cardId === imported.id).length, 1)
})

test('상대의 생명력과 덱 크기를 독립적으로 조정해도 원본 프리셋과 플레이어는 유지된다', () => {
  const preset = decks.find(deck => deck.id === 'deck-empire')
  const before = structuredClone(preset)
  const enemy = encounterDeck({ stage: 'firstBattle', presetId: preset.id, deckSize: 18, maxHealth: 12 })
  const { players } = createBattle([preset, enemy], { seed: 44 })

  assert.equal(players[1].hand.length + players[1].deck.length, 18)
  assert.equal(players[1].health, 12)
  assert.equal(players[1].maxHealth, 12)
  assert.equal(players[0].health, 30)
  assert.equal(players[0].hand.length + players[0].deck.length, 30)
  assert.deepEqual(preset, before)
})
test('같은 모험 덱도 단계별 난이도와 예산을 독립적으로 적용한다', () => {
  const stages = ['firstBattle', 'secondBattle', 'elite', 'boss']
  const defaults = stages.map(stage => encounterDifficulty({}, stage))
  const override = { adventureDifficulty: { firstBattle: 'hard' } }
  const difficulty = encounterDifficulty(override, 'firstBattle')

  assert.deepEqual(defaults.map(level => decisionBudget(level).limit), [32, 64, 96, 128])
  assert.equal(encounterDeck({ ...ACT_ONE_ENCOUNTERS[0], difficulty }).difficulty, 'hard')
  assert.equal(encounterDifficulty(override, 'secondBattle'), 'normal')
})
