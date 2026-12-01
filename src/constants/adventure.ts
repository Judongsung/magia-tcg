export const ADVENTURE_FIRST_ACT = 1
export const ADVENTURE_ACT_COUNT = 3
export const ADVENTURE_HEALTH = { STARTING: 15, PER_VICTORY: 5, CAP: 30, BONUS: 5 } as const
export const REST_AFTER_VICTORIES = 2
export const REST_OFFER_COUNT = 3
export const OPENING_HAND_REWARD = 1
export const ENCOUNTER_STAGE = {
  FIRST_BATTLE: 'firstBattle',
  SECOND_BATTLE: 'secondBattle',
  ELITE: 'elite',
  BOSS: 'boss',
} as const

export const ADVENTURE_STEP = {
  LEAD: 'lead',
  CARDS: 'cards',
  UNIQUE: 'unique',
  REMOVE: 'remove',
  REST: 'rest',
  BATTLE: 'battle',
  BETWEEN_ACTS: 'betweenActs',
  ENDED: 'ended',
} as const

export const REST_REWARD = {
  HEALTH: 'health',
  OPENING_HAND: 'openingHand',
  CARDS: ADVENTURE_STEP.CARDS,
  FOREIGN: 'foreign',
  REMOVE: ADVENTURE_STEP.REMOVE,
  UNIQUE: ADVENTURE_STEP.UNIQUE,
} as const

export const REST_REWARDS = Object.values(REST_REWARD)

export const ADVENTURE_REWARDS = {
  [ADVENTURE_STEP.LEAD]: { OFFER: 3, MAX_PICKS: 1 },
  [ADVENTURE_STEP.CARDS]: { OFFER: 10, MAX_PICKS: 3, EXTRA_UNIQUE_PERCENT: 3, ELITE_EXTRA_UNIQUE_PERCENT: 10 },
  [ADVENTURE_STEP.REMOVE]: { OFFER: 10, MAX_PICKS: 2 },
  [ADVENTURE_STEP.UNIQUE]: { OFFER: 5, MAX_PICKS: 1 },
} as const
