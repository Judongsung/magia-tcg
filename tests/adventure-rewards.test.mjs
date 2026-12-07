import assert from 'node:assert/strict'
import test from 'node:test'
import { ADVENTURE_ACT_COUNT, ADVENTURE_REWARDS, ADVENTURE_STEP, ENCOUNTER_STAGE, REST_OFFER_COUNT, REST_REWARD, REST_REWARDS } from '../src/constants/adventure.ts'
import { CARD_TYPES, DECK_CARD_TAGS } from '../src/constants/cards/definition.ts'
import { DECK_LIMITS, DECK_ISSUES } from '../src/constants/decks.ts'
import { FACTION_ORDER } from '../src/constants/factions.ts'
import { cardsById } from '../src/data/cards/index.ts'
import { decks } from '../src/data/decks/index.ts'
import { createBattle } from '../src/game/battle/index.ts'
import { resolveMulligan } from '../src/game/battle/setup.ts'
import { adventureHeroes, adventureStartingCards } from '../src/data/adventure/starting-decks/index.ts'
import { adventureRewardCards, chooseAdventureReward, chooseRestReward, finishAdventureBattle, startAdventureRewards, startNextAdventureAct } from '../src/game/adventure/rewards.ts'
import { canBuildWith, changeCardCount, deckSize } from '../src/game/decks/rules.ts'

const victory = { winner: 0, reason: 'hero-defeated' }
const unique = card => card.tags.includes(DECK_CARD_TAGS.UNIQUE)
const lead = card => card.tags.includes(DECK_CARD_TAGS.LEAD)
const project = card => card.type === CARD_TYPES.PROJECT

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

function acceptFirstOptions(state) {
  const { MAX_PICKS: pick } = ADVENTURE_REWARDS[state.step.kind]

  return chooseAdventureReward(state, state.step.options.slice(0, pick))
}

function beforeRest(heroId, seed) {
  const start = startAdventureRewards(heroId, seed)
  let run = acceptFirstOptions(acceptFirstOptions(start))

  assert.equal(run.maxHealth, 15)
  run = acceptFirstOptions(finishAdventureBattle(run, victory, ENCOUNTER_STAGE.FIRST_BATTLE))
  assert.equal(run.maxHealth, 20)

  return finishAdventureBattle(run, victory, ENCOUNTER_STAGE.SECOND_BATTLE)
}

function reachRest(heroId = 'hero-pyeonggang', seed = 44) {
  const rest = acceptFirstOptions(beforeRest(heroId, seed))

  assert.equal(rest.maxHealth, 25)
  assert.equal(rest.step.kind, ADVENTURE_STEP.REST)

  return rest
}

function restWithReward(heroId, reward, accepts = () => true) {
  for (let seed = 1; seed <= 64; seed++) {
    const rest = reachRest(heroId, seed)

    if (rest.step.options.includes(reward) && accepts(rest)) return rest
  }

  throw new Error(`No rest offer for ${heroId}: ${reward}`)
}

function reachNextActRest(boosted) {
  const boss = acceptFirstOptions(finishAdventureBattle(boosted, victory, ENCOUNTER_STAGE.ELITE))
  let run = startNextAdventureAct(acceptFirstOptions(finishAdventureBattle(boss, victory, ENCOUNTER_STAGE.BOSS)))

  run = acceptFirstOptions(acceptFirstOptions(run))
  run = acceptFirstOptions(finishAdventureBattle(run, victory, ENCOUNTER_STAGE.FIRST_BATTLE))

  return acceptFirstOptions(finishAdventureBattle(run, victory, ENCOUNTER_STAGE.SECOND_BATTLE))
}

function playerDeck(run) {
  return { mode: 'adventure', id: 'test-player', heroId: run.heroId, faction: run.faction,
    cards: run.cards, maxHealth: run.maxHealth, openingHandBonus: run.openingHandBonus }
}

test('정비는 같은 난수 상태에서 가능한 보상 3개를 중복 없이 제시한다', () => {
  const seen = new Set()

  for (let seed = 1; seed <= 16; seed++) {
    const pending = beforeRest('hero-pyeonggang', seed)
    const rest = acceptFirstOptions(pending)
    const { options } = rest.step
    const missing = REST_REWARDS.find(reward => !options.includes(reward))

    assert.equal(options.length, REST_OFFER_COUNT)
    assert.equal(new Set(options).size, REST_OFFER_COUNT)
    assert.deepEqual(acceptFirstOptions(pending), rest)
    assert.throws(() => chooseRestReward(rest, missing), /invalid adventure rest reward/i)
    seen.add([...options].sort().join(','))
  }

  assert.ok(seen.size > 1)
})

test('유일 보상이 부족하면 정비는 나머지 보상에서 3개를 제시한다', () => {
  const pending = beforeRest('hero-pyeonggang', 44)
  const uniqueCards = adventureRewardCards.filter(card =>
    unique(card) && !lead(card) && !project(card) && canBuildWith(card, pending.faction))
  const cards = uniqueCards.reduce((rows, card) =>
    rows.some(row => row.cardId === card.id) ? rows : changeCardCount(rows, card.id, 1), pending.cards)
  const rest = chooseAdventureReward({ ...pending, cards }, [])

  assert.equal(rest.step.options.length, REST_OFFER_COUNT)
  assert.ok(!rest.step.options.includes(REST_REWARD.UNIQUE))
})

test('정비에서 체력을 고르면 즉시 30, 성장 상한은 35가 되며 막이 바뀌어도 유지된다', () => {
  const rest = restWithReward('hero-pyeonggang', REST_REWARD.HEALTH)
  const boosted = chooseRestReward(rest, 'health')
  const elite = createBattle([playerDeck(boosted), decks[0]], { seed: 44 })

  assert.equal(elite.players[0].health, 30)
  assert.equal(boosted.healthCap, 35)
  assert.throws(() => chooseRestReward(boosted, 'openingHand'))

  const boss = acceptFirstOptions(finishAdventureBattle(boosted, victory, ENCOUNTER_STAGE.ELITE))
  const nextAct = startNextAdventureAct(acceptFirstOptions(finishAdventureBattle(boss, victory, ENCOUNTER_STAGE.BOSS)))

  assert.equal(boss.maxHealth, 35)
  assert.equal(nextAct.maxHealth, 35)
  assert.equal(nextAct.healthCap, 35)
})

test('시작 손패 보상은 선후공 모두 멀리건 때 적용되고 교체해도 유지되며 다음 막 보상과 누적된다', () => {
  const reward = REST_REWARD.OPENING_HAND
  const rest = restWithReward('hero-pyeonggang', reward, first =>
    reachNextActRest(chooseRestReward(first, reward)).step.options.includes(reward))
  const boosted = chooseRestReward(rest, reward)

  for (const startingPlayer of [0, 1]) {
    const battle = createBattle([playerDeck(boosted), decks[0]], { seed: 44, startingPlayer })
    const player = battle.players[0]
    const opening = player.hand.map(card => card.instanceId)

    assert.equal(player.health, 25)
    assert.equal(opening.length, startingPlayer === 0 ? 4 : 5)
    assert.equal(battle.players[1].hand.length, startingPlayer === 0 ? 4 : 3)
    resolveMulligan(battle, 0, opening)
    assert.equal(player.hand.length, opening.length)
    assert.ok(player.hand.every(card => !opening.includes(card.instanceId)))
  }

  const nextRest = reachNextActRest(boosted)

  assert.equal(nextRest.step.kind, ADVENTURE_STEP.REST)
  const run = chooseRestReward(nextRest, reward)

  assert.equal(run.maxHealth, 30)
  assert.equal(createBattle([playerDeck(run), decks[0]], { startingPlayer: 0 }).players[0].hand.length, 5)
})

test('추가 일반·유일·타 세력 보상이 덱에 반영되고 타 세력 카드로 전투를 시작할 수 있다', () => {
  for (const hero of adventureHeroes) {
    const rest = restWithReward(hero.id, REST_REWARD.CARDS)
    const uniqueRest = restWithReward(hero.id, REST_REWARD.UNIQUE)
    const foreignRest = restWithReward(hero.id, REST_REWARD.FOREIGN)
    const normal = chooseRestReward(rest, REST_REWARD.CARDS)
    const uniqueOffer = chooseRestReward(uniqueRest, REST_REWARD.UNIQUE)
    const foreign = chooseRestReward(foreignRest, REST_REWARD.FOREIGN)
    const done = acceptFirstOptions(foreign)

    assert.equal(normal.step.options.length, 10)
    assert.equal(deckSize(acceptFirstOptions(normal).cards), deckSize(rest.cards) + 3)
    assert.equal(new Set(uniqueOffer.step.options).size, 5)
    assert.ok(uniqueOffer.step.options.every(id => unique(cardsById.get(id)) && !lead(cardsById.get(id))))
    assert.equal(deckSize(acceptFirstOptions(uniqueOffer).cards), deckSize(uniqueRest.cards) + 1)
    assert.equal(foreign.step.kind, ADVENTURE_STEP.CARDS)
    assert.equal(new Set(foreign.step.options).size, 10)
    assert.equal(done.step.kind, ADVENTURE_STEP.BATTLE)
    assert.equal(deckSize(done.cards), deckSize(foreignRest.cards) + 3)
    assert.doesNotThrow(() => createBattle([playerDeck(done), decks[0]]))
  }
})

test('근원 - 인망은 시드로 다른 세력 하나를 정하고 그 세력의 카드만 제시한다', () => {
  const rest = restWithReward('hero-pyeonggang', REST_REWARD.FOREIGN)
  const saved = structuredClone(rest)
  const seen = new Set()

  for (let index = 0; index < 32; index++) {
    const state = { ...rest, randomState: (rest.randomState + index * 0x08000000) >>> 0 }
    const offer = chooseRestReward(state, REST_REWARD.FOREIGN)
    const cards = offer.step.options.map(id => cardsById.get(id))
    const [faction] = cards.map(card => card.faction)

    assert.deepEqual(chooseRestReward(state, REST_REWARD.FOREIGN), offer)
    assert.equal(offer.step.kind, ADVENTURE_STEP.CARDS)
    assert.equal(offer.step.next, ADVENTURE_STEP.BATTLE)
    assert.equal(offer.step.options.length, ADVENTURE_REWARDS[ADVENTURE_STEP.CARDS].OFFER)
    assert.notEqual(faction, rest.faction)
    assert.ok(cards.every(card => card.faction === faction && !lead(card)))
    seen.add(faction)
  }

  assert.deepEqual(seen, new Set(FACTION_ORDER.filter(faction => faction !== rest.faction)))
  assert.deepEqual(rest, saved)
})

test('카드 제거는 실제 사본 10장을 제시하고 고른 두 사본만 덱에서 제거한다', () => {
  const runBeforeRemoval = restWithReward('hero-pyeonggang', REST_REWARD.REMOVE)
  const [repeated, singleCopy] = runBeforeRemoval.cards
  const rest = { ...runBeforeRemoval, cards: [{ ...repeated, count: 9 }, { ...singleCopy, count: 1 }] }
  const offer = chooseRestReward(rest, 'remove')
  const options = offer.step.options
  const id = options.find((id, index) => options.indexOf(id) < index)
  const single = options.find(id => options.filter(candidate => candidate === id).length === 1)

  assert.equal(options.length, 10)
  assert.deepEqual(chooseRestReward(rest, 'remove'), offer)
  assert.ok(id && single)
  assert.throws(() => chooseAdventureReward(offer, [single, single]))
  assert.deepEqual(chooseAdventureReward(offer, []).cards, rest.cards)
  assert.deepEqual(chooseAdventureReward(offer, [single]).cards, changeCardCount(rest.cards, single, -1))

  const run = chooseAdventureReward(offer, [id, id])
  const expected = changeCardCount(changeCardCount(rest.cards, id, -1), id, -1)

  assert.deepEqual(run.cards, expected)
  assert.equal(run.step.kind, 'battle')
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

test('주역과 유일 보상을 건너뛸 수 있고 일반 보상은 선택한 장수만 덱에 추가한다', () => {
  const start = startAdventureRewards('hero-sigmund', 7)
  const normal = chooseAdventureReward(start, [])
  const special = chooseRestReward(restWithReward('hero-pyeonggang', REST_REWARD.UNIQUE), REST_REWARD.UNIQUE)
  const skipped = chooseAdventureReward(special, [])

  assert.equal(normal.step.kind, 'cards')
  assert.deepEqual(normal.cards, start.cards)
  assert.equal(skipped.step.kind, 'battle')
  assert.deepEqual(skipped.cards, special.cards)

  for (let count = 0; count <= ADVENTURE_REWARDS[ADVENTURE_STEP.CARDS].MAX_PICKS; count++) {
    const picks = normal.step.options.slice(0, count)
    const result = chooseAdventureReward(normal, picks)
    const expected = picks.reduce((deck, id) => changeCardCount(deck, id, 1), normal.cards)

    assert.equal(result.step.kind, 'battle')
    assert.deepEqual(result.cards, expected)
  }
})
