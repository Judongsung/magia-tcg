import { CARD_TAG } from '../cards/definition.ts'

export const DAMAGE_KIND = {
  EFFECT: 'effect',
  COMBAT: 'combat',
  POISON: 'poison',
} as const

export const MECHANICS = {
  STAR_SLOTS: { SUMMON: 1, DAMAGE: 2, PROTECT: 3, AREA_DAMAGE: 4, DRAW: 5, RALLY: 6 },
  DEFAULT_REVIVE_COUNT: 3,
  TECHNOLOGY_LIMIT: 3,
  POISON_DURATION: 2,
  COOLING_DURATION: 2,
  TEMPORARY_EXILE_TURNS: 2,
  DISCOVER_COUNT: 3,
  HEAVY_MACHINE_COST: 5,
  FORMATION_TECHNOLOGY: 3,
  CODE_FORMATION: 3,
  CODE_DRAW: 2,
  BEAT_DAMAGE: 2,
  BEAT_TECHNOLOGY: 2,
  BEAT_USES: 1,
  UPGRADED_BEAT_USES: 2,
  STAR_SUMMONS: 2,
  STAR_DAMAGE: 8,
  STAR_HEALING: 5,
  STAR_AREA_DAMAGE: 4,
  STAR_DRAW: 3,
  HEART_BUFF: 2,
  ANCHOR_REDUCTION: 1,
  NEON_ATTACK: 1,
  ROSE_BUFF: 1,
  SPARK_ATTACK: 1,
  FORMATION_TECH_GAIN: 1,
  LETHAL_SURVIVAL_HEALTH: 1,
} as const

export const ABSORPTION_STATUS_SCORE = {
  PERMANENT_DURATION: 1_000_000,
  PRIMARY_WEIGHT: 100,
} as const

export const HEART = {
  TAG: CARD_TAG.ENGINEER_HEART,
  CODE: 'principia-engineer-heart-code',
  NEON: 'principia-engineer-heart-neon',
  ANCHOR: 'principia-engineer-heart-anchor',
  SPARK: 'principia-engineer-heart-spark',
  ROSE: 'principia-engineer-heart-rose',
  BEAT: 'principia-engineer-heart-beat',
} as const

export const PLACEMENT_SCORE = {
  ADJACENT: 1.5,
  ADJACENT_TAUNT: 0.8,
  OPPOSING: 0.8,
  OPPOSING_TAUNT: 2.5,
  DISTANCE_FROM_CENTER: 0.08,
} as const

export const STATUS = {
  POISON: 'poison',
  EXPLOSIVE: 'explosivePoison',
  LIFESTEAL: 'lifestealPoison',
  COOLING: 'cooling',
  TECHNOLOGY: 'technologyProgress',
} as const
