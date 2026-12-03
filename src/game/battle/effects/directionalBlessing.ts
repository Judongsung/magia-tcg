import { opponent } from '../players.ts'
import { COMBAT_TAGS } from '../../../constants/battle/rules.ts'
import { MECHANICS, STATUS } from '../../../constants/battle/mechanics.ts'
import { applyStatBuff, grantTag } from '../board/auras.ts'
import { addStatus } from '../board/status.ts'
import { unitAtSlot } from '../board/board.ts'
import type { EffectHandler } from './types.ts'

export const directionalBlessing: EffectHandler = {
  refreshAuras: true,
  apply(context) {
    const { state, owner, source, effect } = context
    const board = state.players[owner].board
    const slot = board.findIndex(unit => unit?.instanceId === source.instanceId)

    if (slot < 0) return

    const right = owner === 0 ? 1 : -1
    const leftAlly = board[slot - right]
    const rightAlly = board[slot + right]
    const facing = unitAtSlot(state.players[opponent(owner)].board, slot)

    if (leftAlly && !leftAlly.tags.includes(COMBAT_TAGS.IMMUNE)) {
      applyStatBuff(state, owner, leftAlly, effect.leftAttack ?? 0, 0)
      grantTag(leftAlly, COMBAT_TAGS.SHIELD)
    }
    if (rightAlly && !rightAlly.tags.includes(COMBAT_TAGS.IMMUNE)) {
      applyStatBuff(state, owner, rightAlly, 0, effect.rightHealth ?? 0)
      grantTag(rightAlly, COMBAT_TAGS.TAUNT)
    }
    if (facing && !facing.tags.includes(COMBAT_TAGS.IMMUNE)) {
      addStatus(facing.statuses ??= {}, STATUS.COOLING, owner, source.instanceId, 1, effect.coolingDuration ?? MECHANICS.COOLING_DURATION)
    }
  },
}
