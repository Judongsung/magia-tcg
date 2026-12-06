import { CREATED_CARD_SOURCE, EFFECT } from '../../../constants/cards/effects.ts'
import { MAX_EFFECT_CARD_COUNT, WORKSHOP_ABILITY_FIELD } from '../../../constants/workshop.ts'
import { RULE_PARAM } from './effectSpecs.ts'

const LEGACY_MANA = { GAIN: 'gainMana', REDUCE_NEXT: 'reduceNextMana' } as const
const LEGACY_ADJUSTED_COPY = 'createAdjustedCardCopy'
const EFFECT_LIST_FIELDS = ['abilities', 'effectRows', RULE_PARAM.EFFECTS, RULE_PARAM.OPTIONS, RULE_PARAM.BRANCHES] as const

export function migrateWorkshopEffects(value: unknown): unknown {
  if (!value || typeof value !== 'object') return value

  const fields = value as Record<string, unknown>
  const amount = fields.amount

  if (fields.type === LEGACY_MANA.GAIN && typeof amount === 'number' && Number.isSafeInteger(amount) && amount > 0) {
    return { ...fields, type: EFFECT.CHANGE_MANA }
  }
  if (fields.type === LEGACY_MANA.REDUCE_NEXT && typeof amount === 'number' && Number.isSafeInteger(amount)
    && amount > 0 && amount <= MAX_EFFECT_CARD_COUNT && fields.effects === undefined) {
    // Existing custom descriptions can still reference the positive outer amount.
    return { ...fields, type: EFFECT.SCHEDULE_TURN_START, effects: [{ type: EFFECT.CHANGE_MANA, amount: -amount }] }
  }
  if (fields.type === LEGACY_ADJUSTED_COPY) {
    return { ...fields, type: EFFECT.CREATE_ADJUSTED_CARD, cardSource: CREATED_CARD_SOURCE.SELF }
  }
  if (fields.type === EFFECT.CREATE_CARD
    && (fields.costReduction !== undefined || fields.costIncrease !== undefined || fields.minimumCost !== undefined)) {
    return { ...fields, type: EFFECT.CREATE_ADJUSTED_CARD, cardSource: CREATED_CARD_SOURCE.SPECIFIED }
  }

  const migrated = { ...fields }

  if (WORKSHOP_ABILITY_FIELD.RULE in fields) migrated.rule = migrateWorkshopEffects(fields.rule)
  for (const key of EFFECT_LIST_FIELDS) {
    if (Array.isArray(fields[key])) migrated[key] = fields[key].map(migrateWorkshopEffects)
  }

  return migrated
}
