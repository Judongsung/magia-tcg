import assert from 'node:assert/strict'
import test from 'node:test'
import { applyBattleAction, legalBattleActions, previewBattleAction } from '../../src/game/battle/index.ts'
import { placeUnit } from '../../src/game/battle/board/board.ts'
import { discardHandCard, moveCard } from '../../src/game/battle/board/zones.ts'
import { runEffects } from '../../src/game/battle/resolution/runEffects.ts'
import { pass, play } from '../helpers/actions.mjs'
import { addUnit, scenario } from '../helpers/scenario.mjs'

const OFFERING = 'cult-special-offering'
const YUGRAM = 'cult-shaman-yugram'
const PROJECT = 'cult-altar-project'
const GOD = 'cult-false-god'
const FESTIVAL = 'cult-frenzied-festival'

function card(state, cardId) {
  return { cardId, instanceId: state.nextInstanceId++ }
}

function discards(state) {
  return state.history.filter(entry => entry.kind === 'discard')
}

test('거짓된 신은 실제로 버린 카드 수만큼 키워드를 얻고 특별한 제물은 그 신과 모든 아군을 강화한다', () => {
  const state = scenario(GOD)
  const player = state.players[0]
  const ally = addUnit(state, 0, 'emp-guard')
  const enemy = addUnit(state, 1, 'emp-recruit')
  const yugram = card(state, YUGRAM)
  player.hand.push(card(state, OFFERING), yugram, card(state, OFFERING))
  player.mana = 5
  const action = legalBattleActions(state, 0).find(a => a.instanceId === player.hand[0].instanceId
    && a.slot === 1 && Object.values(a.choices).every(value => typeof value === 'number'))
  const next = applyBattleAction(state, 0, action)
  const after = next.players[0]
  const [guard, god] = after.board

  assert.deepEqual(previewBattleAction(state, 0, state.randomState, action), next)
  assert.deepEqual([guard.attack, guard.health], [ally.attack + 2, ally.health + 2])
  assert.deepEqual([god.attack, god.health], [5, 6])
  assert.equal(god.permanentTags.length, 3)
  assert.deepEqual(next.players[1].board[0], enemy)
  assert.deepEqual(after.hand, [yugram])
  assert.deepEqual(after.graveyard.map(entry => entry.cardId), [OFFERING, OFFERING])
  assert.equal(after.stats.cardsDiscarded, 3)
  assert.deepEqual(discards(next).map(entry => entry.cardId), [OFFERING, YUGRAM, OFFERING])
})

test('공물은 유그람 원본을 회수한 뒤 두 장을 뽑고 광신도를 생성하며 버린 수는 한 번만 기록한다', () => {
  const state = scenario('cult-offering')
  const yugram = { ...card(state, YUGRAM), costAdjustment: 1 }
  state.players[0].hand.push(yugram)
  const next = play(state)
  const player = next.players[0]

  assert.deepEqual(player.hand.slice(0, -1), [yugram, ...state.players[0].deck.slice(-2).reverse()])
  assert.equal(player.hand.at(-1).cardId, 'cult-fanatic')
  assert.deepEqual(player.graveyard, state.players[0].hand.slice(0, 1))
  assert.equal(player.stats.cardsDiscarded, 1)
  assert.equal(discardHandCard(next, 1, yugram.instanceId), false)
  assert.equal(discardHandCard(next, 0, player.graveyard[0].instanceId), false)
  assert.equal(discards(next).length, 1)
})

test('사이비 제단 건설은 착수 이후에만 세고 같은 유그람을 5회 버려도 거짓된 신을 한 번만 생성한다', () => {
  const state = scenario(PROJECT)
  const yugram = card(state, YUGRAM)
  const god = card(state, GOD)
  state.players[0].deck = [god]
  state.players[0].hand.push(yugram)
  discardHandCard(state, 0, yugram.instanceId)
  runEffects(state)
  const started = play(state)
  const player = started.players[0]
  const initialDeck = [...player.deck]
  const fanatics = player.deck.filter(entry => entry.cardId === 'cult-fanatic')

  assert.equal(fanatics.length, 3)
  assert.equal(new Set(fanatics.map(entry => entry.instanceId)).size, 3)
  assert.equal(player.project.baseline, 1)
  for (let count = 1; count <= 6; count++) {
    assert.equal(discardHandCard(started, 0, yugram.instanceId), true)
    assert.equal(discardHandCard(started, 0, yugram.instanceId), false)
    runEffects(started)
    assert.equal(player.project.progress, Math.min(count, 5))
    assert.equal(player.project.completed, count >= 5)
    assert.equal(player.hand.filter(entry => entry.instanceId === yugram.instanceId).length, 1)
    assert.equal(player.hand.filter(entry => entry.cardId === GOD).length, Number(count >= 5))
  }
  assert.notEqual(player.hand.find(entry => entry.cardId === GOD).instanceId, god.instanceId)
  assert.deepEqual(player.deck, initialDeck)
  assert.deepEqual(player.deck.filter(entry => entry.cardId === GOD), [god])
  assert.equal(started.history.filter(entry => entry.kind === 'projectComplete').length, 1)
  assert.equal(player.stats.cardsDiscarded, 7)
})

test('축제의 턴 종료 버리기로 제단을 완료하면 덱에 거짓된 신이 없어도 드로우 없이 생성한다', () => {
  const start = play(scenario(PROJECT))
  const player = start.players[0]
  const god = card(start, GOD)
  player.graveyard.push(god)
  player.stats.cardsDiscarded = 3
  player.hand.push(card(start, FESTIVAL))
  player.deck = [card(start, OFFERING)]
  const before = play(start)
  const next = pass(before)
  const after = next.players[0]

  assert.deepEqual(after.hand.map(entry => entry.cardId), [GOD])
  assert.notEqual(after.hand[0].instanceId, god.instanceId)
  assert.deepEqual(after.deck, player.deck)
  assert.ok(after.graveyard.some(entry => entry.instanceId === god.instanceId))
  assert.equal(after.project.completed, true)
  assert.equal(after.stats.cardsDiscarded, 6)
  const events = next.history.slice(before.history.length)
  assert.ok(!events.some(entry => entry.kind === 'draw' && entry.owner === 0))
  assert.equal(discards(next).length, 3)
  assert.equal(pass(next).players[0].stats.cardsDiscarded, 6)
})

test('엔지니어 하트 코드의 선택 버리기도 반응을 한 번만 발동한다', () => {
  const state = scenario(YUGRAM)
  const [yugram] = state.players[0].hand
  for (const [slot, name] of [[1, 'spark'], [2, 'anchor'], [4, 'code']]) {
    placeUnit(state, 0, slot, card(state, 'principia-engineer-heart-' + name))
  }
  const pending = pass(state)
  const choice = legalBattleActions(pending, 0).find(action => Object.values(action.choices).includes(yugram.instanceId))
  const next = applyBattleAction(pending, 0, choice)

  assert.equal(next.active, 1)
  assert.equal(next.players[0].stats.cardsDiscarded, 1)
  assert.deepEqual(next.players[0].hand.at(-1), yugram)
  assert.equal(discards(next).length, 1)
})

test('연소로 유그람을 버리면 패에 돌아와도 마나와 제단 진행도를 한 번씩 얻는다', () => {
  const start = play(scenario(PROJECT))
  const player = start.players[0]
  const yugram = card(start, YUGRAM)
  player.mana = 0
  player.hand.push(card(start, 'krapadila-flame-awakening'), yugram)
  const next = play(start)
  const after = next.players[0]

  assert.deepEqual(after.hand, [yugram])
  assert.equal(after.mana, 1)
  assert.equal(after.project.progress, 1)
  assert.equal(after.stats.cardsDiscarded, 1)
  assert.equal(discards(next).length, 1)
})

test('패 초과, 카드 사용, 불씨 소모와 전장에서 무덤으로 이동하는 효과는 버리기가 아니다', () => {
  const state = scenario(FESTIVAL)
  const player = state.players[0]
  player.hand.push(...Array.from({ length: 9 }, () => card(state, 'emp-guard')))
  const unit = addUnit(state, 0, 'emp-recruit')
  const next = play(state)

  assert.deepEqual(next.players[0].board[0], unit)
  assert.equal(next.players[0].graveyard.length, 3)
  assert.ok(next.players[0].graveyard.every(entry => !entry.discardAtTurnEnd))
  assert.ok(moveCard(next, 0, unit.instanceId, { type: 'moveCard', to: 'graveyard' }))
  assert.equal(next.players[0].stats.cardsDiscarded, undefined)
  assert.equal(discards(next).length, 0)

  const fuel = scenario('krapadila-defiled-bastard')
  fuel.players[0].hand.push(card(fuel, 'krapadila-undying-ember'))
  const feed = legalBattleActions(fuel, 0).find(action => action.choices?.['krapadila-defiled-bastard'] === 'feed-ember')
  const used = applyBattleAction(fuel, 0, feed)
  assert.equal(used.players[0].hand.length, 0)
  assert.equal(used.players[0].stats.cardsDiscarded, undefined)
  assert.equal(discards(used).length, 0)
})
