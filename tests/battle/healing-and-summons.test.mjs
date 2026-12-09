import assert from 'node:assert/strict'
import test from 'node:test'
import { applyBattleAction, legalBattleActions } from '../../src/game/battle/index.ts'
import { scenario, addUnit } from '../helpers/scenario.mjs'
import { plays, place } from '../helpers/actions.mjs'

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
  assert.equal(done.repairsPerformed, 3)
  assert.equal(done.hand.length, 1)
})

test('공성 절차 개시 도중 황제의 등장 피해를 받아도 봉합 대상은 주문 사용 시점에 고정된다', () => {
  const state = scenario('principia-siege-protocol')
  const healthy = addUnit(state, 0, 'emp-guard')
  const injured = addUnit(state, 0, 'emp-guard')
  const emperor = addUnit(state, 1, 'emp-emperor-martial')

  injured.health--
  emperor.health = 2

  const result = applyBattleAction(state, 0, plays(state)[0])
  const done = result.players[0]

  assert.equal(result.pendingSummon, null)

  assert.equal(done.board[0].health, healthy.maxHealth - 1)
  assert.equal(done.board[1].health, injured.maxHealth)
  assert.equal(done.repairsPerformed, 2)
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

test('야간 양산은 비용을 한 번 내고 각 자리를 선택한 뒤 기존 자동인형만 강화한다', () => {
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
  const second = place(first, 2)

  assert.equal(second.players[0].board[0].attack, doll.attack)
  assert.throws(() => place(second, 2), /Illegal battle action/)

  const done = place(second, 3)
  const board = done.players[0].board

  assert.deepEqual(place(JSON.parse(JSON.stringify(second)), 3), done)
  assert.equal(done.pendingSummon, null)
  assert.equal(done.players[0].mana, 5)
  assert.deepEqual([board[0].attack, board[0].health], [doll.attack + 1, doll.health + 1])
  assert.deepEqual(board[1], recruit)
  assert.deepEqual([5, 2, 3].map(slot => board[slot].instanceId), [0, 1, 2].map(i => state.nextInstanceId + i))

  for (const slot of [5, 2, 3]) {
    assert.deepEqual([board[slot].cardId, board[slot].attack, board[slot].health], ['principia-clockwork-doll', 2, 2])
    assert.equal(board[slot].summonedTurn, state.turn)
  }
})

test('소환할 칸이 부족하면 가능한 만큼 배치하고 후속 효과를 한 번 실행한다', () => {
  const state = scenario('tower-trickster-commotion')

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
