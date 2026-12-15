import { CARD_DRAFT_LIMITS } from '../../constants/workshop.ts'
import { STATUS } from '../../constants/battle/mechanics.ts'
import { BATTLE_RULES, GRANTABLE_TAGS } from '../../constants/battle/rules.ts'
import { CONDITION, DEFAULT_CONDITION_MINIMUM, COST_OPERATION, CARD_ZONE, CREATED_CARD_SOURCE, EFFECT, EFFECT_SIDE, EFFECT_TARGET, TURN_REACTION_TRIGGERS, UNIT_STAT } from '../../constants/cards/effects.ts'
import { isChosenTarget, EFFECT_FIELD, BRANCH_KIND, CREATION_ZONES, EFFECT_SPECS, RULE_PARAM, UNIT_TARGETS, nestedEffectTrigger, sourceZones, supportsMultipleTargets, supportsSummonTransform } from './effectSpecs.ts'
import type { CardCondition, CardDefinition, CardEffect, CardFilter, StatBonus } from './definition.ts'
import { validResultLinks } from './resultReferences.ts'
import { supportsTurnEndDiscard } from './effectModifiers.ts'
import { unknownEffectField } from './effectFields.ts'
import { validValueModifier } from './valueModifier.ts'
import { REPEAT_MODE } from '../../constants/cards/effects.ts'
import { CARD_TYPES } from '../../constants/cards/definition.ts'
import { OFFICIAL_CARD_FACTIONS } from '../../constants/factions.ts'

interface EffectChecks {
  sourceCardType?: CardDefinition['type']
  report?(detail: string): void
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

function validStatus(value: unknown) {
  return Object.values(STATUS).some(id => id === value)
}

function validSourceZones(rule: CardEffect) {
  const allowed = sourceZones(rule.type)

  return Array.isArray(rule.fromZones) && rule.fromZones.length > 0 && rule.fromZones.every(zone => allowed.includes(zone))
}

// Child collections are checked recursively in validEffectTree.
const PARAMETER_CHECKS: Partial<Record<RuleParam, (rule: CardEffect) => boolean>> = {
  [RULE_PARAM.CARDS]: rule => identifiers(rule.cardIds),
  [RULE_PARAM.TO_CARD]: rule => identifier(rule.toCardId),
  [RULE_PARAM.STATUS]: rule => validStatus(rule.status),
  [RULE_PARAM.TAG]: rule => GRANTABLE_TAGS.includes(rule.tag ?? ''),
  [RULE_PARAM.TAG_POOL]: rule => Array.isArray(rule.tagPool) && rule.tagPool.length > 0
    && new Set(rule.tagPool).size === rule.tagPool.length && rule.tagPool.every(tag => GRANTABLE_TAGS.includes(tag))
    && (rule.amount === undefined || rule.amount > 0),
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
      && (condition.filter === undefined || (condition.filter && typeof condition.filter === 'object'
        && !Array.isArray(condition.filter) && validCostRange(condition.filter)))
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
    && (statBonus === undefined || validStatBonus(statBonus))
}

export function canRequireTarget(source: CardEffect, rule: CardEffect) {
  return !source.selection && source.trigger === rule.trigger && source.activeZone === rule.activeZone && isChosenTarget(source.target)
}

export function validTargetLinks(effects: CardEffect[]) {
  return validResultLinks(effects) && effects.every((rule, index) => rule.requiresTargetKey === undefined || effects.slice(0, index).some(source =>
    canRequireTarget(source, rule) && source.targetKey === rule.requiresTargetKey))
}

function validStatusOptions(rule: CardEffect) {
  const damage = rule.amountIfTargetHasStatus
  const replacement = rule.ifTargetHasStatus

  if (damage !== undefined && (rule.type !== EFFECT.DAMAGE || !validStatus(damage?.status)
    || !Number.isSafeInteger(damage.amount) || damage.amount < 1)) return false
  if (rule.type !== EFFECT.APPLY_STATUS) return replacement === undefined && rule.applierSide === undefined
  if (rule.applierSide !== undefined && !Object.values(EFFECT_SIDE).some(side => side === rule.applierSide)) return false

  return replacement === undefined || (validStatus(replacement?.status) && validStatus(replacement.applyStatus)
    && (replacement.stacks === undefined || (Number.isSafeInteger(replacement.stacks) && replacement.stacks >= 1))
    && (replacement.duration == null || (Number.isSafeInteger(replacement.duration) && replacement.duration >= 1)))
}

function validCostRange({ minCost, maxCost }: CardFilter) {
  return (minCost === undefined || (Number.isSafeInteger(minCost) && minCost >= CARD_DRAFT_LIMITS.MIN_COST))
    && (maxCost === undefined || (Number.isSafeInteger(maxCost) && maxCost >= (minCost ?? CARD_DRAFT_LIMITS.MIN_COST)))
}

function validRepeat(rule: CardEffect, checks: EffectChecks) {
  const condition = rule.repeatWhile
  if (rule.type !== EFFECT.REPEAT) return condition === undefined
  if (rule.amount !== undefined && (!Number.isSafeInteger(rule.amount) || rule.amount < 1 || rule.amount > BATTLE_RULES.REPEAT_LIMIT)) return false
  if (condition === undefined) return rule.amount !== undefined
  if (!condition || typeof condition !== 'object') return false
  if (condition.type === REPEAT_MODE.CONDITIONS) {
    return Array.isArray(condition.conditions) && condition.conditions.length > 0 && checks.conditions(condition.conditions)
  }
  if (condition.type !== REPEAT_MODE.DRAWN_CARD) return false

  const filter = condition.filter

  return !!filter && typeof filter === 'object' && !Array.isArray(filter)
    && (filter.type === undefined || Object.values(CARD_TYPES).some(type => type === filter.type))
    && (filter.faction === undefined || OFFICIAL_CARD_FACTIONS.some(faction => faction === filter.faction))
    && validCostRange(filter)
    && (filter.collectible === undefined || typeof filter.collectible === 'boolean')
    && [filter.cardId, filter.excludeCardId, filter.tag, filter.excludeTag].every(value => value === undefined || identifier(value))
}

function validFields(rule: CardEffect) {
  const spec = EFFECT_SPECS[rule.type]
  const params = spec.params ?? []
  const filteredSearch = rule.type === EFFECT.SEARCH_CARD && rule.cardId === undefined
  const copiesSource = params.includes(RULE_PARAM.CARD_SOURCE) && rule.cardSource === CREATED_CARD_SOURCE.SELF
  const target = rule.target === undefined ? spec.defaultTarget : rule.target

  if (!params.every(param => PARAMETER_CHECKS[param]?.(rule) ?? true)) return false
  if ([rule.discardAtTurnEnd, rule.excludeSource, rule.untilLeavesHand].some(flag => flag !== undefined && typeof flag !== 'boolean')) return false
  if (rule.discardAtTurnEnd && !supportsTurnEndDiscard(rule)) return false
  if (rule.filter && !validCostRange(rule.filter)) return false
  if (spec.referencesCard && !filteredSearch && !copiesSource && !identifier(rule.cardId)) return false
  if (rule.cardSource !== undefined && !params.includes(RULE_PARAM.CARD_SOURCE)) return false
  if (rule.cardIds !== undefined && !params.includes(RULE_PARAM.CARDS) && !identifiers(rule.cardIds)) return false
  if (!validSummonTransform(rule) || !validStatusOptions(rule)) return false
  if (rule.comparison !== undefined && (!params.includes(RULE_PARAM.COMPARISON) || !rule.comparison
    || !Object.values(UNIT_STAT).includes(rule.comparison.source) || !Object.values(UNIT_STAT).includes(rule.comparison.target))) return false
  if (rule.reactionTrigger !== undefined && !params.includes(RULE_PARAM.REACTION_TRIGGER)) return false
  if (rule.type === EFFECT.CHOOSE_ONE && !identifier(rule.choiceId)) return false
  if (rule.selection !== undefined) {
    if (!rule.selection || !supportsMultipleTargets(rule) || !spec.targets.includes(target ?? '')) return false
    const { min, max } = rule.selection

    if (!Number.isSafeInteger(min) || min < 0 || (max !== undefined && (!Number.isSafeInteger(max) || max < Math.max(1, min)))) return false
  }
  if (rule.type === EFFECT.EFFECT_AT_SLOT && !validBoardPosition(rule.slot)) return false
  if (rule.type === EFFECT.DELAY_EXILE_RETURN && (rule.duration ?? 0) < 1) return false
  if (rule.type === EFFECT.SET_HEALTH && (rule.amount ?? 0) < CARD_DRAFT_LIMITS.MIN_HEALTH) return false
  if (rule.type === EFFECT.ADD_VALUE_MODIFIER && !validValueModifier(rule.modifier)) return false
  if (rule.amountPerFriendlyUnit !== undefined && (rule.type !== EFFECT.DAMAGE || !identifier(rule.amountPerFriendlyUnit?.tag))) return false
  if (rule.secondaryTarget !== undefined && !params.includes(RULE_PARAM.SECONDARY)) return false
  if (rule.optionalSecondaryTarget !== undefined && (!rule.secondaryTarget || typeof rule.optionalSecondaryTarget !== 'boolean')) return false
  if (rule.distinctSecondaryTarget !== undefined && (!rule.secondaryTarget || typeof rule.distinctSecondaryTarget !== 'boolean')) return false
  if (rule.oncePerGameKey !== undefined && !identifier(rule.oncePerGameKey)) return false
  if (rule.requiresTargetKey !== undefined && !identifier(rule.requiresTargetKey)) return false
  if (rule.targetKey !== undefined && !identifier(rule.targetKey)) return false
  if (rule.secondaryTargetKey !== undefined && !identifier(rule.secondaryTargetKey)) return false
  if (rule.optionalTarget !== undefined && typeof rule.optionalTarget !== 'boolean') return false

  if (spec.targets.length && !Object.values(EFFECT_TARGET).some(id => id === target)) return false
  if (rule.type === EFFECT.REDIRECT_ATTACK && !spec.targets.includes(target ?? '')) return false
  if (!spec.targets.length && rule.target !== undefined && rule.target !== spec.defaultTarget) return false
  for (const field of spec.numbers) {
    if (field === EFFECT_FIELD.AMOUNT && rule.resultRefs?.amount && rule.amount === undefined) continue
    if (rule[field] === undefined && (spec.numberDefaults?.[field] !== undefined || rule.amountPerFriendlyUnit)) continue
    if (!Number.isSafeInteger(rule[field])) return false
  }

  return true
}

// Nested rules inherit their parent's timing. The editor can additionally check draft references and input limits.
export function validEffectTree(value: unknown, checks: EffectChecks, trigger?: string, branchTarget = false, path = 'effect'): boolean {
  if (!value || typeof value !== 'object' || !('type' in value)
    || !identifier(value.type) || !Object.hasOwn(EFFECT_SPECS, value.type)) return false

  const rule = value as CardEffect
  const unknown = unknownEffectField(rule, path)
  if (unknown) {
    checks.report?.(`Unknown effect field: ${unknown}`)
    return false
  }
  const spec = EFFECT_SPECS[rule.type]
  const params = spec.params ?? []
  const timing = trigger ?? rule.trigger

  if (spec.trigger !== undefined && timing !== spec.trigger) return false
  if (spec.sourceCardType !== undefined && spec.sourceCardType !== checks.sourceCardType) return false
  if (rule.type === EFFECT.SET_HEALTH && !spec.targets.includes(rule.target ?? '')
    && !(branchTarget && rule.target === EFFECT_TARGET.BRANCH_TARGET)) return false
  if (rule.copySourceStats !== undefined && (typeof rule.copySourceStats !== 'boolean'
    || (rule.copySourceStats && (checks.sourceCardType !== CARD_TYPES.UNIT
      || rule.summonTransform?.baseAttack !== undefined || rule.summonTransform?.baseHealth !== undefined)))) return false
  if (!validFields(rule) || !validRepeat(rule, checks) || !checks.conditions(rule.conditions)) return false
  if (checks.fields && !checks.fields(rule, timing, branchTarget)) return false

  function children(effects: unknown, parent: string, event?: string, branch = false): boolean {
    return Array.isArray(effects) && effects.length > 0 && effects.every((child, i) =>
      child && child.trigger === undefined && validEffectTree(child, checks, event, branch, `${parent}.effects[${i}]`)) && validResultLinks(effects)
  }

  if (params.includes(RULE_PARAM.EFFECTS)) {
    if ((!EFFECT_SPECS[rule.type].optionalEffects || rule.effects !== undefined)
      && !children(rule.effects, path, nestedEffectTrigger(rule, timing))) return false
  } else if (rule.effects !== undefined) return false
  if (params.includes(RULE_PARAM.OPTIONS)) {
    if (!Array.isArray(rule.options) || !rule.options.length || !rule.options.every((option, i) => option && identifier(option.id)
      && checks.conditions(option.conditions) && children(option.effects, `${path}.options[${i}]`, timing))) return false
  } else if (rule.options !== undefined) return false
  if (!params.includes(RULE_PARAM.BRANCHES)) return rule.branches === undefined

  return Array.isArray(rule.branches) && rule.branches.length > 0 && rule.branches.every((branch, i) => branch
    && Object.values(BRANCH_KIND).some(kind => kind === branch.kind)
    && Object.values(EFFECT_SIDE).some(side => side === branch.side) && checks.conditions(branch.conditions)
    && children(branch.effects, `${path}.branches[${i}]`, timing, true))
}

export function validDefinitionEffects(value: unknown, path: string, report?: (detail: string) => void, sourceCardType?: CardDefinition['type']): boolean {
  return Array.isArray(value) && value.every((effect, i) =>
    validEffectTree(effect, { conditions: validConditionRows, report, sourceCardType }, undefined, false, `${path}[${i}]`)) && validResultLinks(value)
}

export function assertDefinitionEffects(value: unknown, path: string, sourceCardType?: CardDefinition['type']) {
  let detail: string | undefined
  if (!validDefinitionEffects(value, path, issue => { detail = issue }, sourceCardType)) {
    throw new Error(detail ?? `Invalid effects: ${path}`)
  }
}
