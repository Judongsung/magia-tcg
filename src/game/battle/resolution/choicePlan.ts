import { CHOICE_KIND } from '../../../constants/battle/input.ts'
import type { EffectSelections } from '../types.ts'

type ChoiceValue = EffectSelections[string]
export interface ChoiceDisplay {
  kind: typeof CHOICE_KIND[keyof typeof CHOICE_KIND]
  cardId?: string
  multiple?: { key: string; groups: number[][]; min: number; max: number }
}

type Choice = readonly [key: string, value: ChoiceValue, display?: ChoiceDisplay]
type Branch = { choice?: Choice; next: ChoicePlan }
type ChoiceNode = { count: bigint; branches: { choice?: Choice; next: ChoiceNode }[] }

// Branches may share a continuation. Keep the graph cloneable for pending battle decisions.
export type ChoicePlan = ChoiceNode | null

export const COMPLETE_CHOICE: ChoicePlan = { count: 1n, branches: [] }

export function joinChoices(branches: Branch[]): ChoicePlan {
  const reachable = branches.flatMap(({ choice, next }) => next ? [{ choice, next }] : [])

  if (!reachable.length) return null
  if (reachable.length === 1 && !reachable[0].choice) return reachable[0].next

  return { count: reachable.reduce((count, branch) => count + branch.next.count, 0n), branches: reachable }
}

export function choiceOptions(key: string, values: ChoiceValue[], describe?: (value: ChoiceValue) => ChoiceDisplay) {
  return joinChoices(values.map(value => ({ choice: [key, value, describe?.(value)], next: COMPLETE_CHOICE })))
}

export function selectionAt(plan: ChoicePlan, index: bigint, displays?: Map<string, ChoiceDisplay | undefined>): EffectSelections | undefined {
  if (!plan || index < 0n || index >= plan.count) return

  const selections: EffectSelections = {}
  let node = plan

  while (node.branches.length) {
    for (const { choice, next } of node.branches) {
      if (index >= next.count) {
        index -= next.count
        continue
      }
      if (choice) {
        Object.defineProperty(selections, choice[0], { value: choice[1], enumerable: true, configurable: true, writable: true })
        displays?.set(choice[0], choice[2])
      }
      node = next
      break
    }
  }

  return selections
}

function followChoice(plan: ChoicePlan, key: string, value: ChoiceValue, memo = new Map<ChoicePlan, ChoicePlan>()): ChoicePlan {
  if (!plan?.branches.length) return null
  if (memo.has(plan)) return memo.get(plan)!

  const result = joinChoices(plan.branches.map(({ choice, next }) => {
    if (choice?.[0] === key) return { next: choice[1] === value ? next : null }

    return { choice, next: followChoice(next, key, value, memo) }
  }))

  memo.set(plan, result)

  return result
}

export function remainingChoices(plan: ChoicePlan, picked: EffectSelections) {
  for (const [key, value] of Object.entries(picked)) plan = followChoice(plan, key, value)

  return plan
}

export function requireChoiceValue(plan: ChoicePlan, values: ReadonlySet<ChoiceValue>, memo = new Map<ChoicePlan, ChoicePlan>()): ChoicePlan {
  if (!plan?.branches.length) return null
  if (memo.has(plan)) return memo.get(plan)!

  const result = joinChoices(plan.branches.map(({ choice, next }) => ({
    choice, next: choice && values.has(choice[1]) ? next : requireChoiceValue(next, values, memo),
  })))

  memo.set(plan, result)

  return result
}

export function nextChoices(plan: ChoicePlan) {
  const options: Choice[] = []
  const seen = new Map<string, Set<ChoiceValue>>()
  const visited = new Set<ChoicePlan>()
  let complete = false

  function visit(node: ChoicePlan) {
    if (!node || visited.has(node)) return

    visited.add(node)
    if (!node.branches.length) complete = true
    for (const { choice, next } of node.branches) {
      if (!choice) {
        visit(next)
        continue
      }

      const [key, value] = choice
      const values = seen.get(key) ?? new Set<ChoiceValue>()

      if (!values.has(value)) options.push(choice)
      values.add(value)
      seen.set(key, values)
    }
  }

  visit(plan)

  return { options, complete }
}

export function selectionIndex(plan: ChoicePlan, picked: EffectSelections) {
  function find(node: ChoicePlan, remaining: number): bigint | undefined {
    if (!node) return
    if (!node.branches.length) return remaining === 0 ? 0n : undefined

    let offset = 0n

    for (const { choice, next } of node.branches) {
      const allowed = !choice || (Object.hasOwn(picked, choice[0]) && picked[choice[0]] === choice[1])
      const index = allowed ? find(next, remaining - Number(Boolean(choice))) : undefined

      if (index !== undefined) return offset + index
      offset += next.count
    }
  }

  return find(plan, Object.keys(picked).length)
}

export function normalizeSelections(plan: ChoicePlan) {
  const branches: Branch[] = []

  // Imported effects may assign a mode key twice. Resolve that overwrite in the original action order.
  for (let index = 0n; index < (plan?.count ?? 0n); index++) {
    const displays = new Map<string, ChoiceDisplay | undefined>()
    const choices = Object.entries(selectionAt(plan, index, displays)!)
    const next = choices.reduceRight<ChoicePlan>((child, choice) => joinChoices([{ choice: [choice[0], choice[1], displays.get(choice[0])], next: child }]), COMPLETE_CHOICE)

    branches.push({ next })
  }

  return joinChoices(branches)
}

function withoutSelections(plan: ChoicePlan, excluded: ChoicePlan): ChoicePlan {
  if (!plan || !excluded) return plan
  if (plan === excluded) return null
  if (!plan.branches.length) return nextChoices(excluded).complete ? null : plan

  return joinChoices(plan.branches.map(({ choice, next }) => ({
    choice, next: withoutSelections(next, choice ? followChoice(excluded, choice[0], choice[1]) : excluded),
  })))
}

// Removing deferred decisions can merge otherwise distinct plays. Keep the first occurrence in play order.
export function omitChoices(plan: ChoicePlan, omitted: Set<string>, memo = new Map<ChoicePlan, ChoicePlan>()): ChoicePlan {
  if (!plan?.branches.length) return plan
  if (memo.has(plan)) return memo.get(plan)!

  const branches = plan.branches.map(({ choice, next }) => ({
    choice: choice && !omitted.has(choice[0]) ? choice : undefined,
    next: omitChoices(next, omitted, memo),
  }))
  const key = branches[0].choice?.[0]
  const distinct = key !== undefined && branches.every(branch => branch.choice?.[0] === key)
    && new Set(branches.map(branch => branch.choice![1])).size === branches.length
  let result: ChoicePlan = null

  if (distinct) result = joinChoices(branches)
  else {
    for (const branch of branches) {
      const unique = withoutSelections(joinChoices([branch]), result)

      if (unique) result = joinChoices([{ next: result }, { next: unique }])
    }
  }
  memo.set(plan, result)

  return result
}
