import assert from 'node:assert/strict'
import test from 'node:test'
import { applyBattleAction, legalBattleActions } from '../../src/game/battle/index.ts'
import { placeUnit } from '../../src/game/battle/board/board.ts'
import { moveCard } from '../../src/game/battle/board/zones.ts'
import { collectDeaths, markUnitForDeath } from '../../src/game/battle/combat/deaths.ts'
import { runEffects } from '../../src/game/battle/resolution/runEffects.ts'
import { pass, place, play } from '../helpers/actions.mjs'
import { addUnit, scenario } from '../helpers/scenario.mjs'

const HANNA = 'hanna-trickster'

function summonHanna(state, victim) {
  const entered = play(state)
  const choice = legalBattleActions(entered, 0).find(action => action.choices?.hannaVictim === victim.instanceId)
  assert.ok(choice)

  return applyBattleAction(entered, 0, choice)
}

function killHanna(state) {
  markUnitForDeath(state.players[0].board[0])
  collectDeaths(state)
  runEffects(state)
  assert.ok(state.players[0].exile.some(entry => entry.cardId === HANNA))
}

test('한나는 8마나 5/3 은신 하수인이며 등장 시 비용 6 이하 적 중 한 장만 선택한다', () => {
  const state = scenario(HANNA)
  const six = addUnit(state, 1, 'principia-engineer-heart-rose')
  const cheap = addUnit(state, 1, 'emp-guard')
  addUnit(state, 1, 'neutral-armored-champion')
  state.players[0].mana = 7
  assert.ok(!legalBattleActions(state, 0).some(action => action.type === 'summon'))
  state.players[0].mana = 8

  const entered = play(state)
  const player = entered.players[0]
  assert.equal(player.mana, 0)
  assert.deepEqual([player.board[0].attack, player.board[0].health], [5, 3])
  assert.ok(player.board[0].tags.includes('stealth'))
  const choices = legalBattleActions(entered, 0).filter(action => action.type === 'select-effect')
  assert.deepEqual(choices.map(action => Object.values(action.choices)), [[six.instanceId], [cheap.instanceId]])
  const done = applyBattleAction(entered, 0, choices[0])
  assert.equal(done.pendingChoice, null)
  assert.deepEqual(done.players[1].exile.map(card => card.instanceId), [six.instanceId])
  assert.equal(done.players[1].exile[0].returnTurn, state.turn + 2)
})

test('한나가 복귀 전에 죽으면 적은 원래 일정대로 돌아오고 한나는 퇴장한다', () => {
  const state = scenario(HANNA)
  const victim = addUnit(state, 1, 'emp-guard')
  const next = pass(summonHanna(state, victim))
  killHanna(next)
  const before = pass(next)
  assert.equal(before.players[1].exile[0].returnTurn, state.turn + 2)
  assert.equal(pass(before).players[1].board[0].instanceId, victim.instanceId)
})

test('한나는 이미 임시 유폐된 적의 복귀도 취소하며 이후 죽어도 예약이 되살아나지 않는다', () => {
  const state = scenario(HANNA)
  const [me, enemy] = state.players
  const ally = { cardId: 'emp-recruit', instanceId: state.nextInstanceId++, returnTurn: state.turn + 2 }
  const victim = { cardId: 'emp-guard', instanceId: state.nextInstanceId++, returnTurn: state.turn + 1 }
  me.exile.push(ally)
  enemy.exile.push(victim)

  const entered = play(state)
  assert.equal(entered.pendingChoice, null)
  const blocked = pass(entered)
  assert.equal(blocked.players[1].exile[0].instanceId, victim.instanceId)
  assert.equal(blocked.players[1].exile[0].returnTurn, undefined)
  const next = pass(blocked)
  assert.ok(next.players[0].board.some(unit => unit?.instanceId === ally.instanceId))
  killHanna(next)
  const after = pass(next)
  assert.equal(after.players[1].exile[0].instanceId, victim.instanceId)
  assert.ok(moveCard(after, 1, victim.instanceId, { to: 'hand', allowExileRecovery: true }))
})

test('대소동으로 복귀가 미뤄졌다면 원래 복귀 턴의 한나는 영향을 주지 않는다', () => {
  const state = scenario(HANNA)
  const victim = addUnit(state, 1, 'emp-guard')
  const spell = { cardId: 'tower-trickster-commotion', instanceId: state.nextInstanceId++ }
  state.players[0].hand.push(spell)
  const delayed = place(play(summonHanna(state, victim), spell.instanceId), 1)
  const original = pass(pass(pass(delayed)))
  assert.equal(original.players[1].exile[0].returnTurn, state.turn + 4)
  killHanna(original)
  assert.equal(pass(pass(original)).players[1].board[0].instanceId, victim.instanceId)
})

test('고유 오라가 비활성화된 한나는 적의 복귀를 막지 않는다', () => {
  const state = scenario(HANNA)
  placeUnit(state, 0, 0, state.players[0].hand.pop(), { suppressIntrinsicAuras: true })
  const victim = { cardId: 'emp-guard', instanceId: state.nextInstanceId++, returnTurn: state.turn + 1 }
  state.players[1].exile.push(victim)
  assert.equal(pass(state).players[1].board[0].instanceId, victim.instanceId)
})
