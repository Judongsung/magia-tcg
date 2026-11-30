import { HERO_TARGET } from '../../../constants/battle/rules.ts'
import { opponent } from '../../../game/battle/players.ts'
import { BATTLE_EVENT } from '../../../constants/battle/events.ts'
import type { BattleLogEntry, PlayerIndex } from '../../../game/battle/types.ts'

export const BATTLE_MOTION_MS = 360

export function battleMotion(events: BattleLogEntry[]) {
  const units = new Set<number>()
  const revealed = new Set<number>()
  const heroes = new Set<PlayerIndex>()
  let attacker: number | undefined

  for (const event of events) {
    if (event.kind === BATTLE_EVENT.REVEAL) revealed.add(event.instanceId)
    if (event.kind === BATTLE_EVENT.ATTACK) {
      attacker = event.attackerId
      if (event.target === HERO_TARGET) heroes.add(opponent(event.owner))
      else units.add(event.target)
    }
    if (event.kind === BATTLE_EVENT.UNIT_DAMAGE) units.add(event.instanceId)
    if (event.kind === BATTLE_EVENT.HERO_DAMAGE || event.kind === BATTLE_EVENT.FATIGUE) heroes.add(event.owner)
  }

  return units.size || heroes.size ? { attacker, units, heroes, revealed } : null
}
