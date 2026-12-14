import { EFFECT, EFFECT_TARGET, CARD_ZONE } from '../../constants/cards/effects.ts'
import { RESULT_FIELD as F, RESULT_USE as U, type ResultField, type ResultUse } from '../../constants/cards/results.ts'
import { STATUS } from '../../constants/battle/mechanics.ts'
import { BATTLE_VALUE } from '../../constants/battle/values.ts'
import { supportsSummonTransform } from './effectSpecs.ts'
import type { CardEffect, ResultReference, TaggedDamageMultiplier } from './definition.ts'

const OUTPUTS: Record<string, ResultField[]> = {
  [EFFECT.DRAW]: [F.DRAWN], [EFFECT.DRAW_TO_HAND_LIMIT]: [F.DRAWN],
  [EFFECT.DAMAGE]: [F.DAMAGE], [EFFECT.DAMAGE_FROM_STATUS]: [F.DAMAGE],
  [EFFECT.REPAIR]: [F.HEALED], [EFFECT.HEAL]: [F.HEALED],
  [EFFECT.SET_HEALTH]: [F.HEALTH_LOST],
  [EFFECT.CREATE_CARD]: [F.CREATED], [EFFECT.CREATE_ADJUSTED_CARD]: [F.CREATED],
  [EFFECT.CREATE_RANDOM_CARD]: [F.CREATED], [EFFECT.DISCOVER_CARD]: [F.CREATED],
  [EFFECT.SUMMON]: [F.SUMMONED], [EFFECT.SUMMON_TO_DESIGNATED_SLOTS]: [F.SUMMONED],
  [EFFECT.REVIVE_TO_DESIGNATED_SLOTS]: [F.SUMMONED],
  [EFFECT.MOVE_CARD]: [F.MOVED], [EFFECT.SEARCH_CARD]: [F.MOVED],
  [EFFECT.SACRIFICE_UNIT]: [F.SACRIFICED, F.ATTACK, F.HEALTH],
  [EFFECT.COUNT_HAND_CARDS]: [F.HAND_CARD_COUNT],
  [EFFECT.SPEND_ALL_MANA]: [F.MANA_SPENT],
  [EFFECT.CONSUME_HAND_CARD]: [F.CONSUMED], [EFFECT.CONSUME_SELECTED_CARDS]: [F.CONSUMED],
  [EFFECT.APPLY_STATUS]: [F.PRIOR_STATUS],
  [EFFECT.DESTROY_WEAKER_ENEMY]: [F.DESTROYED],
  [EFFECT.DESTROY_AND_EXILE]: [F.DESTROYED],
  [EFFECT.DELAY_EXILE_RETURN]: [F.DELAYED_RETURNS],
}
const CARD_RESULTS = new Set<ResultField>([F.DRAWN, F.MOVED, F.CREATED, F.SUMMONED, F.TARGETS, F.SURVIVORS, F.DESTROYED])
const GROUPS = new Set<string>([EFFECT_TARGET.FRIENDLY_UNITS, EFFECT_TARGET.ENEMY_UNITS, EFFECT_TARGET.HAND_UNITS,
  EFFECT_TARGET.DECK_UNITS, EFFECT_TARGET.OTHER_FRIENDLY_UNITS])
const VARIABLE_AMOUNT = new Set<string>([EFFECT.DAMAGE, EFFECT.DRAW, EFFECT.HEAL, EFFECT.REPAIR, EFFECT.SUMMON,
  EFFECT.CREATE_CARD, EFFECT.CREATE_ADJUSTED_CARD, EFFECT.CREATE_RANDOM_CARD, EFFECT.GRANT_RANDOM_TAGS, EFFECT.CHANGE_MANA, EFFECT.ADD_ATTACK_POWER])

export function resultUses(rule: CardEffect): ResultUse[] {
  // Options are chosen during planning, before the first result exists.
  if (rule.type === EFFECT.CHOOSE_ONE) return []

  const uses: ResultUse[] = [U.CONDITION]

  if (rule.target && GROUPS.has(rule.target)) uses.push(U.TARGET)
  if (VARIABLE_AMOUNT.has(rule.type) && !rule.amountPerFriendlyUnit) uses.push(U.AMOUNT)
  if (rule.type === EFFECT.BUFF) uses.push(U.ATTACK, U.HEALTH)
  if (supportsSummonTransform(rule)) uses.push(U.SUMMON_ATTACK, U.SUMMON_HEALTH)

  return uses
}

export function resultFields(source: CardEffect, use: ResultUse): ResultField[] {
  const fields = [...(OUTPUTS[source.type] ?? [])]

  if (source.target && source.target !== EFFECT_TARGET.FRIENDLY_EMPTY_SLOT) fields.push(F.TARGETS, F.SURVIVORS)
  if (source.type !== EFFECT.SUMMON && source.to === CARD_ZONE.BOARD && supportsSummonTransform(source)) fields.push(F.SUMMONED)

  return use === U.TARGET ? fields.filter(field => CARD_RESULTS.has(field)) : fields
}

export function supportsDamageMultiplier(rule: CardEffect, use: ResultUse) {
  return rule.type === EFFECT.DAMAGE && use === U.AMOUNT
}

export function isTaggedDamageMultiplier(input: unknown): input is TaggedDamageMultiplier {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false

  const multiplier = input as Partial<TaggedDamageMultiplier>

  return multiplier.value === BATTLE_VALUE.EFFECT_DAMAGE && multiplier.base !== undefined
    && Number.isSafeInteger(multiplier.base) && multiplier.base >= 0
    && typeof multiplier.tag === 'string' && multiplier.tag.trim().length > 0
}

export function validResultReference(source: CardEffect | undefined, rule: CardEffect, use: ResultUse, ref: ResultReference) {
  if (!source || source.trigger !== rule.trigger || source.activeZone !== rule.activeZone) return false
  if (!resultUses(rule).includes(use) || !resultFields(source, use).includes(ref.field)) return false
  if (ref.field === F.PRIOR_STATUS ? !Object.values(STATUS).some(status => status === ref.status) : ref.status !== undefined) return false
  if (use !== U.CONDITION && (ref.min !== undefined || ref.max !== undefined)) return false
  if ((use === U.CONDITION || use === U.TARGET) && (ref.offset !== undefined || ref.multiplier !== undefined)) return false
  if (use === U.CONDITION) {
    return [ref.min, ref.max].every(n => n === undefined || (Number.isSafeInteger(n) && n >= 0))
      && (ref.max === undefined || ref.max >= (ref.min ?? 1))
  }

  if (ref.offset !== undefined && !Number.isSafeInteger(ref.offset)) return false

  return ref.multiplier === undefined || Number.isSafeInteger(ref.multiplier)
    || (supportsDamageMultiplier(rule, use) && isTaggedDamageMultiplier(ref.multiplier))
}

export function validResultLinks(rules: CardEffect[]) {
  return rules.every((rule, index) => {
    const refs = rule.resultRefs
    if (refs === undefined) return true
    if (!refs || typeof refs !== 'object' || Array.isArray(refs)) return false

    return Object.entries(refs).every(([key, ref]) => ref && Number.isSafeInteger(ref.resultIndex)
      && ref.resultIndex >= 0 && ref.resultIndex < index
      && validResultReference(rules[ref.resultIndex], rule, key as ResultUse, ref))
  })
}
