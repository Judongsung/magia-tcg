import { BATTLE_RULES } from '../../../../constants/battle/rules.ts'
import type { EffectHandler } from '../types.ts'

export const changeMana: EffectHandler = {
  apply({ state, owner, effect }) {
    const player = state.players[owner]

    player.mana = Math.max(0, Math.min(BATTLE_RULES.MANA_LIMIT, player.mana + effect.amount!))
  },
}

export const spendAllMana: EffectHandler = {
  apply({ state, owner, result }) {
    const player = state.players[owner]

    result.manaSpent = player.mana
    player.mana = 0
  },
}
