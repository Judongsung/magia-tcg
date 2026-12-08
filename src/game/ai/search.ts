import { heroCanPreventDamage } from '../battle/hooks.ts'
import { heroAttackVictoryProgress } from '../battle/combat/combat.ts'
import { opponent } from '../battle/players.ts'
import { AI_SETTINGS as SCORE } from '../../constants/battle/ai.ts'
import { BATTLE_ACTION, HERO_TARGET } from '../../constants/battle/rules.ts'
import { CARD_TAG } from '../../constants/cards/definition.ts'
import { TRIGGER } from '../../constants/cards/effects.ts'
import { battleCards } from '../battle/cardCatalog.ts'
import { actionAt, actionGroupSize, type BattleActionGroup } from '../battle/actions.ts'
import { previewBattleAction, previewBattleActions } from '../battle/index.ts'
import type { BattleAction, BattleState, BattleUnit, PlayerIndex } from '../battle/types.ts'

export interface PreviewBudget {
  limit: number
  used: number
}

export function* searchPreviews(state: BattleState, owner: PlayerIndex, actions: BattleAction[], groups: BattleActionGroup[], budget?: PreviewBudget, preserveOrder = false) {
  if (budget && budget.used >= budget.limit) return

  for (const preview of previewBattleActions(state, owner, state.randomState, actions, groups, preserveOrder)) {
    if (budget) budget.used++

    yield preview
    if (budget && budget.used >= budget.limit) return
  }
}

const DEFENDER_TRIGGERS = new Set<string>([
  TRIGGER.ATTACK_TARGETED,
  TRIGGER.ATTACK_RESOLVED,
  TRIGGER.ATTACK_SURVIVED,
  TRIGGER.KILLED_BY_ATTACK,
])

export function holdsPosition(state: BattleState, unit: BattleUnit) {
  if (unit.concealedCost !== undefined) return true

  const card = battleCards(state).get(unit.cardId)

  return card?.tags.includes(CARD_TAG.UNIDENTIFIED) &&
    card.effects.some(effect => effect.trigger !== undefined && DEFENDER_TRIGGERS.has(effect.trigger))
}

export function winningHeroAttack(view: BattleState, owner: PlayerIndex, actions: BattleAction[], holding: Set<number>,
  budget?: PreviewBudget, reservedPreviews = 0) {
  const ready = actions.flatMap(action =>
    action.type === BATTLE_ACTION.ATTACK && action.target === HERO_TARGET ? [action.attackerId] : [])

  if (!ready.length) return

  const board = view.players[owner].board
  const available = board.filter((unit): unit is BattleUnit => unit !== null && ready.includes(unit.instanceId))
  const finisher = available.find(unit => heroAttackVictoryProgress(view, unit)?.winsOnNextAttack)
  const attackers = finisher ? [finisher] : available
  const comboBonus = (unit: BattleUnit) => battleCards(view).get(unit.cardId)?.comboAttackBonus ?? 0

  const defender = opponent(owner)
  const maxDamage = attackers.reduce((sum, unit) => sum + unit.attack + comboBonus(unit), 0)

  if (!finisher && maxDamage < view.players[defender].health) return
  if (budget && budget.limit - budget.used - reservedPreviews < attackers.length) return

  attackers.sort((left, right) => comboBonus(left) - comboBonus(right) ||
    Number(holding.has(left.instanceId)) - Number(holding.has(right.instanceId)))
  if (heroCanPreventDamage(view, defender)) {
    const smallest = attackers.reduce((best, unit) => unit.attack < best.attack ? unit : best)

    attackers.splice(attackers.indexOf(smallest), 1)
    attackers.unshift(smallest)
  }

  let position = view
  let first: BattleAction | undefined

  for (const unit of attackers) {
    const action: BattleAction = { type: BATTLE_ACTION.ATTACK, attackerId: unit.instanceId, target: HERO_TARGET }

    if (budget) budget.used++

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
export function shortlist(groups: BattleActionGroup[], maximum: number = SCORE.MAX_PREVIEWS) {
  if (!groups.length) return []

  const limit = Math.max(1, Math.floor(maximum / groups.length))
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
