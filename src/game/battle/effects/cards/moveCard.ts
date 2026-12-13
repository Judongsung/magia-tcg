import { CARD_ZONE } from '../../../../constants/cards/effects.ts'
import { moveCard as move } from '../../board/zones.ts'
import { resolvedIds } from '../targets.ts'
import type { EffectHandler } from '../types.ts'

export const moveCard: EffectHandler = {
  apply(context) {
    const { state, owner, effect } = context
    const targets = resolvedIds(context)

    for (let index = context.context?.nextMoveIndex ?? 0; index < targets.length; index++) {
      if (!move(state, owner, targets[index], effect, context.result)) continue
      if (effect.to === CARD_ZONE.BOARD && index + 1 < targets.length) {
        // The next move must wait for the pending unit to occupy its slot.
        return { resume: true, effects: [effect], path: context.path, context: { ...context.context, nextMoveIndex: index + 1 } }
      }
    }
  },
}
