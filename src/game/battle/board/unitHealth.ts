import type { BattleUnit } from '../types.ts'

export function unitDamageTaken(unit: BattleUnit) {
  // Older battle snapshots only store the two health values.
  return unit.damageTaken ?? unit.maxHealth - unit.health
}

export function setUnitHealth(unit: BattleUnit, health: number) {
  unit.health = health
  if (health === unit.maxHealth) delete unit.damageTaken
  else unit.damageTaken = unit.maxHealth - health
}
