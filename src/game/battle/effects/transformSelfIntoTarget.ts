import { COMBAT_TAGS } from '../../../constants/battle/rules.ts'
import { cardsById } from '../../../data/cards/index.ts'
import { leaveBoard } from '../board/zones.ts'
import { enterBoard } from '../board/board.ts'
import { boardUnit, unitTargets } from './targets.ts'
import type { EffectHandler } from './types.ts'

export const transformSelfIntoTarget: EffectHandler = {
  refreshAuras: true,
  apply(context) {
    const { state, owner, source } = context
    const host = boardUnit(state, source.instanceId)
    const target = unitTargets(context)[0]

    if (!host || !target) return

    const card = cardsById.get(target.cardId)!
    const slot = state.players[owner].board.indexOf(host)
    const ready = host.attackReady || host.tags.some(tag => tag === COMBAT_TAGS.RUSH || tag === COMBAT_TAGS.CHARGE)

    leaveBoard(state, owner, slot)
    enterBoard(state, owner, slot, { cardId: card.id, instanceId: host.instanceId, attack: card.attack!,
      health: card.health!, maxHealth: card.health!, summonedTurn: host.summonedTurn, attacked: host.attacked,
      tags: [...card.tags], attackReady: Boolean(ready && !host.attacked) })
  },
}
