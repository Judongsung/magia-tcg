import assert from 'node:assert/strict'
import test from 'node:test'
import { applyBattleAction, legalBattleActions } from '../../src/game/battle/index.ts'
import { cardsById } from '../../src/game/cards/registry.ts'
import { randomIndex } from '../../src/game/battle/random.ts'
import { scenario, addUnit } from '../helpers/scenario.mjs'
import { play, plays, place } from '../helpers/actions.mjs'
import { queueTrigger } from '../../src/game/battle/resolution/events.ts'
import { runEffects } from '../../src/game/battle/resolution/runEffects.ts'

test('2인조 나그네는 패에서 얻은 강화까지 반영해 기존 나그네 토큰을 한 장 소환한다', () => {
  const state = scenario('emp-nagne-duo')
  state.players[0].hand[0].statModifiers = [{ attack: 3, health: 2 }]
  const result = place(play(state), 1)
  const [duo, token] = result.players[0].board

  assert.equal(token.cardId, 'emp-nagne')
  assert.deepEqual([duo.attack, duo.health, token.attack, token.maxHealth], [5, 4, 5, 4])
  assert.equal(result.pendingSummon, null)
})

test('등장 시 능력치 복사는 효과 처리 시점의 현재 생명력과 공격력 0을 보존한다', () => {
  const state = scenario('emp-nagne-duo')
  const duo = addUnit(state, 0, 'emp-nagne-duo')
  duo.attack = 0
  duo.health = 1
  queueTrigger(state, 0, duo, 'onEnter')
  runEffects(state)
  duo.attack = 3

  const token = place(state, 1).players[0].board[1]
  assert.deepEqual([token.attack, token.health, token.maxHealth], [0, 1, 1])
})

test('전선 용접기사는 실제 수복량만 기록하고 수복에 성공한 경우에만 드로우한다', () => {
  const state = scenario('principia-field-welder')
  const ally = addUnit(state, 0, 'emp-guard', ['stealth'])
  const immune = addUnit(state, 0, 'emp-recruit', ['immune'])
  const enemy = addUnit(state, 1, 'emp-recruit')

  immune.health--
  enemy.health--

  const withoutTarget = applyBattleAction(state, 0, plays(state)[0])

  assert.equal(withoutTarget.players[0].repairsPerformed, 0)
  assert.equal(withoutTarget.players[0].hand.length, 0)
  assert.equal(withoutTarget.players[0].deck.length, state.players[0].deck.length)

  ally.health--

  const actions = plays(state)
  const repaired = applyBattleAction(state, 0, actions[0]).players[0]

  assert.ok(actions.every(action => action.choices.weldTarget === ally.instanceId))
  assert.equal(repaired.board[0].health, ally.maxHealth)
  assert.equal(repaired.repairsPerformed, 1)
  assert.deepEqual(repaired.hand, [state.players[0].deck.at(-1)])
  assert.equal(repaired.board[1].health, immune.health)
  assert.throws(() => applyBattleAction(state, 0, { ...actions[0], choices: { weldTarget: enemy.instanceId } }))
})

test('모신의 대직조는 최대 생명력과 현재 생명력을 함께 강화한 뒤 부족한 만큼 봉합한다', () => {
  const state = scenario('seria-grand-weaving')
  const guard = addUnit(state, 0, 'emp-guard')
  const recruit = addUnit(state, 0, 'emp-recruit')

  guard.health -= 3
  recruit.health--

  const pending = applyBattleAction(state, 0, plays(state)[0])
  const done = place(place(pending, 4), 2).players[0]

  assert.deepEqual([done.board[0].health, done.board[0].maxHealth], [5, 6])
  assert.deepEqual([done.board[1].health, done.board[1].maxHealth], [4, 4])
  for (const slot of [4, 2]) assert.deepEqual([done.board[slot].attack, done.board[slot].health], [2, 4])
  assert.equal(done.repairsPerformed, 3)
  assert.equal(done.hand.length, 1)
})

test('공성 절차 개시는 황제의 등장 피해로 새로 다친 아군도 봉합한다', () => {
  const state = scenario('principia-siege-protocol')
  const healthy = addUnit(state, 0, 'emp-guard')
  const injured = addUnit(state, 0, 'emp-guard')
  const emperor = addUnit(state, 1, 'emp-emperor-martial')

  injured.health--
  emperor.health = 2

  const result = applyBattleAction(state, 0, plays(state)[0])
  const done = result.players[0]

  assert.equal(result.pendingSummon, null)

  assert.equal(done.board[0].health, healthy.maxHealth)
  assert.equal(done.board[1].health, injured.maxHealth)
  assert.equal(done.repairsPerformed, 3)
})

test('아군이 다치지 않아도 모신의 봉합은 카드를 뽑고 전술 전환의 수습 선택지는 닫힌다', () => {
  const state = scenario('seria-mending')
  const done = applyBattleAction(state, 0, plays(state)[0]).players[0]

  assert.deepEqual(done.hand, [state.players[0].deck.at(-1)])
  assert.equal(done.repairsPerformed, 0)

  const pivot = scenario('neutral-tactical-pivot')
  const ally = addUnit(pivot, 0, 'emp-guard')

  assert.deepEqual(plays(pivot), [])
  ally.health = 1

  const [recovery] = plays(pivot)
  const result = applyBattleAction(pivot, 0, recovery).players[0]

  assert.equal(recovery.choices['neutral-tactical-pivot'], 'recovery')
  assert.equal(result.board[0].health, ally.maxHealth)
  assert.equal(result.repairsPerformed, 3)
})

test('야간 양산은 비용을 한 번 내고 각 자리를 선택한 뒤 새 자동인형과 기존 자동인형을 함께 강화한다', () => {
  const state = scenario('principia-mass-automata')
  const doll = addUnit(state, 0, 'principia-clockwork-doll', ['automaton'])
  const recruit = addUnit(state, 0, 'emp-recruit')
  const [cast] = plays(state)
  const pending = applyBattleAction(state, 0, cast)

  assert.equal(pending.players[0].mana, 5)
  assert.deepEqual(pending.players[0].hand, [])
  assert.equal(pending.players[0].graveyard.at(-1).instanceId, cast.instanceId)
  assert.deepEqual(legalBattleActions(pending, 1), [])
  assert.deepEqual(legalBattleActions(pending, 0).map(action => action.slot), [2, 3, 4, 5])
  assert.throws(() => place(pending, 0), /Illegal battle action/)
  assert.throws(() => applyBattleAction(pending, 1, { type: 'place-summon', slot: 5 }), /Illegal battle action/)
  assert.throws(() => applyBattleAction(pending, 0, { type: 'end-turn' }), /Illegal battle action/)

  const first = place(pending, 5)

  assert.equal(first.players[0].board[0].attack, doll.attack)
  assert.throws(() => place(first, 5), /Illegal battle action/)

  const done = place(first, 2)
  const board = done.players[0].board

  assert.deepEqual(place(JSON.parse(JSON.stringify(first)), 2), done)
  assert.equal(done.pendingSummon, null)
  assert.equal(done.players[0].mana, 5)
  assert.deepEqual([board[0].attack, board[0].health], [doll.attack + 1, doll.health + 1])
  assert.deepEqual(board[1], recruit)
  assert.equal(first.history.find(entry => entry.kind === 'play').targets, undefined)
  const log = done.history.find(entry => entry.kind === 'play')
  assert.deepEqual(log.targetIds, [0, 2, 5].map(slot => board[slot].instanceId))
  assert.deepEqual(log.targets.map(target => target.id), Array(3).fill(doll.cardId))
  assert.deepEqual([5, 2].map(slot => board[slot].instanceId), [state.nextInstanceId, state.nextInstanceId + 1])

  for (const slot of [5, 2]) {
    assert.deepEqual([board[slot].cardId, board[slot].attack, board[slot].health], ['principia-clockwork-doll', 3, 3])
    assert.equal(board[slot].summonedTurn, state.turn)
  }
})

test('황제 친정과 천하 무인대회는 빈 전장에 소환한 하수인도 강화한다', () => {
  for (const [id, attack, health, draws] of [['emp-imperial-campaign', 3, 5, 1], ['emp-grand-tournament', 2, 3, 0]]) {
    const state = scenario(id)
    const pending = applyBattleAction(state, 0, plays(state)[0])
    const player = place(place(pending, 3), 1).players[0]

    for (const slot of [3, 1]) assert.deepEqual([player.board[slot].attack, player.board[slot].health], [attack, health])
    assert.equal(player.hand.length, draws)
  }
})

test('무작위 강화는 마지막 소환이 끝난 뒤 한 번만 추첨하고 실제 대상만 기록한다', () => {
  const card = { ...cardsById.get('principia-mass-automata'), id: 'test-random-after-summon' }
  card.effects = [{ ...card.effects[0], amount: 3 }, { ...card.effects[1], target: 'randomFriendlyUnit' }]
  const state = scenario(card.id, undefined, [card])
  const pending = place(place(applyBattleAction(state, 0, plays(state)[0]), 0), 1)
  const expected = { randomState: state.randomState }
  const slot = randomIndex(expected, 3)

  assert.equal(pending.randomState, state.randomState)
  const done = place(pending, 2)
  const board = done.players[0].board

  assert.equal(done.randomState, expected.randomState)
  assert.deepEqual(board.slice(0, 3).map(unit => unit.attack), [0, 1, 2].map(i => i === slot ? 3 : 2))
  assert.deepEqual(done.history.find(entry => entry.kind === 'play').targetIds, [board[slot].instanceId])
})

test('손패 무작위 비용 감소는 공용 대상 추첨 결과를 그대로 사용한다', () => {
  const card = { ...cardsById.get('principia-mass-automata'), id: 'test-random-hand-cost' }
  card.effects = [{ trigger: 'onPlay', type: 'reduceRandomHandCost', target: 'randomFriendlyHandCard', amount: 1 }]
  const state = scenario(card.id, undefined, [card])
  const expected = { randomState: state.randomState }
  const index = randomIndex(expected, 2)

  for (const cardId of ['emp-guard', 'emp-recruit']) state.players[0].hand.push({ cardId, instanceId: state.nextInstanceId++ })

  const done = applyBattleAction(state, 0, plays(state)[0])
  const hand = done.players[0].hand

  assert.equal(done.randomState, expected.randomState)
  assert.equal(hand[index].costAdjustment, -1)
  assert.equal(hand[1 - index].costAdjustment, undefined)
  assert.deepEqual(done.history.find(entry => entry.kind === 'play').targetIds, [hand[index].instanceId])
})

test('소환할 칸이 부족하면 가능한 만큼 배치하고 후속 효과를 한 번 실행한다', () => {
  const spell = {
    id: 'test-summon-then-draw', type: 'spell', faction: 'tower', cost: 3, tags: [],
    effects: [
      { trigger: 'onPlay', type: 'summon', cardId: 'tower-trickster-rabbit', amount: 4, side: 'enemy', optionalTarget: true },
      { trigger: 'onPlay', type: 'draw', amount: 2 },
    ],
  }
  const state = scenario(spell.id, undefined, [spell])

  while (state.players[1].board.filter(unit => !unit).length > 1) {
    addUnit(state, 1, 'emp-recruit')
  }

  const pending = applyBattleAction(state, 0, plays(state)[0])

  assert.equal(pending.pendingSummon.controller, 0)
  assert.equal(pending.pendingSummon.boardOwner, 1)
  assert.equal(pending.players[0].hand.length, 0)

  const done = place(pending, 5)

  assert.equal(done.players[1].board[5].cardId, 'tower-trickster-rabbit')
  assert.equal(done.nextInstanceId, state.nextInstanceId + 1)
  assert.equal(done.players[0].hand.length, 2)
  assert.equal(done.pendingSummon, null)

  addUnit(state, 1, 'emp-recruit')

  const full = applyBattleAction(state, 0, plays(state)[0])

  assert.equal(full.pendingSummon, null)
  assert.equal(full.players[0].hand.length, 2)
  assert.equal(full.nextInstanceId, state.nextInstanceId)

  const mandatory = scenario('principia-assembly-shift')

  while (mandatory.players[0].board.includes(null)) addUnit(mandatory, 0, 'emp-recruit')
  assert.deepEqual(plays(mandatory), [])
})

test('동시에 죽은 두 황제는 상대 차례에도 한 번만 변신하고 새 황제의 등장 피해가 적용된다', () => {
  const state = scenario('emp-volley')
  const ally = addUnit(state, 0, 'emp-recruit')

  for (let copy = 0; copy < 2; copy++) {
    const emperor = addUnit(state, 1, 'emp-emperor-martial')

    emperor.health = 3
  }

  const done = applyBattleAction(state, 0, plays(state)[0])

  assert.equal(done.active, 0)
  assert.equal(done.players[1].graveyard.length, 2)
  assert.equal(done.pendingSummon, null)
  assert.deepEqual(applyBattleAction(state, 0, plays(state)[0]), done)
  assert.ok(done.players[1].board.some(unit => unit?.cardId === 'emp-emperor-arcane'))
  assert.equal(done.players[1].board.filter(Boolean).length, 1)
  assert.equal(done.players[0].board[0].health, ally.health - 1)
  assert.deepEqual(done.players[0].usedSummonKeys, [])
})

test('앞선 피해로 패배하면 뒤의 소환은 위치를 요청하지 않는다', () => {
  const state = scenario('bloodline-crimson-rite')

  state.players[0].health = 4

  const done = applyBattleAction(state, 0, plays(state)[0])

  assert.equal(done.result.winner, 1)
  assert.equal(done.pendingSummon, null)
  assert.equal(done.nextInstanceId, state.nextInstanceId)
})
