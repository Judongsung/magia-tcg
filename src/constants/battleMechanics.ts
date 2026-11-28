export const MECHANICS = {
  technologyLimit: 3, poisonDuration: 2, coolingDuration: 2, temporaryExileTurns: 2, discoverCount: 3,
  heavyMachineCost: 5, formationTechnology: 3, codeFormation: 3, codeDraw: 2,
  beatDamage: 2, beatTechnology: 2, beatUses: 1, upgradedBeatUses: 2,
  starSummons: 2, starDamage: 8, starHealing: 5, starAreaDamage: 4, starDraw: 3, heartBuff: 2,
  anchorReduction: 1, neonAttack: 1, roseBuff: 1, sparkAttack: 1, formationTechGain: 1, lethalSurvivalHealth: 1,
} as const

export const HEART = {
  TAG: 'engineer-heart', CODE: 'principia-engineer-heart-code', NEON: 'principia-engineer-heart-neon',
  ANCHOR: 'principia-engineer-heart-anchor', SPARK: 'principia-engineer-heart-spark',
  ROSE: 'principia-engineer-heart-rose', BEAT: 'principia-engineer-heart-beat',
} as const

export const PLACEMENT_SCORE = {
  adjacent: 1.5, adjacentTaunt: 0.8, opposing: 0.8, opposingTaunt: 2.5, distanceFromCenter: 0.08,
} as const

export const STATUS = {
  POISON: 'poison', EXPLOSIVE: 'explosivePoison', LIFESTEAL: 'lifestealPoison',
  COOLING: 'cooling', TECHNOLOGY: 'technologyProgress',
} as const
