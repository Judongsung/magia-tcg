import assert from 'node:assert/strict'
import test from 'node:test'
import { ADVENTURE_ACT_COUNT, ADVENTURE_REWARDS } from '../src/constants/adventure.ts'
import { CARD_TYPES, DECK_CARD_TAGS } from '../src/constants/cards.ts'
import { DECK_LIMITS } from '../src/constants/decks.ts'
import { cards, cardsById } from '../src/data/cards/index.ts'
import { heroes } from '../src/data/heroes/index.ts'
import { adventureStartingCards } from '../src/data/adventure/starting-decks/index.ts'
import { chooseAdventureReward, finishAdventureBattle, startAdventureRewards, startNextAdventureAct } from '../src/game/adventure/rewards.ts'
import { canBuildWith, deckSize } from '../src/game/decks/rules.ts'

const victory = { winner: 0, reason: 'hero-defeated' }
const unique = card => card.tags.includes(DECK_CARD_TAGS.UNIQUE)
const lead = card => card.tags.includes(DECK_CARD_TAGS.LEAD)
const project = card => card.type === CARD_TYPES.PROJECT

test('영웅별 시작 덱으로 매 막 주역 1장, 일반 3장을 받고 보스전을 포함한 네 번의 승리마다 3장을 받는다', () => {
  let exhaustedOffers = 0
  let repeatedCommon = false

  for (const hero of heroes) {
    const initial = adventureStartingCards(hero.id)
    let state = startAdventureRewards(hero.id, 44)
    let size = deckSize(initial)

    assert.deepEqual(state.cards, initial)
    for (let act = 1; act <= ADVENTURE_ACT_COUNT; act++) {
      assert.equal(state.act, act)
      assert.equal(state.step.kind, 'lead')
      assert.equal(new Set(state.step.options).size, ADVENTURE_REWARDS.lead.offer)
      for (const id of state.step.options) {
        const card = cardsById.get(id)
        assert.ok(lead(card) && canBuildWith(card, hero.faction))
        assert.ok(!unique(card) || !state.cards.some(row => row.cardId === id))
      }
      state = chooseAdventureReward(state, [state.step.options[0]])
      size += ADVENTURE_REWARDS.lead.pick

      for (let reward = 0; reward <= 4; reward++) {
        assert.equal(state.step.kind, 'cards')
        const offer = state.step.options.map(id => cardsById.get(id))
        const owned = new Set(state.cards.map(row => row.cardId))
        const hasProject = state.cards.some(row => project(cardsById.get(row.cardId)))
        const availableUnique = cards.some(card => unique(card) && !lead(card) && !owned.has(card.id)
          && canBuildWith(card, hero.faction) && (!hasProject || !project(card)))

        assert.equal(offer.length, ADVENTURE_REWARDS.cards.offer)
        assert.equal(new Set(state.step.options).size, offer.length)
        assert.ok(offer.every(card => canBuildWith(card, hero.faction) && !lead(card)))
        assert.ok(offer.filter(unique).every(card => !owned.has(card.id)))
        assert.ok(offer.filter(project).length <= (hasProject ? 0 : DECK_LIMITS.project))
        assert.equal(offer.some(unique), availableUnique)
        if (!availableUnique) exhaustedOffers++

        // Deliberately take every available unique to exercise pool exhaustion.
        const picks = offer.toSorted((a, b) => Number(unique(b)) - Number(unique(a)))
          .slice(0, ADVENTURE_REWARDS.cards.pick).map(card => card.id)
        state = chooseAdventureReward(state, picks)
        size += picks.length
        assert.equal(deckSize(state.cards), size)
        repeatedCommon ||= state.cards.some(row => row.count > DECK_LIMITS.copies)

        if (reward < 4) {
          assert.equal(state.step.kind, 'battle')
          state = finishAdventureBattle(state, victory, reward === 3)
        }
      }
      if (act < ADVENTURE_ACT_COUNT) state = startNextAdventureAct(state)
    }
    assert.equal(state.step.kind, 'ended')
    assert.throws(() => startNextAdventureAct(state))
    assert.deepEqual(adventureStartingCards(hero.id), initial)
  }

  assert.ok(exhaustedOffers > 0)
  assert.ok(repeatedCommon)
})

test('보장된 유일 한 장 외의 칸은 설정한 낮은 확률로만 추가 유일을 제시한다', () => {
  const samples = 1000
  const { offer, extraUniquePercent } = ADVENTURE_REWARDS.cards
  let extra = 0

  for (let seed = 1; seed <= samples; seed++) {
    const start = startAdventureRewards('hero-virgil', seed)
    const reward = chooseAdventureReward(start, [start.step.options[0]])
    const uniques = reward.step.options.filter(id => unique(cardsById.get(id)))

    assert.ok(uniques.length >= 1)
    extra += uniques.length - 1
  }

  const trials = samples * (offer - 1)
  const probability = extraUniquePercent / 100
  const expected = trials * probability
  const deviation = Math.sqrt(expected * (1 - probability))

  assert.ok(Math.abs(extra - expected) <= 5 * deviation, `Expected about ${expected} additional uniques, got ${extra}`)
})

test('제시된 수량과 ID를 검증하고, 같은 시드와 선택으로 재현되며, 유일을 선택하지 않아도 된다', () => {
  const start = startAdventureRewards('hero-sigmund', 7)
  const [chosen] = start.step.options
  const pending = chooseAdventureReward(start, [chosen])
  const saved = structuredClone(pending)
  const ordinary = pending.step.options.filter(id => !unique(cardsById.get(id))).slice(0, 3)

  assert.deepEqual(startAdventureRewards('hero-sigmund', 7), start)
  assert.deepEqual(chooseAdventureReward(start, [chosen]), pending)
  assert.throws(() => chooseAdventureReward(start, [chosen, chosen]))
  assert.throws(() => chooseAdventureReward(pending, ordinary.slice(1)))
  assert.throws(() => chooseAdventureReward(pending, [ordinary[0], ordinary[0], ordinary[1]]))
  assert.throws(() => chooseAdventureReward(pending, [chosen, ...ordinary.slice(1)]))
  assert.throws(() => finishAdventureBattle(pending, victory))
  assert.throws(() => startNextAdventureAct(pending))

  const battle = chooseAdventureReward(pending, ordinary)

  assert.equal(battle.step.kind, 'battle')
  assert.deepEqual(pending, saved)
  assert.throws(() => chooseAdventureReward(battle, ordinary))
  assert.throws(() => finishAdventureBattle(battle, null))
  for (const winner of [1, null]) {
    const lost = finishAdventureBattle(battle, { winner, reason: 'turn-limit' })

    assert.equal(lost.step.kind, 'ended')
    assert.deepEqual(lost.cards, battle.cards)
    assert.throws(() => finishAdventureBattle(lost, victory))
  }
})
