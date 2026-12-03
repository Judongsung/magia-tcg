import { EFFECT_SIDE } from '../cards/effects.ts'

export const BATTLE_VALUE = {
  STATUS_STACKS: 'statusStacks',
  EFFECT_DAMAGE: 'effectDamage',
  UNIT_ATTACK: 'unitAttack',
  UNIT_HEALTH: 'unitHealth',
  BUFF_ATTACK: 'buffAttack',
  BUFF_HEALTH: 'buffHealth',
} as const

export const MODIFIER_SIDE = { ...EFFECT_SIDE, BOTH: 'both' } as const
