export const RESULT_FIELD = {
  DRAWN: 'drawnCards', MOVED: 'movedCards', CREATED: 'createdCards', SUMMONED: 'summonedUnits',
  TARGETS: 'targets', SURVIVORS: 'survivingTargets', DESTROYED: 'destroyedUnits',
  DAMAGE: 'damageDealt', HEALED: 'healed', CONSUMED: 'consumedCount', PRIOR_STATUS: 'priorStatus',
  HAND_CARD_COUNT: 'handCardCount',
  MANA_SPENT: 'manaSpent',
  HEALTH_LOST: 'healthLost',
  SACRIFICED: 'sacrificedCount', ATTACK: 'sacrificedAttack', HEALTH: 'sacrificedHealth',
  DELAYED_RETURNS: 'delayedReturnCount',
} as const

export const RESULT_USE = {
  CONDITION: 'condition', TARGET: 'target', AMOUNT: 'amount', ATTACK: 'attack', HEALTH: 'health',
  SUMMON_ATTACK: 'summonAttack', SUMMON_HEALTH: 'summonHealth',
} as const

export type ResultField = (typeof RESULT_FIELD)[keyof typeof RESULT_FIELD]
export type ResultUse = (typeof RESULT_USE)[keyof typeof RESULT_USE]
