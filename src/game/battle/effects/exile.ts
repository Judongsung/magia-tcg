import { CARD_ZONE, TRIGGER } from '../../../constants/cards/effects.ts'
import { moveCard as move } from '../board/zones.ts'
import { isVictorySpell } from '../spellObjective.ts'
import { resolvedIds } from './targets.ts'
import type { EffectHandler } from './types.ts'

export const exile: EffectHandler = {
  apply(context) {
    const { state, owner, effect, source } = context
    const seal = effect.trigger === TRIGGER.PLAY && isVictorySpell(state, owner, source.cardId)

    for (const id of [...resolvedIds(context), ...resolvedIds(context, true)]) move(state, owner, id, { ...effect, to: CARD_ZONE.EXILE }, seal)
  },
}
