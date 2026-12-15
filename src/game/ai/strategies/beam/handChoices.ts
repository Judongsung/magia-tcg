import { BATTLE_FIELD } from '../../../../constants/battle/rules.ts'
import type { BattleActionGroup } from '../../../battle/actions.ts'
import { joinChoices, type ChoicePlan } from '../../../battle/resolution/choicePlan.ts'
import type { BattleCard, BattleState, PlayerIndex } from '../../../battle/types.ts'

function sameState(left: unknown, right: unknown): boolean {
  if (left === right) return true
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false
  if (Array.isArray(left) !== Array.isArray(right)) return false

  const keys = Object.keys(left)

  return keys.length === Object.keys(right).length && keys.every(key =>
    Object.hasOwn(right, key) && sameState(Reflect.get(left, key), Reflect.get(right, key)))
}

function sameCopy(left: BattleCard, right: BattleCard) {
  if (left.cardId !== right.cardId) return false

  const { instanceId: _left, ...a } = left
  const { instanceId: _right, ...b } = right

  return sameState(a, b)
}

// A later choice or a scheduled effect can distinguish otherwise identical copies.
function referencedCards(state: BattleState, plan: NonNullable<ChoicePlan>) {
  const ids = new Set<number>()
  const multiple = plan.branches[0].choice?.[2]?.multiple
  const seen = new Set<ChoicePlan>()

  for (const player of state.players) {
    for (const step of player.turnReactions ?? []) ids.add(step.source.instanceId)
    for (const step of player.nextTurnStartEffects ?? []) ids.add(step.source.instanceId)
  }

  function visit(node: NonNullable<ChoicePlan>) {
    if (seen.has(node)) return
    seen.add(node)
    for (const { choice, next } of node.branches) {
      if (choice && choice[2]?.multiple !== multiple && typeof choice[1] === 'number') ids.add(choice[1])
      visit(next)
    }
  }
  visit(plan)

  return ids
}

export function distinctHandChoices(state: BattleState, owner: PlayerIndex, group: BattleActionGroup): BattleActionGroup {
  const plan = group.choices
  const multiple = plan?.branches[0]?.choice?.[2]?.multiple

  if (!plan || !multiple || multiple.groups.length < 2 || state.pendingChoice || state.events.length || state.actionSteps.length) return group
  if (multiple.groups.some(ids => ids.length !== 1)) return group

  const action = group.actions[0]
  const source = BATTLE_FIELD.INSTANCE_ID in action ? action.instanceId : undefined
  const hand = state.players[owner].hand.filter(card => card.instanceId !== source)
  const duplicates = new Set<number>()
  let referenced: Set<number> | undefined
  let previous = -1

  // Only adjacent copies preserve both the remaining hand order and the event order.
  for (const [id] of multiple.groups) {
    const index = hand.findIndex(card => card.instanceId === id)
    if (index < 0) return group
    if (previous >= 0 && index === previous + 1 && sameCopy(hand[previous], hand[index])) {
      referenced ??= referencedCards(state, plan)
      if (!referenced.has(id) && !referenced.has(hand[previous].instanceId)) duplicates.add(id)
    }
    previous = index
  }
  if (!duplicates.size) return group

  // Keep the first k copies of each run. The engine's original choice graph stays intact.
  const included = new Map<ChoicePlan, ChoicePlan>()
  const skipped = new Map<ChoicePlan, ChoicePlan>()

  function prune(node: NonNullable<ChoicePlan>, skippedPrevious: boolean): ChoicePlan {
    if (node.branches[0]?.choice?.[2]?.multiple !== multiple) return node
    const cache = skippedPrevious ? skipped : included
    if (cache.has(node)) return cache.get(node)!

    const result = joinChoices(node.branches.map(({ choice, next }) => {
      const value = choice?.[1]
      const skip = typeof value !== 'number'
      const redundant = skippedPrevious && !skip && duplicates.has(value)

      return { choice, next: redundant ? null : prune(next, skip) }
    }))
    cache.set(node, result)

    return result
  }

  return { ...group, choices: prune(plan, false) }
}
