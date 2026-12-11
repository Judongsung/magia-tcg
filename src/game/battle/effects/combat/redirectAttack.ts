import { unitTargets } from '../targets.ts'
import type { EffectHandler } from '../types.ts'

export const redirectAttack: EffectHandler = {
  apply(context) {
    const { state, owner, source } = context
    const board = state.players[owner].board
    const protector = board.find(unit => unit?.instanceId === source.instanceId)
    const target = unitTargets(context)[0]

    if (!protector || protector.health <= 0 || !target || target === protector || target.health <= 0 || !board.includes(target)) return

    target.attackProtectorId = protector.instanceId
  },
}
