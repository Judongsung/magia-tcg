export const SAMPLE_SCENE = {
  BATTLE: 'battle',
  OPENING: 'opening',
  FORBIDDEN_TOME: 'forbidden-tome',
  IRON_MOUNTAIN: 'iron-mountain',
} as const

export type SampleScene = (typeof SAMPLE_SCENE)[keyof typeof SAMPLE_SCENE]

export const IRON_MOUNTAIN_SAMPLE_RULES = {
  TIME_FREEZE_COST: 100,
  TIME_FREEZE_COST_PER_DAMAGE: -1,
  ENEMY_HEALTH: Number.MAX_SAFE_INTEGER,
} as const
