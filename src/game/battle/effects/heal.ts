import { EFFECT_TARGET } from '../../../constants/effects.ts'
import { hasOnlyFields } from './fields.ts'
import type { EffectHandler } from './types.ts'

export const heal: EffectHandler = {
  onDeath: true,
  supports(effect) {
    return effect.target === EFFECT_TARGET.FRIENDLY_HERO
      && Number.isInteger(effect.amount)
      && hasOnlyFields(effect, 'target', 'amount')
  },
  apply({ state, owner, effect }) {
    const player = state.players[owner]

    player.health = Math.min(player.maxHealth, player.health + effect.amount!)
  },
}
