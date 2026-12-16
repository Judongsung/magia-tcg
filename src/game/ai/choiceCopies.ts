import { BATTLE_FIELD } from '../../constants/battle/rules.ts'
import { actionIndex, type BattleActionGroup } from '../battle/actions.ts'
import { joinChoices, type ChoiceDisplay, type ChoicePlan } from '../battle/resolution/choicePlan.ts'
import { selectedTargets, targetSelection } from '../battle/resolution/multipleTargets.ts'
import type { BattleAction, BattleCard, BattleState, PlayerIndex } from '../battle/types.ts'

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

type Multiple = NonNullable<ChoiceDisplay['multiple']>
type Earlier = Map<number, { id: number; index: number }>

function earlierCopies(state: BattleState, owner: PlayerIndex, group: BattleActionGroup, groups: number[][]) {
  const player = state.players[owner]
  const action = group.actions[0]
  const source = BATTLE_FIELD.INSTANCE_ID in action ? action.instanceId : undefined
  const hand = player.hand.filter(card => card.instanceId !== source)
  const references = referencedCards(state, group.choices!)
  const earlier: Earlier = new Map()

  for (const zone of [hand, player.graveyard, player.exile]) {
    const positions = new Map(zone.map((card, i) => [card.instanceId, i]))
    const seen = new Map<string, { card: BattleCard; position: number; index: number }[]>()

    for (const [index, ids] of groups.entries()) {
      for (const id of ids) {
        const position = positions.get(id)
        if (position === undefined || references.has(id)) continue
        const card = zone[position]
        const copies = seen.get(card.cardId) ?? []
        // Removing a non-adjacent copy can reorder the hand or change the order of timed returns.
        const ordered = zone === hand || card.returnTurn !== undefined
        const previous = copies.find(entry => (entry.index === index ||
          (ids.length === 1 && groups[entry.index].length === 1)) &&
          (!ordered || entry.position + 1 === position) && sameCopy(entry.card, card))

        if (previous) {
          earlier.set(id, { id: previous.card.instanceId, index: previous.index })
          previous.card = card
          previous.position = position
          previous.index = index
        } else copies.push({ card, position, index })
        seen.set(card.cardId, copies)
      }
    }
  }

  return earlier
}

// For each ordered sequence keep its earliest legal occurrence. After picking B in
// A,B,A the second A is needed for B,A, but skipping both A and B must not yield A again.
function pruneCopies(plan: NonNullable<ChoicePlan>, multiple: Multiple, earlier: Earlier) {
  const cache = new Map<ChoicePlan, Map<number, ChoicePlan>>()

  function prune(node: NonNullable<ChoicePlan>, index: number, last: number): ChoicePlan {
    if (node.branches[0]?.choice?.[2]?.multiple !== multiple) return node
    const results = cache.get(node) ?? new Map<number, ChoicePlan>()
    if (results.has(last)) return results.get(last)!

    const result = joinChoices(node.branches.map(({ choice, next }) => {
      const id = choice?.[1]
      const take = typeof id === 'number'
      const previous = take && earlier.get(id)
      const redundant = previous && previous.index > last

      return { choice, next: redundant ? null : prune(next, index + 1, take ? index : last) }
    }))
    results.set(last, result)
    cache.set(node, results)

    return result
  }

  return prune(plan, 0, -1)
}

export function distinctChoices(state: BattleState, owner: PlayerIndex, original: BattleActionGroup, recorded?: BattleAction) {
  const plan = original.choices
  const multiple = plan?.branches[0]?.choice?.[2]?.multiple
  const label = recorded && actionIndex(original, recorded)

  if (!plan || !multiple || state.pendingChoice || state.events.length || state.actionSteps.length) {
    return { group: original, label }
  }
  const earlier = earlierCopies(state, owner, original, multiple.groups)
  if (!earlier.size) return { group: original, label }

  const group = { ...original, choices: pruneCopies(plan, multiple, earlier) }
  if (label === undefined || !recorded || !(BATTLE_FIELD.CHOICES in recorded) || !recorded.choices) {
    return { group, label }
  }

  // Map the logged action to the same representative, without changing the replay.
  const selected = new Set<number>()
  let last = -1
  for (const id of selectedTargets(multiple.key, recorded.choices)) {
    let first = id
    let previous = earlier.get(first)
    while (previous && previous.index > last) {
      first = previous.id
      previous = earlier.get(first)
    }
    selected.add(first)
    last = multiple.groups.findIndex(ids => ids.includes(first))
  }
  const { confirmed } = targetSelection(multiple, selected)
  const representative = { ...recorded, choices: { ...recorded.choices, ...confirmed } }

  return { group, label: actionIndex(group, representative) }
}
