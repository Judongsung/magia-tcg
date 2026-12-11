import assert from 'node:assert/strict'
import test from 'node:test'
import { ADVENTURE_REWARDS, ADVENTURE_STEP, ENCOUNTER_STAGE, REST_OFFER_COUNT, REST_REWARD, REST_REWARDS } from '../../src/constants/adventure.ts'
import { FACTION_ORDER } from '../../src/constants/factions.ts'
import { cardsById } from '../../src/game/cards/registry.ts'
import { decks } from '../../src/catalog/decks/index.ts'
import { createBattle } from '../../src/game/battle/index.ts'
import { resolveMulligan } from '../../src/game/battle/setup/setup.ts'
import { adventureHeroes } from '../../src/catalog/adventure/starting-decks/index.ts'
import { adventureRewardCards, chooseAdventureReward, chooseRestReward, finishAdventureBattle, startAdventureRewards, startNextAdventureAct } from '../../src/game/adventure/rewards.ts'
import { canBuildWith, changeCardCount, deckSize } from '../../src/game/decks/rules.ts'
import { victory, unique, lead, project } from './fixtures.mjs'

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
