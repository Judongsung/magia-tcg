import assert from 'node:assert/strict'
import test from 'node:test'
import { officialCardsById } from '../../src/catalog/cards/index.ts'
import { applyBattleAction, legalBattleActions, previewBattleAction } from '../../src/game/battle/index.ts'
import { refreshAuras } from '../../src/game/battle/board/auras.ts'
import { effectiveCardCost } from '../../src/game/battle/cards/cardCost.ts'
import { discardHandCard, moveCard } from '../../src/game/battle/board/zones.ts'
import { selectedTargets } from '../../src/game/battle/resolution/multipleTargets.ts'
import { runEffects } from '../../src/game/battle/resolution/runEffects.ts'
import { pass, place, play, plays } from '../helpers/actions.mjs'
import { addUnit, scenario } from '../helpers/scenario.mjs'

const FANATIC = 'cult-fanatic'
const CONFESSION = 'cult-confession'
const CURSE = 'cult-curse'
const MARTYR = 'cult-aspiring-martyr'
const EVANGELIST = 'cult-zealous-evangelist'
const PROPHECY = 'cult-doomsday-prophecy'
const STAGE = 'cult-staged-resurrection'
const FAITH = 'cult-test-of-faith'

function card(state, cardId) {
  return { cardId, instanceId: state.nextInstanceId++ }
}

function casts(state) {
  return plays(state).filter(action => action.instanceId === state.players[0].hand[0].instanceId)
}

function discardCount(action) {
  return selectedTargets('effects/0', action.choices).length
}

test('거짓 우상은 내 턴 종료마다 광신도 두 장만 섞고 상대 턴 종료에는 섞지 않는다', () => {
  const state = play(scenario('cult-false-idol'))
  const before = state.players[0].deck.length
  const end = pass(state)

  const history = end.history.slice(state.history.length)
  assert.deepEqual(history.map(entry => entry.kind), ['createInDeck', 'turn', 'draw'])
  assert.deepEqual(history[0], {
    kind: 'createInDeck', turn: state.turn, owner: 0, amount: 2,
    source: { type: 'card', id: 'cult-false-idol', owner: 0 },
    targets: [{ type: 'card', id: FANATIC, owner: 0 }],
  })
  assert.equal(end.players[0].deck.length, before + 2)
  assert.equal(end.players[0].deck.filter(entry => entry.cardId === FANATIC).length, 2)
  const next = pass(end)
  assert.equal(next.players[0].deck.filter(entry => entry.cardId === FANATIC).length
    + next.players[0].hand.filter(entry => entry.cardId === FANATIC).length, 2)
  const again = pass(next)
  assert.equal(again.players[0].deck.length, next.players[0].deck.length + 2)
  assert.equal(again.history.filter(entry => entry.kind === 'createInDeck').length, 2)
})

test('고해성사는 최대 세 장까지만 고르고, 되돌아온 유그람도 버린 수에 포함한다', () => {
  const start = scenario(CONFESSION)
  const player = start.players[0]
  const yugram = card(start, 'cult-shaman-yugram')
  player.hand.push(yugram, card(start, FANATIC), card(start, FANATIC), card(start, FANATIC))
  const actions = casts(start)

  assert.equal(actions.length, 15)
  for (const action of actions) {
    const ids = selectedTargets('effects/0', action.choices)
    const next = applyBattleAction(start, 0, action)
    assert.ok(ids.length <= 3)
    assert.equal(next.players[0].deck.length, player.deck.length - ids.length)
    assert.equal(next.players[0].stats.cardsDiscarded ?? 0, ids.length)
    assert.ok(next.players[0].hand.some(entry => entry.instanceId === yugram.instanceId))
  }
  assert.equal(play(scenario(CONFESSION)).players[0].hand.length, 0)
})

test('고해성사로 순교 희망자와 포교자를 버리면 희망자를 소환하고 광신도를 패에 두 장 생성한 뒤 두 장만 뽑는다', () => {
  const start = scenario(CONFESSION)
  const martyr = card(start, MARTYR)
  start.players[0].hand.push(martyr, card(start, EVANGELIST))
  addUnit(start, 1, 'emp-guard')
  const action = casts(start).find(item => discardCount(item) === 2)
  const waiting = applyBattleAction(start, 0, action)

  assert.deepEqual(previewBattleAction(start, 0, start.randomState, action), waiting)
  assert.equal(waiting.pendingSummon.cardId, MARTYR)
  const next = place(waiting, 0)
  const player = next.players[0]
  assert.equal(next.pendingSummon, null)
  assert.deepEqual(player.board.filter(Boolean).map(unit => unit.cardId), [MARTYR])
  assert.equal(player.board[0].instanceId, martyr.instanceId)
  assert.deepEqual(player.graveyard.map(entry => entry.cardId), [CONFESSION, EVANGELIST])
  assert.deepEqual(player.hand.slice(0, 2).map(entry => entry.cardId), [FANATIC, FANATIC])
  assert.deepEqual(player.hand.slice(2), start.players[0].deck.slice(-2).reverse())
  assert.equal(player.deck.length, start.players[0].deck.length - 2)
  const attacks = legalBattleActions(next, 0).filter(a => a.type === 'attack')
  assert.deepEqual(attacks.map(a => a.target), [next.players[1].board[0].instanceId])
})

test('전장이 가득 차면 버린 순교 희망자는 무덤에 남고 드로우는 진행된다', () => {
  const start = scenario(CONFESSION)
  const player = start.players[0]
  for (let i = 0; i < player.board.length; i++) addUnit(start, 0, 'emp-recruit')
  player.hand.push(card(start, MARTYR))
  const next = play(start)
  assert.equal(next.pendingSummon, null)
  assert.equal(next.players[0].graveyard.at(-1).cardId, MARTYR)
  assert.equal(next.players[0].hand.length, 1)
})

test('저주는 실제 버린 수만큼 선택한 적 하나만 약화시키며 생명력 0이면 파괴한다', () => {
  const start = scenario(CURSE)
  start.players[0].hand.push(...Array.from({ length: 4 }, () => card(start, FANATIC)))
  assert.equal(casts(start).length, 0)
  const target = addUnit(start, 1, 'emp-guard')
  const other = addUnit(start, 1, 'emp-recruit')
  const options = casts(start).filter(a => a.choices['effects/1'] === target.instanceId)
  assert.equal(options.length, 16)
  for (const action of options) {
    const count = discardCount(action)
    const next = applyBattleAction(start, 0, action)
    const [victim, untouched] = next.players[1].board
    assert.deepEqual(untouched, other)
    if (count === target.health) {
      assert.equal(victim, null)
      assert.equal(next.players[1].graveyard.at(-1).instanceId, target.instanceId)
    } else {
      assert.deepEqual([victim.attack, victim.health, victim.maxHealth],
        [Math.max(0, target.attack - count), target.health - count, target.health - count])
    }
  }
})

test('저주는 생명력 오라까지 포함한 수치만큼 감소시키면 하수인을 죽인다', () => {
  const start = scenario(CURSE)
  const guard = addUnit(start, 1, 'emp-guard', ['royal-guard'])
  addUnit(start, 1, 'emp-royal-guard-captain')
  refreshAuras(start)
  assert.equal(guard.health, 5)
  start.players[0].hand.push(...Array.from({ length: 5 }, () => card(start, FANATIC)))
  const choices = casts(start).filter(a => a.choices['effects/1'] === guard.instanceId)
  const weakened = applyBattleAction(start, 0, choices.find(a => discardCount(a) === 4))
  const lethal = applyBattleAction(start, 0, choices.find(a => discardCount(a) === 5))

  assert.equal(weakened.players[1].board[0].health, 1)
  assert.equal(lethal.players[1].board[0], null)
})

test('부활 연극은 무덤에서 하수인만 세 장까지 가져오며 패에 남은 사본만 버린다', () => {
  const start = scenario(STAGE)
  const player = start.players[0]
  const spell = card(start, STAGE)
  const other = card(start, FANATIC)
  const used = card(start, FANATIC)
  const yugram = card(start, 'cult-shaman-yugram')
  const old = card(start, FANATIC)
  player.hand.push(old)
  player.graveyard.push(spell)
  assert.equal(casts(start).length, 0)
  player.graveyard.push(other, used, yugram)
  const next = play(start)

  assert.equal(next.players[0].hand.length, 4)
  assert.deepEqual(next.players[0].graveyard, [spell, player.hand[0]])
  assert.equal(next.players[0].deck.length, player.deck.length)
  const end = pass(play(next, used.instanceId))
  assert.deepEqual(end.players[0].hand, [old, yugram])
  assert.equal(end.players[0].board[0].instanceId, used.instanceId)
  assert.equal(end.players[0].stats.cardsDiscarded, 2)
  assert.deepEqual(end.players[0].graveyard, [spell, player.hand[0], other])
})

test('부활 연극은 패 여유와 무덤 수에 맞춰 최대 세 장까지 선택하며 미리보기와 일치한다', () => {
  assert.equal(casts(scenario(STAGE)).length, 0)
  for (const [inHand, inGrave, count] of [[1, 1, 1], [1, 6, 3], [10, 4, 1]]) {
    const state = scenario(STAGE)
    const player = state.players[0]
    while (player.hand.length < inHand) player.hand.push(card(state, 'emp-guard'))
    player.graveyard.push(...Array.from({ length: inGrave }, () => card(state, 'emp-recruit')))
    const options = casts(state)
    const wanted = player.graveyard.slice(-count).map(entry => entry.instanceId)
    const action = options.find(option => {
      const ids = selectedTargets('effects/0', option.choices)

      return ids.length === count && ids.every(id => wanted.includes(id))
    })
    assert.deepEqual([...new Set(options.map(discardCount))].sort(), Array.from({ length: count }, (_, i) => i + 1))
    const next = applyBattleAction(state, 0, action)
    assert.deepEqual(next, previewBattleAction(state, 0, state.randomState, action))
    assert.deepEqual(next.players[0].hand.filter(entry => entry.discardAtTurnEnd).map(entry => entry.instanceId), wanted)
    assert.equal(next.players[0].graveyard.length, inGrave - count + 1)
  }
})

test('종말의 예언은 패에 있던 사본별로 아군의 버리기만 세고 떠났다가 돌아오면 할인이 초기화된다', () => {
  const state = scenario(PROPHECY)
  const player = state.players[0]
  const [first] = player.hand
  const cost = entry => effectiveCardCost(entry, officialCardsById.get(PROPHECY), state, 0)
  const discard = owner => {
    const entry = card(state, FANATIC)
    state.players[owner].hand.push(entry)
    discardHandCard(state, owner, entry.instanceId)
    runEffects(state)
  }
  discard(1)
  assert.equal(cost(first), 8)
  discard(0)
  const second = card(state, PROPHECY)
  player.hand.push(second)
  discard(0)
  assert.deepEqual([cost(first), cost(second)], [6, 7])
  discardHandCard(state, 0, first.instanceId)
  runEffects(state)
  moveCard(state, 0, first.instanceId, { type: 'moveCard', to: 'hand' })
  assert.deepEqual([cost(first), cost(second)], [8, 6])
  for (let i = 0; i < 10; i++) discard(0)
  assert.deepEqual([cost(first), cost(second)], [0, 0])
  const ally = addUnit(state, 0, 'emp-recruit')
  addUnit(state, 1, 'emp-guard')
  const enemy = addUnit(state, 1, 'cult-pilgrim-of-pain')
  player.mana = 0
  const next = play(state, first.instanceId)
  assert.deepEqual(next.players[0].board[0], ally)
  assert.equal(next.players[1].board[0], null)
  assert.equal(next.players[1].board[1].health, enemy.health - 4)
  assert.equal(next.players[0].graveyard.at(-1).handCostReduction, undefined)
})

test('고해성사로 종말의 예언을 뽑아도 직전 버리기는 소급하지 않는다', () => {
  const start = scenario(CONFESSION)
  start.players[0].hand.push(card(start, FANATIC))
  start.players[0].deck.push(card(start, PROPHECY))
  const next = play(start)
  const [prophecy] = next.players[0].hand
  assert.equal(prophecy.cardId, PROPHECY)
  assert.equal(effectiveCardCost(prophecy, officialCardsById.get(PROPHECY), next, 0), 8)
})

test('수상한 주교는 다섯 장부터 강화된다', () => {
  for (const count of [4, 5, 6]) {
    const start = scenario('cult-suspicious-bishop')
    start.players[0].stats.cardsDiscarded = count
    const bishop = play(start).players[0].board[0]
    assert.ok(bishop.tags.includes('taunt'))
    assert.deepEqual([bishop.attack, bishop.health], count >= 5 ? [8, 8] : [5, 5])
  }
})

test('열성적인 포교자는 출전 시 광신도 두 장을 전장에 소환한다', () => {
  const start = scenario(EVANGELIST)
  const next = place(place(play(start), 1), 2)
  const player = next.players[0]
  const [unit] = player.board

  assert.deepEqual([player.mana, unit.attack, unit.health], [6, 2, 4])
  assert.deepEqual(player.board.filter(Boolean).map(entry => entry.cardId), [EVANGELIST, FANATIC, FANATIC])
  assert.deepEqual(player.hand, [])
  assert.deepEqual(player.deck, start.players[0].deck)
  assert.equal(next.pendingSummon, null)
})

test('믿음의 시험은 아군이 있어야 하고 마지막 패로 사용해도 +5/+5를 부여한다', () => {
  const start = scenario(FAITH)
  addUnit(start, 1, 'emp-recruit')
  assert.equal(casts(start).length, 0)
  const ally = addUnit(start, 0, 'emp-guard')
  const player = play(start).players[0]
  assert.deepEqual([player.board[0].attack, player.board[0].health], [ally.attack + 5, ally.health + 5])
  assert.equal(player.stats.cardsDiscarded, undefined)
  assert.equal(player.mana, 6)
})

test('믿음의 시험은 강화 후 남은 패에서 무작위로 한 장만 버리고 그 카드의 효과도 발동한다', () => {
  const start = scenario(FAITH)
  addUnit(start, 0, 'emp-guard')
  start.players[0].hand.push(card(start, 'cult-special-offering'), card(start, 'cult-shaman-yugram'))
  const [action] = casts(start)
  const outcomes = new Set()
  for (const seed of [1, 10000]) {
    start.randomState = seed
    const next = applyBattleAction(start, 0, action)
    assert.deepEqual(next, previewBattleAction(start, 0, seed, action))
    const player = next.players[0]
    const unit = player.board[0]
    assert.equal(player.stats.cardsDiscarded, 1)
    assert.equal(unit.statModifiers[0].source.cardId, FAITH)
    const discarded = next.history.find(entry => entry.kind === 'discard').cardId
    outcomes.add(discarded)
    if (discarded === 'cult-special-offering') assert.deepEqual([unit.attack, unit.health], [8, 10])
    else assert.equal(player.hand.length, 2)
  }
  assert.equal(outcomes.size, 2)
})
