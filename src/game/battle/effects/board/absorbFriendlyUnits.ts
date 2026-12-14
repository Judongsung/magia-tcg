import { boardUnit } from '../../board/positions.ts'
import { ABSORPTION_STATUS_SCORE, STATUS } from '../../../../constants/battle/mechanics.ts'
import { COMBAT_TAGS } from '../../../../constants/battle/rules.ts'
import { battleCards } from '../../cards/cardCatalog.ts'
import { equipmentBonus } from '../../../cards/definition.ts'
import { canLeaveBoardByEffect } from '../../board/board.ts'
import { buffUnit, cardStatBonus, effectSource, permanentStats } from '../../board/statModifiers.ts'
import { grantTag } from '../../board/auras.ts'
import { leaveBoard } from '../../board/zones.ts'
import type { EffectHandler } from '../types.ts'
import type { BattleStatus } from '../../types.ts'

function absorptionScore(key: string, status: BattleStatus) {
  if (key === STATUS.POISON) return status.stacks

  const duration = status.duration ?? ABSORPTION_STATUS_SCORE.PERMANENT_DURATION
  const weight = ABSORPTION_STATUS_SCORE.PRIMARY_WEIGHT

  if (key === STATUS.COOLING) return duration * weight + status.stacks

  return status.stacks * weight + duration
}

function shouldInheritStatus(key: string, current: BattleStatus | undefined, next: BattleStatus) {
  if (!current) return true

  const currentScore = absorptionScore(key, current)
  const nextScore = absorptionScore(key, next)

  if (currentScore !== nextScore) return nextScore > currentScore

  return (next.duration ?? Infinity) > (current.duration ?? Infinity)
}

export const absorbFriendlyUnits: EffectHandler = {
  refreshAuras: true,
  apply(context) {
    const { state, owner } = context
    const host = boardUnit(state, context.context?.hostId)
    const player = state.players[owner]

    if (!host) return

    let attack = 0
    let health = 0

    for (const [slot, unit] of player.board.entries()) {
      if (!unit || unit === host || unit.health <= 0 || !canLeaveBoardByEffect(unit)) continue

      const equipment = (unit.equipment ?? []).map(entry => equipmentBonus(battleCards(state).get(entry.cardId)!, cardStatBonus(entry)))
      const equipmentAttack = equipment.reduce((total, equip) => total + (equip.attack ?? 0), 0)
      const equipmentHealth = equipment.reduce((total, equip) => total + (equip.health ?? 0), 0)
      const base = permanentStats(unit)
      const safeAttack = base.attack - (unit.absorbedAttack ?? 0) + equipmentAttack
      const safeHealth = base.health - (unit.absorbedHealth ?? 0) + equipmentHealth

      attack += Math.max(0, safeAttack)
      health += Math.min(Math.max(1, safeHealth), unit.health)
      for (const tag of Object.values(COMBAT_TAGS)) {
        if (tag !== COMBAT_TAGS.IMMUNE && unit.tags.includes(tag)) grantTag(host, tag)
      }
      host.statuses ??= {}
      for (const [key, next] of Object.entries(unit.statuses ?? {})) {
        const current = host.statuses[key]

        if (shouldInheritStatus(key, current, next)) host.statuses[key] = { ...next }
      }
      player.graveyard.push(leaveBoard(state, owner, slot))
    }
    buffUnit(host, attack, health, effectSource(owner, context.source, context.path))
    host.absorbedAttack = (host.absorbedAttack ?? 0) + attack
    host.absorbedHealth = (host.absorbedHealth ?? 0) + health
  },
}
