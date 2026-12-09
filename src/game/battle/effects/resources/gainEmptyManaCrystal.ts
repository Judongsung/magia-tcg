import { BATTLE_RULES } from '../../../../constants/battle/rules.ts'
import type { EffectHandler } from '../types.ts'

export const gainEmptyManaCrystal: EffectHandler = {
  apply({ state, owner, effect }) {
    const player = state.players[owner]

    player.maxMana = Math.min(BATTLE_RULES.MANA_LIMIT, player.maxMana + effect.amount!)
  },
}
