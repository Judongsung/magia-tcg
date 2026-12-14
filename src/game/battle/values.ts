import { BATTLE_VALUE, MODIFIER_SIDE } from '../../constants/battle/values.ts'
import type { BattleValue, ValueModifier } from '../cards/valueModifier.ts'
import type { TaggedDamageMultiplier } from '../cards/definition.ts'
import { sourceValueModifiers, valueSources } from './hooks.ts'
import { effectOwner } from './players.ts'
import { effectSource } from './board/statModifiers.ts'
import type { BattleState, EffectSource, PlayerIndex } from './types.ts'

const VALUE_PATH = 'valueModifiers'

export function valueAdjustment(state: BattleState, owner: PlayerIndex, value: BattleValue, options: {
  trace?: (amount: number, source?: EffectSource) => void
  status?: string; tags?: readonly string[]; links?: readonly number[]; entering?: readonly ValueModifier[]; taggedOnly?: boolean
} = {}) {
  const { status, tags, links, entering } = options
  const sources = valueSources(state)

  if (!state.valueModifiers?.length && !sources?.length && !entering?.length) return 0

  function contribution(sourceOwner: PlayerIndex, modifier: ValueModifier) {
    if (modifier.value !== value || modifier.status !== status) return 0
    if (modifier.side !== MODIFIER_SIDE.BOTH && effectOwner(sourceOwner, modifier.side) !== owner) return 0
    if (options.taggedOnly && !modifier.tag) return 0
    if (modifier.tag && !tags?.includes(modifier.tag)) return 0
    if (modifier.linkedToSide) {
      const side = effectOwner(sourceOwner, modifier.linkedToSide)

      if (!links?.length || !state.players[side].board.some(unit => unit && links.includes(unit.instanceId))) return 0
    }

    return modifier.amount
  }

  let adjustment = 0

  for (const modifier of entering ?? []) adjustment += contribution(owner, modifier)
  for (const entry of state.valueModifiers ?? []) {
    const amount = contribution(entry.owner, entry.modifier)
    adjustment += amount
    if (amount) options.trace?.(amount, entry.source)
  }
  for (const source of sources ?? []) {
    const modifiers = sourceValueModifiers(state, source) ?? []
    for (let index = 0; index < modifiers.length; index++) {
      const amount = contribution(source.owner, modifiers[index])
      adjustment += amount
      if (amount) options.trace?.(amount, effectSource(source.owner, source.source, VALUE_PATH + '/' + index))
    }
  }

  return adjustment
}

export function damageMultiplier(state: BattleState, owner: PlayerIndex, multiplier: TaggedDamageMultiplier) {
  // Untagged damage bonuses apply once to the final hit.
  const adjustment = valueAdjustment(state, owner, multiplier.value, { tags: [multiplier.tag], taggedOnly: true })

  return Math.max(0, multiplier.base + adjustment)
}

export function effectDamage(state: BattleState, owner: PlayerIndex, amount: number, tags?: readonly string[]) {
  return Math.max(0, amount + valueAdjustment(state, owner, BATTLE_VALUE.EFFECT_DAMAGE, { tags }))
}

export function statusStacks(state: BattleState, owner: PlayerIndex, status: string, stacks = 1) {
  return Math.max(0, stacks + valueAdjustment(state, owner, BATTLE_VALUE.STATUS_STACKS, { status }))
}

export function buffAmount(state: BattleState, owner: PlayerIndex, value: typeof BATTLE_VALUE.BUFF_ATTACK | typeof BATTLE_VALUE.BUFF_HEALTH, amount: number) {
  return amount > 0 ? Math.max(0, amount + valueAdjustment(state, owner, value)) : amount
}

export function statBuffGain(state: BattleState, owner: PlayerIndex, attack: number, health: number) {
  return {
    attack: buffAmount(state, owner, BATTLE_VALUE.BUFF_ATTACK, attack),
    health: buffAmount(state, owner, BATTLE_VALUE.BUFF_HEALTH, health),
  }
}
