import { BATTLE_PHASE, BATTLE_ACTION, BATTLE_RULES, MANA_TOKEN_ID } from '../../constants/battle.ts'
import { CARD_TYPES } from '../../constants/cards.ts'
import { cardsById } from '../../data/cards/index.ts'
import { attackActions, resolveAttack } from './combat.ts'
import { beginTurn, opponent, resolveMulligan } from './setup.ts'
import type { BattleAction, BattleState, PlayerIndex } from './types.ts'

export { createBattle } from './setup.ts'
export type { BattleAction, BattleState, PlayerIndex } from './types.ts'

export function legalBattleActions(state: BattleState, owner: PlayerIndex): BattleAction[] {
  if (state.phase === BATTLE_PHASE.FINISHED) return []
  const player = state.players[owner]
  const actions: BattleAction[] = [{ type: BATTLE_ACTION.SURRENDER }]
  if (state.phase === BATTLE_PHASE.MULLIGAN) {
    if (!player.mulliganDone) {
      const subsets: number[][] = [[]]
      for (const card of player.hand) subsets.push(...subsets.map(ids => [...ids, card.instanceId]))
      for (const replace of subsets) actions.push({ type: BATTLE_ACTION.MULLIGAN, replace })
    }
    return actions
  }
  if (owner !== state.active) return actions

  for (const entry of player.hand) {
    const card = cardsById.get(entry.cardId)!
    if (card.cost > player.mana) continue
    if (card.id === MANA_TOKEN_ID) {
      actions.push({ type: BATTLE_ACTION.MANA_TOKEN, instanceId: entry.instanceId })
      continue
    }
    // Cards with additional play requirements need their own legality checks before they can be offered.
    if (card.type !== CARD_TYPES.UNIT || card.conditions?.length ||
      card.admissionConditions?.length || card.additionalCosts?.length || card.forcedPlayFromHand) continue
    player.board.forEach((unit, slot) => {
      if (!unit) actions.push({ type: BATTLE_ACTION.SUMMON, instanceId: entry.instanceId, slot })
    })
  }
  return [...actions, ...attackActions(state, owner), { type: BATTLE_ACTION.END_TURN }]
}

function matches(candidate: BattleAction, action: BattleAction): boolean {
  switch (candidate.type) {
    case BATTLE_ACTION.MULLIGAN:
      return action.type === BATTLE_ACTION.MULLIGAN && candidate.replace.length === action.replace.length
        && candidate.replace.every(id => action.replace.includes(id))
    case BATTLE_ACTION.SUMMON:
      return action.type === BATTLE_ACTION.SUMMON && candidate.instanceId === action.instanceId && candidate.slot === action.slot
    case BATTLE_ACTION.MANA_TOKEN:
      return action.type === BATTLE_ACTION.MANA_TOKEN && candidate.instanceId === action.instanceId
    case BATTLE_ACTION.ATTACK:
      return action.type === BATTLE_ACTION.ATTACK && candidate.attackerId === action.attackerId && candidate.target === action.target
    default:
      return candidate.type === action.type
  }
}

export function applyBattleAction(state: BattleState, owner: PlayerIndex, action: BattleAction): BattleState {
  if (!legalBattleActions(state, owner).some(candidate => matches(candidate, action))) {
    throw new Error(`Illegal battle action '${action.type}' for player ${owner} in ${state.phase}, turn ${state.turn}`)
  }
  const next = structuredClone(state)
  const player = next.players[owner]
  switch (action.type) {
    case BATTLE_ACTION.MULLIGAN:
      resolveMulligan(next, owner, action.replace)
      break
    case BATTLE_ACTION.SUMMON:
    case BATTLE_ACTION.MANA_TOKEN: {
      const index = player.hand.findIndex(entry => entry.instanceId === action.instanceId)
      const [entry] = player.hand.splice(index, 1)
      const card = cardsById.get(entry.cardId)!
      player.mana -= card.cost
      if (action.type === BATTLE_ACTION.MANA_TOKEN) {
        const gain = card.effects.find(effect => effect.type === 'gainMana')?.amount
        if (typeof gain !== 'number') throw new Error(`Missing mana gain for ${card.id}`)
        player.mana = Math.min(BATTLE_RULES.manaLimit, player.mana + gain)
        player.graveyard.push(entry)
      } else {
        if (card.attack === undefined || card.health === undefined) throw new Error(`Missing unit stats for ${card.id}`)
        player.board[action.slot] = {
          ...entry, attack: card.attack, health: card.health, tags: [...card.tags], summonedTurn: next.turn, attacked: false,
        }
      }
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
      next.result = { winner: opponent(owner), reason: 'surrender' }
      break
  }
  return next
}
