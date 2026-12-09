import { COMBAT_TAGS } from '../../../../constants/battle/rules.ts'
import { battleCards } from '../../cards/cardCatalog.ts'
import { leaveBoard } from '../../board/zones.ts'
import { canLeaveBoardByEffect, canReceiveEffect, enterBoard, unitPlacementSlots, usesWholeBoard } from '../../board/board.ts'
import { boardUnit, unitTargets } from '../targets.ts'
import type { EffectHandler } from '../types.ts'

export const transformSelfIntoTarget: EffectHandler = {
  refreshAuras: true,
  apply(context) {
    const { state, owner, source } = context
    const host = boardUnit(state, source.instanceId)
    const target = unitTargets(context)[0]

    if (!host || !target || !canLeaveBoardByEffect(host) || !canReceiveEffect(host, context.effect)) return

    const card = battleCards(state).get(target.cardId)!
    const player = state.players[owner]
    const slot = player.board.indexOf(host)
    const remaining = { ...player, board: player.board.map(unit => unit === host ? null : unit) }
    const slots = unitPlacementSlots(state, remaining, card)
    const destination = usesWholeBoard(card) ? slots[0] : slot
    const ready = host.attackReady || host.tags.some(tag => tag === COMBAT_TAGS.RUSH || tag === COMBAT_TAGS.CHARGE)

    if (destination === undefined || !slots.includes(destination)) return

    leaveBoard(state, owner, slot)
    enterBoard(state, owner, destination, { cardId: card.id, instanceId: host.instanceId, attack: card.attack!,
      health: card.health!, maxHealth: card.health!, summonedTurn: host.summonedTurn, attacked: host.attacked,
      tags: [...card.tags], attackReady: Boolean(ready && !host.attacked) })
  },
}
