import type { BattleLogEntry, PlayerIndex } from '../../game/battle/types.ts'

export const BATTLE_MOTION_MS = 360

export function battleMotion(events: BattleLogEntry[]) {
  const units = new Set<number>()
  const heroes = new Set<PlayerIndex>()
  let attacker: number | undefined

  for (const event of events) {
    if (event.kind === 'attack') {
      attacker = event.attackerId
      if (event.target === 'hero') heroes.add(event.owner === 0 ? 1 : 0)
      else units.add(event.target)
    }
    if (event.kind === 'unitDamage') units.add(event.instanceId)
    if (event.kind === 'heroDamage' || event.kind === 'fatigue') heroes.add(event.owner)
  }

  return units.size || heroes.size ? { attacker, units, heroes } : null
}
