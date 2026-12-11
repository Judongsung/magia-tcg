import type { AttackTarget, BattleUnit } from '../types.ts'

export function resolveAttackDefender(board: readonly (BattleUnit | null)[], attackerId: number, target: AttackTarget) {
  const requested = board.find(unit => unit?.instanceId === target)
  const protectorId = requested?.attackProtectorId

  if (protectorId === undefined || protectorId === attackerId) return requested

  return board.find(unit => unit?.instanceId === protectorId && unit.health > 0) ?? requested
}
