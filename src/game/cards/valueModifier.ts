import { BATTLE_VALUE, MODIFIER_SIDE } from '../../constants/battle/values.ts'
import { EFFECT_SIDE } from '../../constants/cards/effects.ts'
import { STATUS } from '../../constants/battle/mechanics.ts'

export type BattleValue = typeof BATTLE_VALUE[keyof typeof BATTLE_VALUE]
type Side = typeof MODIFIER_SIDE[keyof typeof MODIFIER_SIDE]
type Status = typeof STATUS.POISON | typeof STATUS.TECHNOLOGY
const TAG_FILTER_VALUES = [BATTLE_VALUE.UNIT_ATTACK, BATTLE_VALUE.UNIT_HEALTH, BATTLE_VALUE.EFFECT_DAMAGE] as const
type TagFilterValue = typeof TAG_FILTER_VALUES[number]

export type ValueModifier = { side: Side; amount: number; linkedToSide?: typeof EFFECT_SIDE[keyof typeof EFFECT_SIDE] } & (
  | { value: typeof BATTLE_VALUE.STATUS_STACKS; status: Status; tag?: never }
  | { value: TagFilterValue; status?: never; tag?: string }
  | { value: Exclude<BattleValue, typeof BATTLE_VALUE.STATUS_STACKS | TagFilterValue>; status?: never; tag?: never }
)

export function supportsTagFilter(value: BattleValue | undefined): value is TagFilterValue {
  return TAG_FILTER_VALUES.some(candidate => candidate === value)
}

export function supportsLinkFilter(value: BattleValue | undefined) {
  return value === BATTLE_VALUE.UNIT_ATTACK || value === BATTLE_VALUE.UNIT_HEALTH
}

export function newValueModifier(value: BattleValue = BATTLE_VALUE.STATUS_STACKS, side: Side = MODIFIER_SIDE.FRIENDLY, amount = 1): ValueModifier {
  return value === BATTLE_VALUE.STATUS_STACKS
    ? { value, status: STATUS.POISON, side, amount }
    : { value, side, amount }
}

export function validValueModifier(input: unknown): input is ValueModifier {
  if (!input || typeof input !== 'object') return false

  const modifier = input as Partial<ValueModifier>

  return Object.values(MODIFIER_SIDE).some(side => side === modifier.side)
    && Number.isSafeInteger(modifier.amount) && modifier.amount !== 0
    && Object.values(BATTLE_VALUE).some(value => value === modifier.value)
    && (modifier.linkedToSide === undefined || (supportsLinkFilter(modifier.value)
      && Object.values(EFFECT_SIDE).some(side => side === modifier.linkedToSide)))
    && (modifier.tag === undefined || (supportsTagFilter(modifier.value) && typeof modifier.tag === 'string' && modifier.tag.trim().length > 0))
    && (modifier.value === BATTLE_VALUE.STATUS_STACKS
      ? modifier.status === STATUS.POISON || modifier.status === STATUS.TECHNOLOGY
      : modifier.status === undefined)
}
