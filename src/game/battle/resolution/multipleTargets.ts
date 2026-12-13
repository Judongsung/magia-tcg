import { CHOICE_SUFFIX } from '../../../constants/cards/effects.ts'
import type { CardEffect } from '../../cards/definition.ts'
import type { EffectSelections } from '../types.ts'
import { joinChoices, type ChoiceDisplay, type ChoicePlan } from './choicePlan.ts'

const SKIP = 'skip'
type MultipleTargets = NonNullable<ChoiceDisplay['multiple']>

function memberKey(path: string, index: number) {
  return path + CHOICE_SUFFIX.MEMBER + index
}

// Include or skip each instance in zone order. Equal suffixes share the same plan,
// so even large piles need no list of subsets or permutations.
export function multipleTargetPlan(path: string, groups: number[][], selection: NonNullable<CardEffect['selection']>,
  kind: ChoiceDisplay['kind'], next: ChoicePlan) {
  const min = selection.min
  const max = Math.min(groups.length, selection.max ?? groups.length)
  const display: ChoiceDisplay = { kind, multiple: { key: path, groups, min, max } }
  const cache = new Map<number, ChoicePlan>()

  function build(index: number, count: number): ChoicePlan {
    if (count > max || count + groups.length - index < min) return null
    if (index === groups.length) return next

    const position = index * (max + 1) + count
    if (cache.has(position)) return cache.get(position)!

    const key = memberKey(path, index)
    const included = build(index + 1, count + 1)
    const plan = joinChoices([
      ...groups[index].map(id => ({ choice: [key, id, display] as const, next: included })),
      { choice: [key, SKIP, display], next: build(index + 1, count) },
    ])
    cache.set(position, plan)

    return plan
  }

  return build(0, 0)
}

export function targetSelection(group: MultipleTargets, selected: ReadonlySet<number>) {
  const choices: EffectSelections = {}
  let count = 0
  const options = group.groups.flatMap((ids, index) => {
    const picked = ids.find(id => selected.has(id))
    const full = picked !== undefined || selected.size >= group.max

    choices[memberKey(group.key, index)] = picked ?? SKIP
    if (picked !== undefined) count++

    return ids.map(value => ({ value, selected: value === picked, unavailable: full && value !== picked }))
  })
  const valid = count === selected.size && count >= group.min && count <= group.max

  return { options, confirmed: valid ? choices : undefined }
}

export function selectedTargets(path: string, choices: EffectSelections) {
  const ids: number[] = []

  for (let index = 0; Object.hasOwn(choices, memberKey(path, index)); index++) {
    const value = choices[memberKey(path, index)]

    if (typeof value === 'number') ids.push(value)
  }

  return ids
}
