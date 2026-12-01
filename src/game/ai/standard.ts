import { opponent } from '../battle/players.ts'
import { RESOLUTION_STEP } from '../../constants/battle/events.ts'
import { AI_SETTINGS as SCORE, type EvaluationWeights } from '../../constants/battle/ai.ts'
import { BATTLE_ACTION, BATTLE_PHASE, HERO_TARGET, BATTLE_FIELD } from '../../constants/battle/rules.ts'
import { CARD_TAG } from '../../constants/cards/definition.ts'
import { EFFECT, TRIGGER } from '../../constants/cards/effects.ts'
import { cardsById } from '../../data/cards/index.ts'
import { effectiveCardCost } from '../battle/cardCost.ts'
import { actionAt, actionGroupSize, battleActionGroups, type BattleActionGroup } from '../battle/actions.ts'
import { previewBattleAction, previewBattleActions } from '../battle/index.ts'
import type { BattleAction, BattleState, BattleUnit, PlayerIndex } from '../battle/types.ts'
import { evaluatePosition } from './evaluate.ts'
import { chooseMulligan } from './mulligan.ts'
import { planningPosition } from './planning.ts'
import { strategyFor, type Strategy } from './strategy.ts'

const DEFENDER_TRIGGERS = new Set<string>([
  TRIGGER.ATTACK_TARGETED,
  TRIGGER.ATTACK_RESOLVED,
  TRIGGER.ATTACK_SURVIVED,
  TRIGGER.KILLED_BY_ATTACK,
])

function holdsPosition(unit: BattleUnit) {
  if (unit.concealedCost !== undefined) return true

  const card = cardsById.get(unit.cardId)

  return card?.tags.includes(CARD_TAG.UNIDENTIFIED) &&
    card.effects.some(effect => effect.trigger !== undefined && DEFENDER_TRIGGERS.has(effect.trigger))
}

function winningHeroAttack(view: BattleState, owner: PlayerIndex, actions: BattleAction[], holding: Set<number>) {
  const ready = actions.flatMap(action =>
    action.type === BATTLE_ACTION.ATTACK && action.target === HERO_TARGET ? [action.attackerId] : [])

  if (!ready.some(id => holding.has(id))) return

  const board = view.players[owner].board
  const attackers = board.filter((unit): unit is BattleUnit => unit !== null && ready.includes(unit.instanceId))
  const comboBonus = (unit: BattleUnit) => cardsById.get(unit.cardId)?.comboAttackBonus ?? 0

  // Attack first with units that do not need a previous attack to gain their bonus.
  attackers.sort((left, right) => comboBonus(left) - comboBonus(right) ||
    Number(holding.has(left.instanceId)) - Number(holding.has(right.instanceId)))

  let position = view
  let first: BattleAction | undefined

  for (const unit of attackers) {
    const action: BattleAction = { type: BATTLE_ACTION.ATTACK, attackerId: unit.instanceId, target: HERO_TARGET }
    const preview = previewBattleAction(position, owner, position.randomState, action)

    if (!preview) continue

    first ??= action
    position = preview
    if (position.result?.winner === owner) return first
  }
}

export function decisionOwner(state: BattleState): PlayerIndex {
  return state.pendingChoice?.owner ?? state.pendingSummon?.controller ?? state.active
}

// Share the preview budget among cards, attackers and powers so one combinatorial spell cannot crowd out the rest.
function shortlist(groups: BattleActionGroup[]) {
  if (!groups.length) return []

  const limit = Math.max(1, Math.floor(SCORE.MAX_PREVIEWS / groups.length))
  const selected = new Map<string, BattleAction>()

  for (const group of groups) {
    const size = actionGroupSize(group)
    const count = size > BigInt(limit) ? limit : Number(size)
    const intervals = BigInt(Math.max(1, count - 1))

    for (let index = 0; index < count; index++) {
      const offset = BigInt(index) * (size - 1n)
      const position = (offset * 2n + intervals) / (intervals * 2n)
      const action = actionAt(group, position)!

      selected.set(JSON.stringify(action), action)
    }
  }

  return [...selected.values()]
}

function scoreAfterPlay(state: BattleState, owner: PlayerIndex, profile: Strategy, weights: EvaluationWeights) {
  const choice = state.pendingChoice

  if (choice?.owner !== owner || !(choice.committedPlay ||
    (choice.step.kind === RESOLUTION_STEP.EFFECT && choice.step.effect.type === EFFECT.DISCOVER_CARD))) {
    return evaluatePosition(state, owner, profile, weights)
  }

  // Compare the completed outcomes using only the simulation's offers and RNG.
  const groups = [...battleActionGroups(state, owner)]
  let best = -Infinity

  for (const { next } of previewBattleActions(state, owner, state.randomState, shortlist(groups), groups)) {
    best = Math.max(best, evaluatePosition(next, owner, profile, weights))
  }

  return best
}

export function chooseStandardAction(state: BattleState, owner: PlayerIndex, weights: EvaluationWeights = SCORE): BattleAction | undefined {
  if (state.result) return
  if (state.phase === BATTLE_PHASE.MULLIGAN) {
    return state.players[owner].mulliganDone ? undefined : chooseMulligan(state.players[owner])
  }
  if (decisionOwner(state) !== owner) return

  const own = state.players[owner]
  const holding = new Set(own.board.flatMap(unit => unit && holdsPosition(unit) ? [unit.instanceId] : []))
  const groups = [...battleActionGroups(state, owner)].filter(group => actionGroupSize(group))
  const attacks = groups.flatMap(group => group.actions.filter(action => action.type === BATTLE_ACTION.ATTACK))
  const { view, simulationSeed } = planningPosition(state, owner)
  const winningAttack = holding.size ? winningHeroAttack(view, owner, attacks, holding) : undefined

  if (winningAttack) return winningAttack

  const legal = groups.filter(({ actions: [action] }) => action.type !== BATTLE_ACTION.SURRENDER &&
    (action.type !== BATTLE_ACTION.ATTACK || !holding.has(action.attackerId)))
  const profile = strategyFor(own.strategyId ?? own.deckId)
  const enemy = state.players[opponent(owner)]
  const facePower = attacks.reduce((total, action) => {
    if (action.type !== BATTLE_ACTION.ATTACK || action.target !== HERO_TARGET || holding.has(action.attackerId)) return total

    const attacker = own.board.find(unit => unit?.instanceId === action.attackerId)!

    return total + attacker.attack
  }, 0)
  const candidates = shortlist(legal.filter(group => group.actions[0].type !== BATTLE_ACTION.END_TURN))
  const previews = [...battleActionGroups(view, owner)]
  let best = legal.find(group => group.actions[0].type === BATTLE_ACTION.END_TURN)?.actions[0]
  let bestScore = best ? evaluatePosition(view, owner, profile, weights) : -Infinity
  let openingProject: { action: BattleAction; score: number } | undefined

  for (const { action, next } of previewBattleActions(view, owner, simulationSeed, candidates, previews)) {
    if (next.result?.winner === owner) return action

    let score = scoreAfterPlay(next, owner, profile, weights)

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
