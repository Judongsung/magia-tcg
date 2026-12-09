import { CARD_DRAFT_LIMITS } from '../../constants/workshop.ts'
import { STATUS } from '../../constants/battle/mechanics.ts'
import { BATTLE_RULES, COMBAT_TAGS } from '../../constants/battle/rules.ts'
import { CONDITION, DEFAULT_CONDITION_MINIMUM, COST_OPERATION, CARD_ZONE, CREATED_CARD_SOURCE, EFFECT, EFFECT_SIDE, EFFECT_TARGET, SUMMON_STAT_BONUS_FROM_SACRIFICE, TURN_REACTION_TRIGGERS, UNIT_STAT } from '../../constants/cards/effects.ts'
import { BRANCH_KIND, CREATION_ZONES, EFFECT_SPECS, RULE_PARAM, UNIT_TARGETS, nestedEffectTrigger, sourceZones, supportsHandStatBonus, supportsSummonTransform } from './effectSpecs.ts'
import type { CardCondition, CardEffect, StatBonus } from './definition.ts'
import { validValueModifier } from './valueModifier.ts'

interface EffectChecks {
  conditions(value: unknown): boolean
  fields?(rule: CardEffect, trigger: string | undefined, branchTarget: boolean): boolean
}

function identifier(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function identifiers(value: unknown): boolean {
  return Array.isArray(value) && value.length > 0 && value.every(identifier)
}

type RuleParam = (typeof RULE_PARAM)[keyof typeof RULE_PARAM]

function validSourceZones(rule: CardEffect) {
  const allowed = sourceZones(rule.type)

  return Array.isArray(rule.fromZones) && rule.fromZones.length > 0 && rule.fromZones.every(zone => allowed.includes(zone))
}

// Child collections are checked recursively in validEffectTree.
const PARAMETER_CHECKS: Partial<Record<RuleParam, (rule: CardEffect) => boolean>> = {
  [RULE_PARAM.CARDS]: rule => identifiers(rule.cardIds),
  [RULE_PARAM.TO_CARD]: rule => identifier(rule.toCardId),
  [RULE_PARAM.STATUS]: rule => Object.values(STATUS).some(id => id === rule.status),
  [RULE_PARAM.TAG]: rule => Object.values(COMBAT_TAGS).some(id => id === rule.tag),
  [RULE_PARAM.SECONDARY]: rule => rule.secondaryTarget === undefined
    ? EFFECT_SPECS[rule.type].optionalSecondary === true
    : UNIT_TARGETS.some(id => id === rule.secondaryTarget),
  [RULE_PARAM.ZONE]: rule => CREATION_ZONES.some(zone => zone === rule.zone),
  [RULE_PARAM.CARD_SOURCE]: rule => rule.cardSource === CREATED_CARD_SOURCE.SPECIFIED
    || (rule.cardSource === CREATED_CARD_SOURCE.SELF && rule.cardId === undefined),
  [RULE_PARAM.TO]: rule => Object.values(CARD_ZONE).some(zone => zone === rule.to),
  [RULE_PARAM.FROM_ZONES]: validSourceZones,
  [RULE_PARAM.SIDE]: rule => rule.side === undefined || Object.values(EFFECT_SIDE).some(id => id === rule.side),
  [RULE_PARAM.COST_OPERATION]: rule => rule.operation === undefined || Object.values(COST_OPERATION).some(id => id === rule.operation),
  [RULE_PARAM.REACTION_TRIGGER]: rule => TURN_REACTION_TRIGGERS.some(event => event === rule.reactionTrigger),
}

export function validBoardPosition(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= BATTLE_RULES.BOARD_SLOTS
}

export function validConditionRows(value: unknown): value is CardCondition[] | undefined {
  return value === undefined || (Array.isArray(value) && value.every(condition => {
    if (!condition || typeof condition !== 'object' || Array.isArray(condition)) return false

    const minimum = condition.min === undefined ? DEFAULT_CONDITION_MINIMUM : condition.min

    return Object.values(CONDITION).includes(condition.type)
      && (condition.side === undefined || Object.values(EFFECT_SIDE).includes(condition.side))
      && Number.isSafeInteger(minimum) && minimum >= 0
      && (condition.max === undefined || (Number.isSafeInteger(condition.max) && condition.max >= minimum))
      && (condition.not === undefined || typeof condition.not === 'boolean')
      && (condition.filter === undefined || (condition.filter && typeof condition.filter === 'object' && !Array.isArray(condition.filter)))
  }))
}

function validStatBonus(value: StatBonus) {
  return Number.isSafeInteger(value?.attack) && Number.isSafeInteger(value?.health)
}

function validSummonTransform(rule: CardEffect) {
  const transform = rule.summonTransform

  if (transform === undefined) return true
  if (!supportsSummonTransform(rule) || !transform || typeof transform !== 'object' || Array.isArray(transform)) return false

  const { baseAttack, baseHealth, grantTags, suppressIntrinsicAuras, statBonus } = transform

  return (baseAttack === undefined || (Number.isSafeInteger(baseAttack) && baseAttack >= CARD_DRAFT_LIMITS.MIN_ATTACK))
    && (baseHealth === undefined || (Number.isSafeInteger(baseHealth) && baseHealth >= CARD_DRAFT_LIMITS.MIN_HEALTH))
    && (grantTags === undefined || (Array.isArray(grantTags) && grantTags.every(identifier)))
    && (suppressIntrinsicAuras === undefined || typeof suppressIntrinsicAuras === 'boolean')
    && (statBonus === undefined || statBonus === SUMMON_STAT_BONUS_FROM_SACRIFICE || validStatBonus(statBonus))
}

function validFields(rule: CardEffect) {
  const spec = EFFECT_SPECS[rule.type]
  const params = spec.params ?? []
  const filteredSearch = rule.type === EFFECT.SEARCH_CARD && rule.cardId === undefined
  const copiesSource = params.includes(RULE_PARAM.CARD_SOURCE) && rule.cardSource === CREATED_CARD_SOURCE.SELF
  const target = rule.target === undefined ? spec.defaultTarget : rule.target

  if (!params.every(param => PARAMETER_CHECKS[param]?.(rule) ?? true)) return false
  if (spec.referencesCard && !filteredSearch && !copiesSource && !identifier(rule.cardId)) return false
  if (rule.cardSource !== undefined && !params.includes(RULE_PARAM.CARD_SOURCE)) return false
  if (rule.cardIds !== undefined && !params.includes(RULE_PARAM.CARDS) && !identifiers(rule.cardIds)) return false
  if (!validSummonTransform(rule)) return false
  if (rule.handStatBonus !== undefined && (!supportsHandStatBonus(rule) || !validStatBonus(rule.handStatBonus))) return false
  if (rule.comparison !== undefined && (!params.includes(RULE_PARAM.COMPARISON) || !rule.comparison
    || !Object.values(UNIT_STAT).includes(rule.comparison.source) || !Object.values(UNIT_STAT).includes(rule.comparison.target))) return false
  if (rule.gainSacrificedStats !== undefined && (rule.type !== EFFECT.SACRIFICE_UNIT || typeof rule.gainSacrificedStats !== 'boolean')) return false
  if (rule.reactionTrigger !== undefined && !params.includes(RULE_PARAM.REACTION_TRIGGER)) return false
  if (rule.type === EFFECT.CHOOSE_ONE && !identifier(rule.choiceId)) return false
  if (rule.includeImmune !== undefined && typeof rule.includeImmune !== 'boolean') return false
  if (rule.type === EFFECT.EFFECT_AT_SLOT && !validBoardPosition(rule.slot)) return false
  if (rule.type === EFFECT.ADD_VALUE_MODIFIER && !validValueModifier(rule.modifier)) return false
  if (rule.amountPerFriendlyUnit !== undefined && (rule.type !== EFFECT.DAMAGE || !identifier(rule.amountPerFriendlyUnit?.tag))) return false
  if (rule.secondaryTarget !== undefined && !params.includes(RULE_PARAM.SECONDARY)) return false
  if (rule.optionalSecondaryTarget !== undefined && (!rule.secondaryTarget || typeof rule.optionalSecondaryTarget !== 'boolean')) return false
  if (rule.distinctSecondaryTarget !== undefined && (!rule.secondaryTarget || typeof rule.distinctSecondaryTarget !== 'boolean')) return false
  if (rule.targetKey !== undefined && !identifier(rule.targetKey)) return false
  if (rule.secondaryTargetKey !== undefined && !identifier(rule.secondaryTargetKey)) return false
  if (rule.optionalTarget !== undefined && typeof rule.optionalTarget !== 'boolean') return false

  if (spec.targets.length && !Object.values(EFFECT_TARGET).some(id => id === target)) return false
  if (!spec.targets.length && rule.target !== undefined && rule.target !== spec.defaultTarget) return false
  for (const field of spec.numbers) {
    if (rule[field] === undefined && (spec.numberDefaults?.[field] !== undefined || rule.amountPerFriendlyUnit)) continue
    if (!Number.isSafeInteger(rule[field])) return false
  }

  return true
}

// Nested rules inherit their parent's timing. The editor can additionally check draft references and input limits.
export function validEffectTree(value: unknown, checks: EffectChecks, trigger?: string, branchTarget = false): boolean {
  if (!value || typeof value !== 'object' || !('type' in value)
    || !identifier(value.type) || !Object.hasOwn(EFFECT_SPECS, value.type)) return false

  const rule = value as CardEffect
  const params = EFFECT_SPECS[rule.type].params ?? []
  const timing = trigger ?? rule.trigger

  if (!validFields(rule) || !checks.conditions(rule.conditions)) return false
  if (checks.fields && !checks.fields(rule, timing, branchTarget)) return false

  function children(effects: unknown, event?: string, branch = false): boolean {
    return Array.isArray(effects) && effects.length > 0 && effects.every(child =>
      child && child.trigger === undefined && validEffectTree(child, checks, event, branch))
  }

  if (params.includes(RULE_PARAM.EFFECTS)) {
    if ((!EFFECT_SPECS[rule.type].optionalEffects || rule.effects !== undefined)
      && !children(rule.effects, nestedEffectTrigger(rule, timing))) return false
  } else if (rule.effects !== undefined) return false
  if (params.includes(RULE_PARAM.OPTIONS)) {
    if (!Array.isArray(rule.options) || !rule.options.length || !rule.options.every(option => option && identifier(option.id)
      && checks.conditions(option.conditions) && children(option.effects, timing))) return false
  } else if (rule.options !== undefined) return false
  if (!params.includes(RULE_PARAM.BRANCHES)) return rule.branches === undefined

  return Array.isArray(rule.branches) && rule.branches.length > 0 && rule.branches.every(branch => branch
    && Object.values(BRANCH_KIND).some(kind => kind === branch.kind)
    && Object.values(EFFECT_SIDE).some(side => side === branch.side) && checks.conditions(branch.conditions)
    && children(branch.effects, timing, true))
}
