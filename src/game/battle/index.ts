import { BATTLE_ACTION, BATTLE_END_REASON, BATTLE_PHASE, MANA_TOKEN_ID } from '../../constants/battle.ts'
import { CARD_TYPES } from '../../constants/cards.ts'
import { TRIGGER } from '../../constants/effects.ts'
import { cardsById } from '../../data/cards/index.ts'
import { attackActions, resolveAttack } from './combat.ts'
import { effectiveCardCost } from './cardCost.ts'
import { playSelections, supportsCard } from './effectPlan.ts'
import { resolveCardEffects } from './effects.ts'
import { beginTurn, opponent, resolveMulligan } from './setup.ts'
import type { BattleAction, BattleCard, BattlePlayer, BattleState, EffectSelections, PlayerIndex } from './types.ts'

export { createBattle } from './setup.ts'
export type { BattleAction, BattleState, PlayerIndex } from './types.ts'

function mulliganActions(hand: BattleCard[]): BattleAction[] {
  const selections: number[][] = [[]]

  for (const card of hand) {
    const includingCard = selections.map(ids => [...ids, card.instanceId])

    selections.push(...includingCard)
  }

  return selections.map(replace => ({ type: BATTLE_ACTION.MULLIGAN, replace }))
}

export function legalBattleActions(state: BattleState, owner: PlayerIndex): BattleAction[] {
  if (state.phase === BATTLE_PHASE.FINISHED) return []

  const player = state.players[owner]
  const actions: BattleAction[] = [{ type: BATTLE_ACTION.SURRENDER }]

  if (state.phase === BATTLE_PHASE.MULLIGAN) {
    if (!player.mulliganDone) {
      actions.push(...mulliganActions(player.hand))
    }

    return actions
  }

  if (owner !== state.active) return actions

  for (const entry of player.hand) {
    const card = cardsById.get(entry.cardId)!

    if (effectiveCardCost(entry, card) > player.mana || !supportsCard(card)) continue

    if (card.id === MANA_TOKEN_ID) {
      actions.push({ type: BATTLE_ACTION.MANA_TOKEN, instanceId: entry.instanceId })
      continue
    }
    for (const choices of playSelections(state, owner, card, entry.instanceId)) {
      const selection = Object.keys(choices).length ? { choices } : {}

      if (card.type === CARD_TYPES.SPELL) {
        actions.push({ type: BATTLE_ACTION.CAST, instanceId: entry.instanceId, ...selection })
        continue
      }

      player.board.forEach((unit, slot) => {
        if (!unit) actions.push({ type: BATTLE_ACTION.SUMMON, instanceId: entry.instanceId, slot, ...selection })
      })
    }
  }

  return [...actions, ...attackActions(state, owner), { type: BATTLE_ACTION.END_TURN }]
}

function sameSelections(left: EffectSelections = {}, right: EffectSelections = {}) {
  const entries = Object.entries(left)

  return entries.length === Object.keys(right).length && entries.every(([key, value]) => right[key] === value)
}

function matchesAction(candidate: BattleAction, action: BattleAction): boolean {
  switch (candidate.type) {
    case BATTLE_ACTION.MULLIGAN:
      return action.type === BATTLE_ACTION.MULLIGAN && candidate.replace.length === action.replace.length
        && candidate.replace.every(id => action.replace.includes(id))
    case BATTLE_ACTION.SUMMON:
      return action.type === BATTLE_ACTION.SUMMON
        && candidate.instanceId === action.instanceId
        && candidate.slot === action.slot
        && sameSelections(candidate.choices, action.choices)
    case BATTLE_ACTION.CAST:
      return action.type === BATTLE_ACTION.CAST && candidate.instanceId === action.instanceId
        && sameSelections(candidate.choices, action.choices)
    case BATTLE_ACTION.MANA_TOKEN:
      return action.type === BATTLE_ACTION.MANA_TOKEN && candidate.instanceId === action.instanceId
    case BATTLE_ACTION.ATTACK:
      return action.type === BATTLE_ACTION.ATTACK
        && candidate.attackerId === action.attackerId
        && candidate.target === action.target
    default:
      return candidate.type === action.type
  }
}

function playFromHand(player: BattlePlayer, instanceId: number) {
  const index = player.hand.findIndex(entry => entry.instanceId === instanceId)
  const [entry] = player.hand.splice(index, 1)
  const card = cardsById.get(entry.cardId)!

  player.mana -= effectiveCardCost(entry, card)

  return { entry, card }
}

export function applyBattleAction(state: BattleState, owner: PlayerIndex, action: BattleAction): BattleState {
  const allowed = legalBattleActions(state, owner).some(candidate => matchesAction(candidate, action))

  if (!allowed) {
    throw new Error(`Illegal battle action '${action.type}' for player ${owner} in ${state.phase}, turn ${state.turn}`)
  }

  const next = structuredClone(state)
  const player = next.players[owner]

  switch (action.type) {
    case BATTLE_ACTION.MULLIGAN:
      resolveMulligan(next, owner, action.replace)
      break
    case BATTLE_ACTION.SUMMON: {
      const { entry, card } = playFromHand(player, action.instanceId)

      if (card.attack === undefined || card.health === undefined) {
        throw new Error(`Missing unit stats for ${card.id}`)
      }

      player.board[action.slot] = {
        ...entry,
        attack: card.attack,
        health: card.health,
        tags: [...card.tags],
        summonedTurn: next.turn,
        attacked: false,
      }
      resolveCardEffects(next, owner, entry, TRIGGER.ENTER)
      resolveCardEffects(next, owner, entry, TRIGGER.PLAY, action.choices)
      break
    }
    case BATTLE_ACTION.CAST:
    case BATTLE_ACTION.MANA_TOKEN: {
      const { entry } = playFromHand(player, action.instanceId)

      player.graveyard.push(entry)
      resolveCardEffects(next, owner, entry, TRIGGER.PLAY, action.type === BATTLE_ACTION.CAST ? action.choices : {})
      break
    }
    case BATTLE_ACTION.ATTACK:
      resolveAttack(next, owner, action.attackerId, action.target)
      break
    case BATTLE_ACTION.END_TURN:
      beginTurn(next, opponent(owner))
      break
    case BATTLE_ACTION.SURRENDER:
      next.phase = BATTLE_PHASE.FINISHED
      next.result = { winner: opponent(owner), reason: BATTLE_END_REASON.SURRENDER }
      break
  }

  return next
}
