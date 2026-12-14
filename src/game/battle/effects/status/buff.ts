import { applyStatBuff } from '../../board/auras.ts'
import { boardUnit } from '../../board/positions.ts'
import { EFFECT_TARGET, TRIGGER } from '../../../../constants/cards/effects.ts'
import { cardBuffZone } from '../../../cards/effectSpecs.ts'
import { CARD_TYPES } from '../../../../constants/cards/definition.ts'
import { battleCards } from '../../cards/cardCatalog.ts'
import type { StatBonus } from '../../../cards/definition.ts'
import type { BattleCard } from '../../types.ts'
import { statBuffGain } from '../../values.ts'
import { resolvedIds, unitTargets } from '../targets.ts'
import type { EffectHandler } from '../types.ts'

export function addCardStatBonus(card: BattleCard, gain: StatBonus) {
  const bonus = card.statBonus ??= { attack: 0, health: 0 }

  bonus.attack += gain.attack
  bonus.health += gain.health
}

export const buff: EffectHandler = {
  refreshAuras: true,
  apply(context) {
    const { state, owner, effect, source } = context
    const { attack = 0, health = 0, duration } = effect
    const zone = cardBuffZone(effect.target)

    if (effect.target === EFFECT_TARGET.SELF_CARD && context.trigger === TRIGGER.EQUIP) {
      const host = boardUnit(state, context.context?.hostId)
      const equipment = host?.equipment?.find(entry => entry.instanceId === source.instanceId)

      if (equipment && (attack || health)) addCardStatBonus(equipment, statBuffGain(state, owner, attack, health))

      return
    }

    if (zone) {
      if (duration != null) throw new Error('A stat buff on a card outside the board cannot have a duration')

      const ids = resolvedIds(context)
      const gain = statBuffGain(state, owner, attack, health)

      for (const card of state.players[owner][zone]) {
        if (!ids.includes(card.instanceId) || battleCards(state).get(card.cardId)?.type !== CARD_TYPES.UNIT) continue
        if (effect.target === EFFECT_TARGET.SELF_CARD && card.cardId !== source.cardId) continue

        addCardStatBonus(card, gain)
      }

      return
    }

    for (const unit of unitTargets(context)) {
      applyStatBuff(state, owner, unit, attack, health, duration)
    }
  },
}
