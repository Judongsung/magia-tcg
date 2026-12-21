import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { gunzipSync } from 'node:zlib'
import { policyStrategy } from '../../scripts/ai-training/policy/strategy.ts'
import { decks } from '../../src/catalog/decks/index.ts'
import { chooseDefaultAction } from '../../src/game/ai/gameplay.ts'
import { placeUnit } from '../../src/game/battle/board/board.ts'
import { applyBattleAction, legalBattleActions } from '../../src/game/battle/index.ts'
import { createSimulationBattle } from '../../src/game/battle/setup/setup.ts'

// Run directly with a checkpoint path to apply the same behavioral tests to a candidate policy.
const checkpoint = process.argv[2]
const choose = checkpoint ? loadPolicy(checkpoint) : chooseDefaultAction

function loadPolicy(path) {
  const bytes = readFileSync(path)

  return policyStrategy(JSON.parse(path.endsWith('.gz') ? gunzipSync(bytes) : bytes))
}

function opening(left, right, seed, startingPlayer, replacements = [[], []]) {
  const pair = [left, right].map(id => decks.find(deck => deck.id === id))
  let state = createSimulationBattle(pair, seed, startingPlayer)

  for (const owner of [0, 1]) {
    const replace = state.players[owner].hand.filter(card => replacements[owner].includes(card.cardId))
      .map(card => card.instanceId)

    state = applyBattleAction(state, owner, { type: 'mulligan', replace })
  }

  return state
}

function entry(state, cardId) {
  return { cardId, instanceId: state.nextInstanceId++ }
}

test('첫 턴에 다른 수가 없으면 입회 추천서로 패를 순환한다', () => {
  // E10 evaluation match 884. Freeze the mulligan independently of the policy under test.
  const state = opening('hellfire-joshua', 'npc-b1237fce-a982-43cd-94dc-520cd44482f3', 1870317079, 1,
    [['principia-doll-street'], ['tower-moses']])
  const player = state.players[1]
  const card = player.hand.find(card => card.cardId === 'association-recommendation')
  const options = legalBattleActions(state, 1).filter(action => action.type !== 'surrender')
  const action = choose(state, 1)

  assert.deepEqual(options.map(option => option.type).sort(), ['cast', 'end-turn'])
  assert.equal(action.type, 'cast')
  assert.equal(action.instanceId, card.instanceId)
  const next = applyBattleAction(state, 1, action).players[1]

  assert.equal(next.deck.length, player.deck.length - 1)
  assert.equal(next.hand.length, player.hand.length)
})

test('빈 덱에서 심층 탐구의 세 번의 탈진으로 패배하면 턴을 넘긴다', () => {
  const state = opening('deck-empire', 'deck-tower', 44, 1)
  const player = state.players[1]
  const spell = entry(state, 'neutral-deep-study')

  state.turn = 15
  player.hand = [spell]
  player.deck = []
  player.powerUsed = true
  player.mana = 5
  player.maxMana = 8
  player.health = 6
  const loss = applyBattleAction(state, 1, { type: 'cast', instanceId: spell.instanceId })

  assert.equal(loss.result.winner, 0)
  assert.equal(loss.result.reason, 'fatigue')
  const action = choose(state, 1)

  assert.equal(action.type, 'end-turn')
  assert.equal(applyBattleAction(state, 1, action).result, null)
})

test('혈월의 집행자로 먼저 공격해 흡혈하고 살아남은 집행자를 재초대장으로 희생한다', () => {
  // Reconstruct the tactical choice without storing the player's recording or hidden cards.
  const state = opening('deck-empire', 'npc-85b75421-7536-4564-8832-d5e1293fc9fc', 44, 0)
  const player = state.players[1]
  const executor = entry(state, 'bloodline-bloodmoon-executor')
  const invitation = entry(state, 'bloodline-reinvitation')
  const natalia = entry(state, 'bloodline-natalia')

  state.turn = 16
  state.active = 1
  player.health = 16
  player.mana = 8
  player.maxMana = 8
  player.hand = [
    entry(state, 'bloodline-blood-oath'), entry(state, 'bloodline-return'), entry(state, 'bloodline-red-procession'),
    entry(state, 'bloodline-night-banquet'), entry(state, 'bloodline-blood-oath'), invitation, entry(state, 'bloodline-return'), executor,
  ]
  player.graveyard = [natalia]
  state.players[0].health = 25
  placeUnit(state, 0, 0, entry(state, 'emp-nagne-duo'), { baseAttack: 4, baseHealth: 3 })
  placeUnit(state, 0, 1, entry(state, 'emp-vanguard'), { baseAttack: 2, baseHealth: 1 })
  for (const slot of [2, 3]) {
    placeUnit(state, 0, slot, entry(state, 'emp-guard'), { baseAttack: 3, baseHealth: 5 })
  }
  placeUnit(state, 0, 4, entry(state, 'emp-recruit'), { baseAttack: 2, baseHealth: 3 })
  placeUnit(state, 0, 5, entry(state, 'emp-recruit'), { baseAttack: 2, baseHealth: 2 })

  const ready = applyBattleAction(state, 1, { type: 'summon', instanceId: executor.instanceId, slot: 0 })
  const attack = choose(ready, 1)

  assert.equal(attack.type, 'attack')
  assert.equal(attack.attackerId, executor.instanceId)
  const after = applyBattleAction(ready, 1, attack)

  assert.equal(after.players[1].health, 19)
  assert.equal(after.players[1].board[0].health, 3)
  const sacrifice = choose(after, 1)

  assert.deepEqual(sacrifice, { type: 'cast', instanceId: invitation.instanceId, choices: { offering: executor.instanceId } })
  const pending = applyBattleAction(after, 1, sacrifice)
  const revived = applyBattleAction(pending, 1, choose(pending, 1))

  assert.ok(revived.players[1].board.some(unit => unit?.instanceId === natalia.instanceId))
})
