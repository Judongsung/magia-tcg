import { BATTLE_RULES } from '../../../constants/battle.ts'
import { hasOnlyFields } from './fields.ts'
import type { EffectHandler } from './types.ts'

export const gainMana: EffectHandler = {
  supports(effect) {
    return Number.isInteger(effect.amount) && hasOnlyFields(effect, 'amount')
  },
  apply({ state, owner, effect }) {
    const player = state.players[owner]

    player.mana = Math.min(BATTLE_RULES.manaLimit, player.mana + effect.amount!)
  },
}
