import { CARD_ZONE } from '../../../../constants/cards/effects.ts'
import { moveCard as move } from '../../board/zones.ts'
import { resolvedIds } from '../targets.ts'
import type { EffectHandler } from '../types.ts'

export const destroyEquipment: EffectHandler = {
  refreshAuras: true,
  apply(context) {
    const { state, owner, effect } = context

    for (const id of resolvedIds(context)) move(state, owner, id, { ...effect, to: CARD_ZONE.GRAVEYARD })
  },
}
