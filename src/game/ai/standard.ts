import { opponent } from '../battle/players.ts'
import { RESOLUTION_STEP } from '../../constants/battle/events.ts'
import { AI_SETTINGS as SCORE } from '../../constants/battle/ai.ts'
import { BATTLE_ACTION, BATTLE_PHASE, HERO_TARGET, BATTLE_FIELD } from '../../constants/battle/rules.ts'
import { EFFECT } from '../../constants/cards/effects.ts'
import { cardsById } from '../../data/cards/index.ts'
import { effectiveCardCost } from '../battle/cardCost.ts'
import { legalBattleActions, previewBattleActions } from '../battle/index.ts'
import type { BattleAction, BattleState, PlayerIndex } from '../battle/types.ts'
import { evaluatePosition } from './evaluate.ts'
import { chooseMulligan } from './mulligan.ts'
import { planningPosition } from './planning.ts'
import { strategyFor, type Strategy } from './strategy.ts'

export function decisionOwner(state: BattleState): PlayerIndex {
  return state.pendingChoice?.owner ?? state.pendingSummon?.controller ?? state.active
}

// Share the preview budget among cards, attackers and powers so one combinatorial spell cannot crowd out the rest.
function shortlist(actions: BattleAction[]) {
  const groups = new Map<string, BattleAction[]>()

  for (const action of actions) {
    if (action.type === BATTLE_ACTION.END_TURN || action.type === BATTLE_ACTION.SURRENDER) continue

    const source = BATTLE_FIELD.INSTANCE_ID in action ? action.instanceId : BATTLE_FIELD.ATTACKER_ID in action ? action.attackerId : ''
    const key = action.type + source
    const group = groups.get(key)

    if (group) group.push(action)
    else groups.set(key, [action])
  }

  const limit = Math.max(1, Math.floor(SCORE.MAX_PREVIEWS / groups.size))
  const selected = new Set<string>()

  for (const group of groups.values()) {
    const count = Math.min(limit, group.length)

    for (let index = 0; index < count; index++) {
      const position = Math.round(index * (group.length - 1) / Math.max(1, count - 1))

      selected.add(JSON.stringify(group[position]))
    }
  }

  return selected
}

function scoreAfterPlay(state: BattleState, owner: PlayerIndex, profile: Strategy) {
  const choice = state.pendingChoice

  if (choice?.owner !== owner || !(choice.committedPlay ||
    (choice.step.kind === RESOLUTION_STEP.EFFECT && choice.step.effect.type === EFFECT.DISCOVER_CARD))) {
    return evaluatePosition(state, owner, profile)
  }

  // Compare the completed outcomes using only the simulation's offers and RNG.
  let best = -Infinity

  for (const { next } of previewBattleActions(state, owner, state.randomState, () => true)) {
    best = Math.max(best, evaluatePosition(next, owner, profile))
  }

  return best
}

export function chooseStandardAction(state: BattleState, owner: PlayerIndex): BattleAction | undefined {
  if (state.result) return
  if (state.phase === BATTLE_PHASE.MULLIGAN) {
    return state.players[owner].mulliganDone ? undefined : chooseMulligan(state.players[owner])
  }
  if (decisionOwner(state) !== owner) return

  const legal = legalBattleActions(state, owner)
  const own = state.players[owner]
  const profile = strategyFor(own.deckId)
  const enemy = state.players[opponent(owner)]
  const facePower = legal.reduce((total, action) => {
    if (action.type !== BATTLE_ACTION.ATTACK || action.target !== HERO_TARGET) return total

    const attacker = own.board.find(unit => unit?.instanceId === action.attackerId)!

    return total + attacker.attack
  }, 0)
  const { view, simulationSeed } = planningPosition(state, owner)
  const candidates = shortlist(legal)
  let best: BattleAction | undefined = legal.find(action => action.type === BATTLE_ACTION.END_TURN)
  let bestScore = best ? evaluatePosition(view, owner, profile) : -Infinity

  for (const { action, next } of previewBattleActions(view, owner, simulationSeed, candidate => candidates.has(JSON.stringify(candidate)))) {
    if (next.result?.winner === owner) return action

    let score = scoreAfterPlay(next, owner, profile)

    if (facePower >= enemy.health && action.type === BATTLE_ACTION.ATTACK && action.target === HERO_TARGET && !next.result) {
      score += SCORE.WIN * SCORE.LETHAL_ATTACK_FRACTION
    }
    if (action.type === BATTLE_ACTION.MANA_TOKEN && own.hand.some(entry => {
      const cost = effectiveCardCost(entry, cardsById.get(entry.cardId)!, state, owner)

      return cost > own.mana && cost <= next.players[owner].mana
    })) score += SCORE.TOKEN_SETUP
    if (BATTLE_FIELD.INSTANCE_ID in action) {
      const cardId = own.hand.find(entry => entry.instanceId === action.instanceId)?.cardId

      if (cardId && profile.mulligan.coreIds.includes(cardId)) score += SCORE.CORE_CARD
    }
    if (score > bestScore) {
      best = action
      bestScore = score
    }
  }

  return best ?? legal.find(action => action.type !== BATTLE_ACTION.SURRENDER)
}
