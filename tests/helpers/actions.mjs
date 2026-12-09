import assert from 'node:assert/strict'
import { applyBattleAction, legalBattleActions } from '../../src/game/battle/index.ts'

export function plays(state) {
  return legalBattleActions(state, 0).filter(action => ['cast', 'mana-token', 'summon'].includes(action.type))
}

export function place(state, slot) {
  return applyBattleAction(state, state.pendingSummon.controller, { type: 'place-summon', slot })
}

export function play(state, instanceId = state.players[0].hand[0].instanceId, slot) {
  const action = legalBattleActions(state, 0).find(candidate => candidate.instanceId === instanceId
    && (slot === undefined || candidate.slot === slot))

  assert.ok(action)

  return applyBattleAction(state, 0, action)
}

export function pass(state) {
  return applyBattleAction(state, state.active, { type: 'end-turn' })
}
