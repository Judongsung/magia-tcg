import type { CardEffect } from '../../../game/cards/definition.ts'
import { effectRows, hasEffectRule, type DraftAbility } from './abilities.ts'

function remapRule(rule: CardEffect, indices: number[]) {
  if (!rule.resultRefs) return rule

  const resultRefs = Object.fromEntries(Object.entries(rule.resultRefs).map(([key, ref]) =>
    [key, { ...ref, resultIndex: indices[ref.resultIndex] ?? -1 }]))

  return { ...rule, resultRefs }
}

// A deleted source must stay invalid even if another row later takes its place.
export function remapResults(previous: DraftAbility[], next: DraftAbility[], heroPower = false): DraftAbility[] {
  return next.map(row => {
    if (!hasEffectRule(row) || !row.rule.resultRefs) return row

    const kind = heroPower ? row.kind : undefined
    const ids = effectRows(next, kind).map(item => item.id)
    const indices = effectRows(previous, kind).map(item => ids.indexOf(item.id))

    return { ...row, rule: remapRule(row.rule, indices) }
  })
}

export function removeSubEffect(effects: CardEffect[], index: number) {
  const indices = effects.map((_, i) => i === index ? -1 : i > index ? i - 1 : i)

  return effects.filter((_, i) => i !== index).map(rule => remapRule(rule, indices))
}
