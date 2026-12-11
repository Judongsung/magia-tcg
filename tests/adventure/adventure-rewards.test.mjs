import assert from 'node:assert/strict'
import test from 'node:test'
import { ADVENTURE_ACT_COUNT, ADVENTURE_REWARDS, ADVENTURE_STEP, ENCOUNTER_STAGE } from '../../src/constants/adventure.ts'
import { DECK_LIMITS, DECK_ISSUES } from '../../src/constants/decks.ts'
import { cardsById } from '../../src/game/cards/registry.ts'
import { decks } from '../../src/catalog/decks/index.ts'
import { createBattle } from '../../src/game/battle/index.ts'
import { adventureHeroes, adventureStartingCards } from '../../src/catalog/adventure/starting-decks/index.ts'
import { adventureRewardCards, chooseAdventureReward, chooseRestReward, finishAdventureBattle, startAdventureRewards, startNextAdventureAct } from '../../src/game/adventure/rewards.ts'
import { canBuildWith, changeCardCount, deckSize } from '../../src/game/decks/rules.ts'
import { victory, unique, lead, project } from './fixtures.mjs'

test('특정 유일 카드를 서치하는 카드는 모험 보상에서 제외하고 일반 서치와 무작위 유일 서치는 유지한다', () => {
  const eligible = new Set(adventureRewardCards.map(card => card.id))

  // Single target, multiple named targets, and a project completion effect.
  for (const id of ['emp-royal-summons', 'association-executive-call', 'neutral-case-board']) {
    assert.ok(!eligible.has(id), id)
  }
  for (const id of ['neutral-fate-broker', 'emp-arsenal-ledger', 'principia-engineer-heart-busking']) {
    assert.ok(eligible.has(id), id)
  }
})

test('모험의 첫 전투에 선택한 보상과 일반 카드 3번째 사본을 포함하고 자유 대전은 30장 규칙을 유지한다', () => {
  const start = startAdventureRewards('hero-pyeonggang', 44)
  const rewards = chooseAdventureReward(start, [start.step.options[0]])
  const picks = rewards.step.options.slice(0, ADVENTURE_REWARDS[ADVENTURE_STEP.CARDS].MAX_PICKS)
  const run = chooseAdventureReward(rewards, picks)
  const player = { mode: 'adventure', id: 'adventure-test', heroId: run.heroId, faction: run.faction, cards: run.cards }
  const opponent = decks.find(deck => deck.id === 'deck-empire')
  const initial = createBattle([player, opponent], { seed: 44 })
  const actual = [...initial.players[0].hand, ...initial.players[0].deck].map(entry => entry.cardId).sort()
  const expected = player.cards.flatMap(entry => Array(entry.count).fill(entry.cardId)).sort()

  assert.deepEqual(actual, expected)
  assert.equal(actual.length, 14)
  assert.throws(() => createBattle([{ ...opponent, cards: run.cards }, opponent]), /Invalid battle deck/)

  const extraCopy = changeCardCount(run.cards, start.cards[0].cardId, 1)

  assert.doesNotThrow(() => createBattle([{ ...player, cards: extraCopy }, opponent]))
})

test('영웅별 시작 덱으로 매 막 주역 1장, 일반 3장을 받고 보스전을 포함한 네 번의 승리마다 3장을 받는다', () => {
  const stages = Object.values(ENCOUNTER_STAGE)
  let exhaustedOffers = 0
  let repeatedCommon = false

  for (const hero of adventureHeroes) {
    const initial = adventureStartingCards(hero.id)
    let state = startAdventureRewards(hero.id, 44)
    let size = deckSize(initial)

    assert.deepEqual(state.cards, initial)
    for (let act = 1; act <= ADVENTURE_ACT_COUNT; act++) {
      assert.equal(state.act, act)
      assert.equal(state.step.kind, 'lead')
      assert.equal(new Set(state.step.options).size, ADVENTURE_REWARDS[ADVENTURE_STEP.LEAD].OFFER)
      for (const id of state.step.options) {
        const card = cardsById.get(id)

        assert.ok(lead(card) && canBuildWith(card, hero.faction))
        assert.ok(!unique(card) || !state.cards.some(row => row.cardId === id))
      }
      state = chooseAdventureReward(state, [state.step.options[0]])
      size += ADVENTURE_REWARDS[ADVENTURE_STEP.LEAD].MAX_PICKS

      for (let reward = 0; reward <= 4; reward++) {
        assert.equal(state.step.kind, 'cards')

        const offer = state.step.options.map(id => cardsById.get(id))
        const owned = new Set(state.cards.map(row => row.cardId))
        const hasProject = state.cards.some(row => project(cardsById.get(row.cardId)))
        const availableUnique = adventureRewardCards.some(card => unique(card) && !lead(card) && !owned.has(card.id)
          && canBuildWith(card, hero.faction) && (!hasProject || !project(card)))

        assert.equal(offer.length, ADVENTURE_REWARDS[ADVENTURE_STEP.CARDS].OFFER)
        assert.equal(new Set(state.step.options).size, offer.length)
        assert.ok(offer.every(card => canBuildWith(card, hero.faction) && !lead(card)))
        assert.ok(offer.filter(unique).every(card => !owned.has(card.id)))
        assert.ok(offer.filter(project).length <= (hasProject ? 0 : DECK_LIMITS[DECK_ISSUES.PROJECT]))
        assert.equal(offer.some(unique), availableUnique)
        if (!availableUnique) exhaustedOffers++

        // Deliberately take every available unique to exercise pool exhaustion.
        const picks = offer.toSorted((a, b) => Number(unique(b)) - Number(unique(a)))
          .slice(0, ADVENTURE_REWARDS[ADVENTURE_STEP.CARDS].MAX_PICKS).map(card => card.id)

        state = chooseAdventureReward(state, picks)
        size += picks.length
        assert.equal(deckSize(state.cards), size)
        repeatedCommon ||= state.cards.some(row => row.count > DECK_LIMITS[DECK_ISSUES.COPIES])

        if (reward < 4) {
          if (reward === 2) {
            assert.equal(state.step.kind, 'rest')
            state = chooseRestReward(state, state.step.options[0])
            if (state.step.kind !== ADVENTURE_STEP.BATTLE) state = chooseAdventureReward(state, [])
          }
          assert.equal(state.step.kind, 'battle')
          state = finishAdventureBattle(state, victory, stages[reward])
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
  const { OFFER: offer, EXTRA_UNIQUE_PERCENT: extraUniquePercent } = ADVENTURE_REWARDS[ADVENTURE_STEP.CARDS]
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

test('정예전 승리 보상에만 더 높은 추가 유일 등장 확률을 적용한다', () => {
  const samples = 1000
  const settings = ADVENTURE_REWARDS[ADVENTURE_STEP.CARDS]
  let extra = 0

  for (let seed = 1; seed <= samples; seed++) {
    const lead = startAdventureRewards('hero-virgil', seed)
    const battle = chooseAdventureReward(chooseAdventureReward(lead, []), [])
    const normal = finishAdventureBattle(battle, victory, ENCOUNTER_STAGE.FIRST_BATTLE)
    const boss = finishAdventureBattle(battle, victory, ENCOUNTER_STAGE.BOSS)
    const elite = finishAdventureBattle(battle, victory, ENCOUNTER_STAGE.ELITE)
    const uniques = elite.step.options.filter(id => unique(cardsById.get(id)))

    assert.deepEqual(boss.step.options, normal.step.options)
    assert.equal(elite.step.options.length, settings.OFFER)
    assert.ok(uniques.length >= 1)
    extra += uniques.length - 1
  }

  const probability = settings.ELITE_EXTRA_UNIQUE_PERCENT / 100
  const expected = samples * (settings.OFFER - 1) * probability
  const deviation = Math.sqrt(expected * (1 - probability))

  assert.ok(settings.ELITE_EXTRA_UNIQUE_PERCENT > settings.EXTRA_UNIQUE_PERCENT)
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
  assert.throws(() => chooseAdventureReward(pending, pending.step.options.slice(0, 4)))
  assert.throws(() => chooseAdventureReward(pending, [ordinary[0], ordinary[0], ordinary[1]]))
  assert.throws(() => chooseAdventureReward(pending, [chosen, ...ordinary.slice(1)]))
  assert.throws(() => finishAdventureBattle(pending, victory, ENCOUNTER_STAGE.FIRST_BATTLE))
  assert.throws(() => startNextAdventureAct(pending))

  const battle = chooseAdventureReward(pending, ordinary)

  assert.equal(battle.step.kind, 'battle')
  assert.deepEqual(pending, saved)
  assert.throws(() => chooseAdventureReward(battle, ordinary))
  assert.throws(() => finishAdventureBattle(battle, null, ENCOUNTER_STAGE.FIRST_BATTLE))
  for (const winner of [1, null]) {
    const lost = finishAdventureBattle(battle, { winner, reason: 'turn-limit' }, ENCOUNTER_STAGE.FIRST_BATTLE)

    assert.equal(lost.step.kind, 'ended')
    assert.deepEqual(lost.cards, battle.cards)
    assert.throws(() => finishAdventureBattle(lost, victory, ENCOUNTER_STAGE.FIRST_BATTLE))
  }
})
