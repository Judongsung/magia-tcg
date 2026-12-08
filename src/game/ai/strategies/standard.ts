import { RESOLUTION_STEP } from '../../../constants/battle/events.ts'
import { AI_SETTINGS as SCORE, type EvaluationWeights } from '../../../constants/battle/ai.ts'
import { BATTLE_ACTION, BATTLE_PHASE, BATTLE_FIELD } from '../../../constants/battle/rules.ts'
import { EFFECT } from '../../../constants/cards/effects.ts'
import { battleCards } from '../../battle/cardCatalog.ts'
import { effectiveCardCost } from '../../battle/cardCost.ts'
import { actionAt, actionGroupSize, battleActionGroups, type BattleActionGroup } from '../../battle/actions.ts'
import type { BattleAction, BattleState, PlayerIndex } from '../../battle/types.ts'
import { evaluatePosition } from '../evaluate.ts'
import { chooseMulligan } from '../mulligan.ts'
import { planningPosition } from '../planning.ts'
import { winningAttackThroughTaunt } from '../tauntLethal.ts'
import { strategyFor, type Strategy } from '../strategy.ts'
import { decisionOwner, holdsPosition, searchPreviews, shortlist, winningHeroAttack, type PreviewBudget } from '../search.ts'

export { decisionOwner } from '../search.ts'

function tokenFollowups(state: BattleState, owner: PlayerIndex, before: BattleActionGroup[]) {
  const available = before.filter(group => actionGroupSize(group)).map(group => group.actions[0])
  const availableCards = new Set(available.flatMap(action => BATTLE_FIELD.INSTANCE_ID in action ? [action.instanceId] : []))
  const powerAvailable = available.some(action => action.type === BATTLE_ACTION.POWER)

  return [...battleActionGroups(state, owner, action => {
    if (action.type === BATTLE_ACTION.POWER) return !powerAvailable

    return BATTLE_FIELD.INSTANCE_ID in action && !availableCards.has(action.instanceId)
  })].filter(group => actionGroupSize(group))
}

function scoreAfterPlay(state: BattleState, owner: PlayerIndex, profile: Strategy, weights: EvaluationWeights, evaluate: typeof evaluatePosition, budget: PreviewBudget) {
  const choice = state.pendingChoice

  if (choice?.owner !== owner || !(choice.committedPlay ||
    (choice.step.kind === RESOLUTION_STEP.EFFECT && choice.step.effect.type === EFFECT.DISCOVER_CARD))) {
    return evaluate(state, owner, profile, weights)
  }

  // Compare the completed outcomes using only the simulation's offers and RNG.
  const groups = [...battleActionGroups(state, owner)]
  let best = -Infinity

  for (const { next } of searchPreviews(state, owner, shortlist(groups), groups, budget)) {
    best = Math.max(best, evaluate(next, owner, profile, weights))
  }

  return best === -Infinity ? evaluate(state, owner, profile, weights) : best
}

export function chooseStandardAction(state: BattleState, owner: PlayerIndex, weights: EvaluationWeights = SCORE,
  budget: PreviewBudget = { limit: SCORE.MAX_PREVIEWS, used: 0 },
  evaluate = evaluatePosition, profileOverride?: Strategy): BattleAction | undefined {
  if (state.result) return
  if (state.phase === BATTLE_PHASE.MULLIGAN) {
    return state.players[owner].mulliganDone ? undefined : chooseMulligan(state.players[owner], battleCards(state))
  }
  if (decisionOwner(state) !== owner) return

  const own = state.players[owner]
  const holding = new Set(own.board.flatMap(unit => unit && holdsPosition(state, unit) ? [unit.instanceId] : []))
  const groups = [...battleActionGroups(state, owner)].filter(group => actionGroupSize(group))
  const attacks = groups.flatMap(group => group.actions.filter(action => action.type === BATTLE_ACTION.ATTACK))
  const { view } = planningPosition(state, owner)
  const winningAttack = winningHeroAttack(view, owner, attacks, holding, budget, SCORE.ORDINARY_PLAY_MIN_PREVIEWS)

  if (winningAttack) return winningAttack

  const legal = groups.filter(({ actions: [action] }) => action.type !== BATTLE_ACTION.SURRENDER &&
    (action.type !== BATTLE_ACTION.ATTACK || !holding.has(action.attackerId)))
  const profile = profileOverride ?? strategyFor(own.strategyId ?? own.deckId)
  const previews = [...battleActionGroups(view, owner)]
  let best = legal.find(group => group.actions[0].type === BATTLE_ACTION.END_TURN)?.actions[0]
  const ended = best && searchPreviews(view, owner, [best], previews, budget).next().value?.next

  if (ended?.result?.winner === owner) return best

  const candidates = shortlist(legal.filter(group => group.actions[0].type !== BATTLE_ACTION.END_TURN), budget.limit - budget.used)
  const spare = budget.limit - budget.used - candidates.length

  if (attacks.length && spare > 0) {
    const probe = { used: 0, limit: Math.min(spare, SCORE.TAUNT_CLEAR_MAX_PREVIEWS) }
    const winningTrade = winningAttackThroughTaunt(view, owner, attacks, holding, probe)

    budget.used += probe.used
    if (winningTrade) return winningTrade
  }

  // Other candidates are scored on this turn. Only a terminal result overrides that baseline.
  const baseline = ended?.result ? ended : view
  let remainingCandidates = candidates.length
  let bestScore = best ? evaluate(baseline, owner, profile, weights) : -Infinity
  let openingProject: { action: BattleAction; score: number } | undefined

  for (const { action, next } of searchPreviews(view, owner, candidates, previews, budget)) {
    if (next.result?.winner === owner) return action

    // Reserve a first preview for each remaining root action before exploring this action's continuations.
    remainingCandidates--
    const extra = { used: 0, limit: Math.max(0, budget.limit - budget.used - remainingCandidates) }
    let score = scoreAfterPlay(next, owner, profile, weights, evaluate, extra)

    if (action.type === BATTLE_ACTION.MANA_TOKEN && !next.result) {
      const unlocked = tokenFollowups(next, owner, previews)

      for (const { next: outcome } of searchPreviews(next, owner, shortlist(unlocked, extra.limit), unlocked, extra)) {
        if (outcome.result?.winner === owner) {
          budget.used += extra.used
          return action
        }
        score = Math.max(score, scoreAfterPlay(outcome, owner, profile, weights, evaluate, extra))
      }
    }
    budget.used += extra.used
    if (BATTLE_FIELD.INSTANCE_ID in action) {
      const entry = own.hand.find(card => card.instanceId === action.instanceId)

      if (entry && profile.mulligan.coreIds.includes(entry.cardId)) score += SCORE.CORE_CARD
      if (entry && action.type === BATTLE_ACTION.PROJECT && !next.result && own.mana === SCORE.PROJECT_PRIORITY_MANA
        && effectiveCardCost(entry, battleCards(state).get(entry.cardId)!, state, owner) === own.mana
        && (!openingProject || score > openingProject.score)) {
        openingProject = { action, score }
      }
    }
    if (score > bestScore) {
      best = action
      bestScore = score
    }
  }

  if (best?.type === BATTLE_ACTION.MANA_TOKEN && openingProject) return openingProject.action

  return best ?? (legal[0] && actionAt(legal[0], 0n))
}
