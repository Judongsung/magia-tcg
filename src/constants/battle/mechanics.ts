export const DAMAGE_KIND = {
  EFFECT: 'effect',
  COMBAT: 'combat',
  POISON: 'poison',
} as const

export const MECHANICS = {
  DEFAULT_REVIVE_COUNT: 3,
  TECHNOLOGY_LIMIT: 3,
  POISON_STACK_DECAY: 1,
  COOLING_DURATION: 2,
  TEMPORARY_EXILE_TURNS: 2,
  DISCOVER_COUNT: 3,
  HEAVY_MACHINE_COST: 5,
  LETHAL_SURVIVAL_HEALTH: 1,
} as const

export const ABSORPTION_STATUS_SCORE = {
  PERMANENT_DURATION: 1_000_000,
  PRIMARY_WEIGHT: 100,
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
