import { CARD_ZONE } from '../../../constants/effects.ts'
import { moveCard as move } from '../zones.ts'
import { resolvedIds } from './targets.ts'
import type { EffectHandler } from './types.ts'

export const exile: EffectHandler = {
  apply(context) {
    const { state, owner, effect } = context

    for (const id of [...resolvedIds(context), ...resolvedIds(context, true)]) move(state, owner, id, { ...effect, to: CARD_ZONE.EXILE })
  },
}
