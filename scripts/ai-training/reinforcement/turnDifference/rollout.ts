import assert from 'node:assert/strict'
import { BATTLE_EVENT } from '../../../../src/constants/battle/events.ts'
import { BATTLE_ACTION, BATTLE_FIELD, HERO_TARGET } from '../../../../src/constants/battle/rules.ts'
import { chooseDefaultAction, decisionBudget } from '../../../../src/game/ai/gameplay.ts'
import { decisionOwner } from '../../../../src/game/ai/search.ts'
import { applyBattleAction } from '../../../../src/game/battle/index.ts'
import { battleCards } from '../../../../src/game/battle/cards/cardCatalog.ts'
import { effectiveCardCost } from '../../../../src/game/battle/cards/cardCost.ts'
import { findHero } from '../../../../src/game/heroes/registry.ts'
import type { BattleDecks } from '../../../../src/game/decks/definition.ts'
import type { BattleAction, BattleState, PlayerIndex } from '../../../../src/game/battle/types.ts'
import { MAX_ACTIONS } from '../../../ai-simulation/matches/match.ts'
import { observeTransition } from './boundary.ts'
import { boardTargets, outcome, TURN_RESULT } from './targets.ts'

type Choose = (s: BattleState, owner: PlayerIndex) => BattleAction | undefined
const FACE = 'attack-hero'
const UNIT = 'attack-unit'

export function describeFirst(state: BattleState, action: BattleAction) {
  const owner = state.active
  const player = state.players[owner]
  let cost = 0
  if (BATTLE_FIELD.INSTANCE_ID in action) {
    const card = player.hand.find(c => c.instanceId === action.instanceId)
    assert.ok(card)
    cost = effectiveCardCost(card, battleCards(state).get(card.cardId)!, state, owner)
  } else if (action.type === BATTLE_ACTION.POWER) cost = findHero(player.heroId)!.power.cost
  const kind = action.type === BATTLE_ACTION.ATTACK ? (action.target === HERO_TARGET ? FACE : UNIT) : action.type

  return { kind, cost }
}

export function runBranch(start: BattleState, first: BattleAction, choose: Choose, decks?: BattleDecks,
  limit = MAX_ACTIONS) {
  const { active: owner, turn } = start
  assert.ok(!start.result && decisionOwner(start) === owner)
  const actions: { owner: PlayerIndex; action: BattleAction }[] = []
  const flags = { otherChoice: false, random: false, draw: false, revealed: false }
  const path = { first: describeFirst(start, first), actions, flags }
  let state = start
  let board: ReturnType<typeof boardTargets> | undefined
  let direct: ReturnType<typeof boardTargets>['values'] | null = null

  function diagnostics(after: BattleState) {
    flags.random ||= after.randomState !== state.randomState
    for (const event of after.history.slice(state.history.length)) {
      flags.draw ||= event.kind === BATTLE_EVENT.DRAW || event.kind === BATTLE_EVENT.BURN
      flags.revealed ||= event.kind === BATTLE_EVENT.REVEAL
    }
  }

  function capture(end: BattleState) {
    diagnostics(end)
    assert.ok(!board && !end.result && end.active === owner && end.turn === turn)
    board = boardTargets(end, owner)
  }

  while (!state.result && state.turn === turn && state.active === owner) {
    if (actions.length >= limit) return { ...path, incomplete: true as const }
    const actor = decisionOwner(state)
    const reply = () => chooseDefaultAction(state, actor, undefined, decisionBudget(decks?.[actor].difficulty))
    const action = !actions.length ? first : actor === owner ? choose(state, actor) : reply()
    assert.ok(action, 'No action before reaching the turn boundary')
    flags.otherChoice ||= actor !== owner
    actions.push({ owner: actor, action })
    const next = observeTransition(capture, () => applyBattleAction(state, actor, action))
    if (!board) diagnostics(next)
    // Only for a diagnostic. Pending decisions have no settled immediate board.
    if (actions.length === 1 && !next.result && !next.pendingChoice && !next.pendingSummon && next.turn === turn) {
      direct = boardTargets(next, owner).values
    }
    state = next
  }

  if (state.turn !== turn) {
    assert.ok(board && state.turn === turn + 1, 'Missing or invalid turn boundary. Start the collector before importing the engine.')
    if (actions.length === 1) direct = board.values

    return { ...path, end: TURN_RESULT.CONTINUE, values: board.values, direct, afterSwitch: state.result?.reason }
  }
  assert.ok(!board && state.result, 'Invalid same-turn terminal state')

  return { ...path, end: outcome(state.result.winner, owner), values: null, reason: state.result.reason }
}
