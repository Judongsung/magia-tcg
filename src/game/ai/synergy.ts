import { SYNERGY_SUPPORT } from '../../constants/battle/ai.ts'
import { BATTLE_VALUE, MODIFIER_SIDE } from '../../constants/battle/values.ts'
import { CARD_TYPES } from '../../constants/cards/definition.ts'
import { EFFECT, EFFECT_SIDE } from '../../constants/cards/effects.ts'
import { battleCards } from '../battle/cards/cardCatalog.ts'
import type { BattleCard, BattleState, PlayerIndex } from '../battle/types.ts'
import type { CardDefinition, CardEffect } from '../cards/definition.ts'
import type { ValueModifier } from '../cards/valueModifier.ts'

function hasEffect(effects: CardEffect[], matches: (effect: CardEffect) => boolean): boolean {
  return effects.some(effect => matches(effect)
    || (effect.effects && hasEffect(effect.effects, matches))
    || effect.branches?.some(branch => hasEffect(branch.effects, matches))
    || effect.options?.some(option => hasEffect(option.effects, matches)))
}

function benefits(card: CardDefinition, modifier: ValueModifier) {
  const matchesTag = !modifier.tag || card.tags.includes(modifier.tag)

  if (modifier.value === BATTLE_VALUE.UNIT_ATTACK || modifier.value === BATTLE_VALUE.UNIT_HEALTH) {
    return matchesTag && card.type === CARD_TYPES.UNIT
  }
  if (modifier.value === BATTLE_VALUE.STATUS_STACKS) {
    return hasEffect(card.effects, effect => effect.type === EFFECT.APPLY_STATUS && effect.applierSide !== EFFECT_SIDE.ENEMY
      && (effect.status === modifier.status || effect.ifTargetHasStatus?.applyStatus === modifier.status))
  }
  if (modifier.value !== BATTLE_VALUE.EFFECT_DAMAGE) return false

  return hasEffect(card.effects, effect => {
    const multiplier = effect.resultRefs?.amount?.multiplier

    return (matchesTag && (effect.type === EFFECT.DAMAGE || effect.type === EFFECT.DAMAGE_FROM_STATUS))
      || (typeof multiplier === 'object' && multiplier.tag === modifier.tag)
  })
}

function support(root: BattleState, owner: PlayerIndex, modifier: ValueModifier) {
  const cards = battleCards(root)
  const player = root.players[owner]

  function createsBeneficiary(effect: CardEffect) {
    if (effect.type !== EFFECT.CREATE_CARD && effect.type !== EFFECT.CREATE_ADJUSTED_CARD) return false
    if (!effect.cardId || effect.side === EFFECT_SIDE.ENEMY) return false

    const generated = cards.get(effect.cardId)

    return !!generated && benefits(generated, modifier)
  }

  function count(entries: BattleCard[], weights: { DIRECT: number; GENERATOR: number }) {
    let total = 0

    for (const entry of entries) {
      const card = cards.get(entry.cardId)!

      if (benefits(card, modifier)) total += weights.DIRECT
      else if (hasEffect(card.effects, createsBeneficiary)) total += weights.GENERATOR
    }

    return total
  }

  return count(player.hand, SYNERGY_SUPPORT.HAND) + count(player.deck, SYNERGY_SUPPORT.DECK)
}

// Keep the same evidence across branches so spending a beneficiary never forfeits the bonus.
export function synergyBonus(root: BattleState, owner: PlayerIndex) {
  const previous = root.valueModifiers?.length ?? 0
  const cache = new Map<string, number>()

  return (next: BattleState) => {
    const modifiers = next.valueModifiers
    if (!modifiers || modifiers.length <= previous || next.result) return 0

    let score = 0

    for (let i = previous; i < modifiers.length; i++) {
      const entry = modifiers[i]
      const { modifier } = entry

      if (entry.owner !== owner || modifier.side === MODIFIER_SIDE.ENEMY || modifier.amount <= 0) continue

      const key = modifier.value + '/' + (modifier.tag ?? modifier.status ?? '')
      let value = cache.get(key)

      if (value === undefined) {
        value = Math.sqrt(support(root, owner, modifier))
        cache.set(key, value)
      }
      score += modifier.amount * value
    }

    return score
  }
}
