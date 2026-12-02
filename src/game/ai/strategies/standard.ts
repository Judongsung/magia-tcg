import { opponent } from '../../battle/players.ts'
import { RESOLUTION_STEP } from '../../../constants/battle/events.ts'
import { AI_SETTINGS as SCORE, type EvaluationWeights } from '../../../constants/battle/ai.ts'
import { BATTLE_ACTION, BATTLE_PHASE, HERO_TARGET, BATTLE_FIELD } from '../../../constants/battle/rules.ts'
import { EFFECT } from '../../../constants/cards/effects.ts'
import { cardsById } from '../../../data/cards/index.ts'
import { effectiveCardCost } from '../../battle/cardCost.ts'
import { actionAt, actionGroupSize, battleActionGroups } from '../../battle/actions.ts'
import type { BattleAction, BattleState, PlayerIndex } from '../../battle/types.ts'
import { evaluatePosition } from '../evaluate.ts'
import { chooseMulligan } from '../mulligan.ts'
import { planningPosition } from '../planning.ts'
import { strategyFor, type Strategy } from '../strategy.ts'
import { decisionOwner, holdsPosition, searchPreviews, shortlist, winningHeroAttack, type PreviewBudget } from '../search.ts'

export { decisionOwner } from '../search.ts'

function scoreAfterPlay(state: BattleState, owner: PlayerIndex, profile: Strategy, weights: EvaluationWeights, evaluate: typeof evaluatePosition, budget?: PreviewBudget) {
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

  return budget && best === -Infinity ? evaluate(state, owner, profile, weights) : best
}

export function chooseStandardAction(state: BattleState, owner: PlayerIndex, weights: EvaluationWeights = SCORE, budget?: PreviewBudget,
  evaluate = evaluatePosition, profileOverride?: Strategy): BattleAction | undefined {
  if (state.result) return
  if (state.phase === BATTLE_PHASE.MULLIGAN) {
    return state.players[owner].mulliganDone ? undefined : chooseMulligan(state.players[owner])
  }
  if (decisionOwner(state) !== owner) return

  const own = state.players[owner]
  const holding = new Set(own.board.flatMap(unit => unit && holdsPosition(unit) ? [unit.instanceId] : []))
  const groups = [...battleActionGroups(state, owner)].filter(group => actionGroupSize(group))
  const attacks = groups.flatMap(group => group.actions.filter(action => action.type === BATTLE_ACTION.ATTACK))
  const { view } = planningPosition(state, owner)
  const winningAttack = holding.size ? winningHeroAttack(view, owner, attacks, holding, budget) : undefined

  if (winningAttack) return winningAttack

  const legal = groups.filter(({ actions: [action] }) => action.type !== BATTLE_ACTION.SURRENDER &&
    (action.type !== BATTLE_ACTION.ATTACK || !holding.has(action.attackerId)))
  const profile = profileOverride ?? strategyFor(own.strategyId ?? own.deckId)
  const enemy = state.players[opponent(owner)]
  const facePower = attacks.reduce((total, action) => {
    if (action.type !== BATTLE_ACTION.ATTACK || action.target !== HERO_TARGET || holding.has(action.attackerId)) return total

    const attacker = own.board.find(unit => unit?.instanceId === action.attackerId)!

    return total + attacker.attack
  }, 0)
  const candidates = shortlist(legal.filter(group => group.actions[0].type !== BATTLE_ACTION.END_TURN))
  const previews = [...battleActionGroups(view, owner)]
  let best = legal.find(group => group.actions[0].type === BATTLE_ACTION.END_TURN)?.actions[0]
  let bestScore = best ? evaluate(view, owner, profile, weights) : -Infinity
  let openingProject: { action: BattleAction; score: number } | undefined

  for (const { action, next } of searchPreviews(view, owner, candidates, previews, budget)) {
    if (next.result?.winner === owner) return action

    let score = scoreAfterPlay(next, owner, profile, weights, evaluate, budget)

    if (facePower >= enemy.health && action.type === BATTLE_ACTION.ATTACK && action.target === HERO_TARGET && !next.result) {
      score += SCORE.WIN * SCORE.LETHAL_ATTACK_FRACTION
    }
    if (action.type === BATTLE_ACTION.MANA_TOKEN && own.hand.some(entry => {
      const cost = effectiveCardCost(entry, cardsById.get(entry.cardId)!, state, owner)

      return cost > own.mana && cost <= next.players[owner].mana
    })) score += SCORE.TOKEN_SETUP
    if (BATTLE_FIELD.INSTANCE_ID in action) {
      const entry = own.hand.find(card => card.instanceId === action.instanceId)

      if (entry && profile.mulligan.coreIds.includes(entry.cardId)) score += SCORE.CORE_CARD
      if (entry && action.type === BATTLE_ACTION.PROJECT && !next.result && own.mana === SCORE.PROJECT_PRIORITY_MANA
        && effectiveCardCost(entry, cardsById.get(entry.cardId)!, state, owner) === own.mana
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
