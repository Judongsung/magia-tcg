import assert from 'node:assert/strict'
import test from 'node:test'
import { applyBattleAction } from '../../src/game/battle/index.ts'
import { scenario, addUnit } from '../helpers/scenario.mjs'
import { place, play, plays } from '../helpers/actions.mjs'

test('손패 한도까지 뽑기는 주문을 손에서 뺀 뒤 계산하고 일반 드로우는 넘친 카드를 태운다', () => {
  const refill = scenario('neutral-wandering-para')
  const filled = applyBattleAction(refill, 0, plays(refill)[0])

  assert.equal(filled.players[0].hand.length, 10)
  assert.equal(filled.players[0].deck.length, refill.players[0].deck.length - 10)

  const draw = scenario('neutral-deep-study')
  const player = draw.players[0]

  while (player.hand.length < 10) {
    player.hand.push(player.deck.pop())
  }

  const action = plays(draw).find(a => a.instanceId === player.hand[0].instanceId)
  const after = applyBattleAction(draw, 0, action).players[0]

  assert.equal(after.hand.length, 10)
  assert.deepEqual(after.graveyard.slice(-2), [player.deck.at(-2), player.deck.at(-3)])
})

test('규격 부품 상자는 별개의 부품을 생성하고 손패에서 넘친 사본만 무덤에 보낸다', () => {
  const state = scenario('principia-parts-cache')
  const player = state.players[0]
  const source = player.hand[0]

  while (player.hand.length < 10) {
    player.hand.push(player.deck.pop())
  }
  addUnit(state, 0, 'emp-recruit')

  const cast = plays(state).find(action => action.instanceId === source.instanceId)
  const next = applyBattleAction(state, 0, cast)
  const kept = next.players[0].hand.at(-1)
  const burned = next.players[0].graveyard.at(-1)

  assert.equal(next.players[0].hand.length, 10)
  assert.equal(kept.cardId, 'principia-spare-part')
  assert.equal(burned.cardId, kept.cardId)
  assert.notEqual(kept.instanceId, burned.instanceId)
  assert.equal(next.nextInstanceId, state.nextInstanceId + 2)

  const usePart = plays(next).find(action => action.instanceId === kept.instanceId && action.choices['principia-spare-part'] === 'power')
  const played = applyBattleAction(next, 0, usePart)

  assert.equal(played.players[0].board[0].attack, next.players[0].board[0].attack + 1)
})

test('황실 소집령은 덱을 우선해 기존 사본을 가져오고 실패하면 일반 드로우를 처리한다', () => {
  const state = scenario('emp-royal-summons')
  const player = state.players[0]
  const inDeck = { instanceId: state.nextInstanceId++, cardId: 'emp-pyeonggang' }
  const inGrave = { instanceId: state.nextInstanceId++, cardId: inDeck.cardId }

  player.deck = [inDeck]
  player.graveyard = [inGrave]

  const fromDeck = applyBattleAction(state, 0, plays(state)[0])

  assert.deepEqual(fromDeck.players[0].hand, [inDeck])
  assert.deepEqual(fromDeck.players[0].graveyard[0], inGrave)
  assert.equal(fromDeck.randomState, state.randomState)

  player.deck = []

  const fromGrave = applyBattleAction(state, 0, plays(state)[0])

  assert.deepEqual(fromGrave.players[0].hand, [inGrave])
  assert.equal(fromGrave.players[0].fatigue, 0)

  player.graveyard = []

  const missing = applyBattleAction(state, 0, plays(state)[0])

  assert.equal(missing.players[0].fatigue, 1)
})

test('길거리 버스킹은 후보가 있어야 사용하며 난수는 실행 시에만 소비한다', () => {
  const state = scenario('principia-engineer-heart-busking')
  const player = state.players[0]

  player.deck = []
  assert.deepEqual(plays(state), [])

  for (const cardId of ['principia-engineer-heart-code', 'principia-engineer-heart-rose']) {
    player.deck.push({ instanceId: state.nextInstanceId++, cardId })
  }

  const seed = state.randomState
  const [cast] = plays(state)

  assert.equal(state.randomState, seed)

  const next = applyBattleAction(state, 0, cast)

  assert.deepEqual(new Set(next.players[0].hand), new Set(player.deck))
  assert.notEqual(next.randomState, seed)
  assert.deepEqual(applyBattleAction(state, 0, cast), next)

  while (player.hand.length < 10) {
    player.hand.push({ cardId: 'emp-recruit', instanceId: state.nextInstanceId++ })
  }

  const full = applyBattleAction(state, 0, cast)

  assert.equal(full.players[0].hand.length, 10)
  assert.equal(full.players[0].deck.length, 1)
  assert.equal(full.players[0].graveyard.length, 1)
})

test('사망한 회수 로봇의 생성과 메르카토르의 해골의 지속 공개', () => {
  const state = scenario('neutral-missile')
  const robot = addUnit(state, 1, 'principia-salvage-bot')

  robot.health = 1

  const next = applyBattleAction(state, 0, plays(state)[0])

  assert.equal(next.players[1].hand.at(-1).cardId, 'principia-spare-part')

  const skull = scenario('neutral-mercator-skull')
  const revealed = applyBattleAction(skull, 0, plays(skull)[0])
  const nextTurn = applyBattleAction(revealed, 0, { type: 'end-turn' })

  assert.deepEqual(nextTurn.players.map(player => player.opponentHandRevealed), [true, false])
  assert.equal(skull.players[0].opponentHandRevealed, false)
})

test('군수 병기대장은 제국 신병을 소환한 뒤 덱에서 비용 3 이하의 무작위 하수인 1장을 가져온다', () => {
  const state = scenario('emp-arsenal-ledger')
  const player = state.players[0]
  const card = cardId => ({ cardId, instanceId: state.nextInstanceId++ })
  const excluded = [card('emp-shadow-warrior'), card('neutral-missile')]
  const eligible = [card('emp-guard'), card('emp-medic')]

  player.deck = [...excluded, ...eligible]
  const pending = play(state)

  assert.equal(pending.pendingSummon.cardId, 'emp-recruit')
  assert.deepEqual(pending.players[0].hand, [])
  const next = place(pending, 2)
  const { hand, deck, board } = next.players[0]

  assert.equal(board[2].cardId, 'emp-recruit')
  assert.equal(next.pendingSummon, null)
  assert.notEqual(next.randomState, state.randomState)
  assert.equal(hand.length, 1)
  assert.deepEqual(deck, [...excluded, ...eligible.filter(entry => entry.instanceId !== hand[0].instanceId)])
})

test('군수 병기대장은 가져올 하수인이 없거나 전장이 가득 차도 가능한 효과를 처리한다', () => {
  const state = scenario('emp-arsenal-ledger')
  const player = state.players[0]
  player.deck = ['emp-shadow-warrior', 'neutral-missile'].map(cardId => ({ cardId, instanceId: state.nextInstanceId++ }))

  const summoned = place(play(state), 0).players[0]

  assert.equal(summoned.board[0].cardId, 'emp-recruit')
  assert.deepEqual(summoned.hand, [])
  assert.deepEqual(summoned.deck, player.deck)

  const medic = { cardId: 'emp-medic', instanceId: state.nextInstanceId++ }
  player.deck.push(medic)
  for (let slot = 0; slot < player.board.length; slot++) addUnit(state, 0, 'emp-guard')

  const full = play(state)

  assert.equal(full.pendingSummon, null)
  assert.deepEqual(full.players[0].hand, [medic])
})

test('탐색으로 얻은 사본의 할인과 최저 비용이 사용 판정과 마나 지불에 같이 적용된다', () => {
  const state = scenario('emp-arsenal-ledger')
  const player = state.players[0]
  const discounted = { cardId: 'emp-supply-quartermaster', instanceId: state.nextInstanceId++, costAdjustment: -3, minimumCost: 1 }

  player.deck = [discounted]

  const searched = place(play(state), 1)

  assert.deepEqual(searched.players[0].hand, [discounted])
  searched.players[0].mana = 0
  assert.deepEqual(plays(searched), [])
  searched.players[0].mana = 1

  const played = applyBattleAction(searched, 0, plays(searched)[0])

  assert.equal(played.players[0].mana, 0)
  assert.equal(played.players[0].board[0].instanceId, discounted.instanceId)
})
