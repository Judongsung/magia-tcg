import { FACTION_ORDER } from '../../../constants/factions.ts'
import { COMBAT_TAGS } from '../../../constants/battle/rules.ts'
import { CARD_TYPES } from '../../../constants/cards/definition.ts'
import { MAX_EFFECT_CARD_COUNT } from '../../../constants/workshop.ts'
import { CARD_ZONE, CONDITION, COST_OPERATION, EFFECT, EFFECT_SIDE, EFFECT_TARGET, TARGET_PREFIX, TRIGGER, TURN_REACTION_TRIGGERS, isHandBuffTarget } from '../../../constants/cards/effects.ts'
import type { CardDefinition, CardEffect } from '../../../game/cards/definition.ts'
import { validValueModifier } from '../../../game/cards/valueModifier.ts'
import { cardsById } from '../../cards/index.ts'
import { EFFECT_MODIFIERS } from './modifiers.ts'
import {
  BRANCH_KIND, EFFECT_SPECS, RULE_PARAM, SECONDARY_TARGETS, WORKSHOP_CONDITIONS, WORKSHOP_STATS,
  WORKSHOP_STATUSES, WORKSHOP_ZONES, availableTargets, availableTriggers, nestedEffectTrigger, numericMinimum, sourceZones,
} from './effectSpecs.ts'

export function validConditions(value: unknown, references: CardReferences = cardsById): boolean {
  return value === undefined || (Array.isArray(value) && value.every(c => c && WORKSHOP_CONDITIONS.some(type => type === c.type)
    && Object.values(EFFECT_SIDE).includes(c.side) && Number.isSafeInteger(c.min) && c.min >= 1
    && (c.template === undefined || typeof c.template === 'string')
    && (c.not === undefined || typeof c.not === 'boolean')
    && (c.filter === undefined || (c.filter && typeof c.filter === 'object' && (c.filter.tag === undefined || typeof c.filter.tag === 'string')))
    && (c.type !== CONDITION.HERO_STATUS || WORKSHOP_STATUSES.includes(c.status))
    && (c.type !== CONDITION.PLAYER_FACTION || FACTION_ORDER.includes(c.faction))
    && (c.type !== CONDITION.PROJECT_STARTED || typeof c.cardId === 'string' && Boolean(c.cardId) && (!references || references.get(c.cardId)?.type === CARD_TYPES.PROJECT))
    && (c.type !== CONDITION.GAME_STAT || WORKSHOP_STATS.includes(c.stat))))
}

export type CardReferences = ReadonlyMap<string, Pick<CardDefinition, 'type'>> | null

export function validDraftEffects(value: unknown, cardType: CardDefinition['type'], references: CardReferences = cardsById): boolean {
  if (value === undefined) return true
  if (!Array.isArray(value)) return false

  const ids = new Set<string>()

  return value.every(row => {
    if (!row || typeof row.id !== 'string' || !row.id || ids.has(row.id)) return false
    if (row.template !== undefined && typeof row.template !== 'string') return false

    ids.add(row.id)
    const rule = row.rule as CardEffect | undefined
    if (!rule || !Object.hasOwn(EFFECT_SPECS, rule.type)) return false

    return availableTriggers(cardType).includes(rule.trigger ?? '') && validRule(rule, references, cardType)
  })
}

function validTargets(rule: CardEffect, cardType: CardDefinition['type'], trigger: string | undefined, branchTarget: boolean) {
  const { targets, params = [] } = EFFECT_SPECS[rule.type]
  const usesBranchTarget = branchTarget && rule.target === EFFECT_TARGET.BRANCH_TARGET

  if (targets.length) {
    if (!usesBranchTarget && !availableTargets(targets, trigger, cardType, rule).includes(rule.target ?? '')) return false
  } else if (rule.target !== undefined) return false

  if (rule.target?.startsWith(TARGET_PREFIX.CHOSEN) && typeof rule.targetKey !== 'string') return false
  if (!params.includes(RULE_PARAM.SECONDARY)) return rule.secondaryTarget === undefined

  return availableTargets(SECONDARY_TARGETS, trigger, cardType).includes(rule.secondaryTarget ?? '')
}

function validNestedEffects(rule: CardEffect, references: CardReferences, cardType: CardDefinition['type'], trigger?: string): boolean {
  const params = EFFECT_SPECS[rule.type].params ?? []

  function validChildren(children: CardEffect[] | undefined, childTrigger: string | undefined, branchTarget = false): boolean {
    return Array.isArray(children) && children.length > 0 && children.every(child =>
      child && child.trigger === undefined && validRule(child, references, cardType, branchTarget, childTrigger))
  }

  if (params.includes(RULE_PARAM.EFFECTS)) {
    if (!validChildren(rule.effects, nestedEffectTrigger(rule))) return false
  } else if (rule.effects !== undefined) return false

  if (params.includes(RULE_PARAM.OPTIONS)) {
    if (rule.type === EFFECT.CHOOSE_ONE && typeof rule.choiceId !== 'string') return false
    if (!Array.isArray(rule.options) || !rule.options.length) return false
    if (!rule.options.every(option => option && typeof option.id === 'string'
      && validConditions(option.conditions, references) && validChildren(option.effects, trigger))) return false
  } else if (rule.options !== undefined) return false

  if (!params.includes(RULE_PARAM.BRANCHES)) return rule.branches === undefined

  return Array.isArray(rule.branches) && rule.branches.length > 0 && rule.branches.every(branch =>
    branch && Object.values(BRANCH_KIND).some(kind => kind === branch.kind)
    && Object.values(EFFECT_SIDE).some(side => side === branch.side) && validChildren(branch.effects, trigger, true))
}

function validRule(rule: CardEffect, references: CardReferences, cardType: CardDefinition['type'], branchTarget = false, trigger = rule?.trigger): boolean {
  if (!rule || !Object.hasOwn(EFFECT_SPECS, rule.type)) return false

  const spec = EFFECT_SPECS[rule.type]
  const params = spec.params ?? []
  const modifiers = EFFECT_MODIFIERS[rule.type]
  const known = (id?: string) => typeof id === 'string' && Boolean(id) && (!references || references.has(id))

  return (rule.type === EFFECT.ADD_VALUE_MODIFIER ? validValueModifier(rule.modifier) : rule.modifier === undefined)
    && (rule.activeZone === undefined || rule.trigger === TRIGGER.FRIENDLY_UNIT_DEATH && (rule.activeZone === CARD_ZONE.HAND || rule.activeZone === CARD_ZONE.BOARD))
    && !(rule.type === EFFECT.BUFF && isHandBuffTarget(rule.target) && rule.duration != null)
    && (rule.type === EFFECT.REACT_THIS_TURN ? TURN_REACTION_TRIGGERS.some(trigger => trigger === rule.reactionTrigger) : rule.reactionTrigger === undefined)
    && (rule.type !== EFFECT.BUFF || rule.duration == null || Number.isSafeInteger(rule.duration) && rule.duration > 0)
    && (rule.playedCardType === undefined || rule.trigger === TRIGGER.FRIENDLY_CARD_PLAYED && Object.values(CARD_TYPES).includes(rule.playedCardType))
    && validConditions(rule.conditions, references)
    && (modifiers?.flags ?? []).every(key => rule[key] === undefined || typeof rule[key] === 'boolean')
    && (modifiers?.numbers ?? []).every(key => rule[key] === undefined || Number.isSafeInteger(rule[key]) && rule[key]! >= 0 && rule[key]! <= MAX_EFFECT_CARD_COUNT)
    && validTargets(rule, cardType, trigger, branchTarget)
    && (rule.amountPerFriendlyUnit === undefined || (rule.type === EFFECT.DAMAGE && typeof rule.amountPerFriendlyUnit?.tag === 'string'))
    && spec.numbers.every(field => Number.isSafeInteger(rule[field]) && rule[field]! >= (numericMinimum(field, rule) ?? Number.MIN_SAFE_INTEGER)
      && rule[field]! <= (spec.maxCount ?? Number.MAX_SAFE_INTEGER))
    && (!params.includes(RULE_PARAM.COST_OPERATION) || rule.operation === undefined || Object.values(COST_OPERATION).some(id => id === rule.operation))
    && (rule.type !== EFFECT.SEARCH_CARD || rule.amount === undefined
      || (Number.isSafeInteger(rule.amount) && rule.amount >= 1 && rule.amount <= MAX_EFFECT_CARD_COUNT))
    && (!spec.referencesCard || known(rule.cardId) || (rule.type === EFFECT.SEARCH_CARD && rule.cardId === undefined))
    && (rule.type !== EFFECT.SUMMON || !references || references.get(rule.cardId!)?.type === CARD_TYPES.UNIT)
    && (!params.includes(RULE_PARAM.STATUS) || WORKSHOP_STATUSES.some(id => id === rule.status))
    && (!params.includes(RULE_PARAM.ZONE) || WORKSHOP_ZONES.some(id => id === rule.zone))
    && (!params.includes(RULE_PARAM.SIDE) || rule.side === undefined || Object.values(EFFECT_SIDE).some(id => id === rule.side))
    && (!params.includes(RULE_PARAM.TO) || Object.values(CARD_ZONE).some(id => id === rule.to))
    && (!params.includes(RULE_PARAM.FROM_ZONES) || (Array.isArray(rule.fromZones) && rule.fromZones.length > 0
      && rule.fromZones.every(zone => sourceZones(rule.type).includes(zone))))
    && (!(params.includes(RULE_PARAM.CARDS) || (rule.type === EFFECT.SEARCH_CARD && rule.cardIds !== undefined))
      || (Array.isArray(rule.cardIds) && rule.cardIds.length > 0 && rule.cardIds.every(id => known(id))))
    && (!params.includes(RULE_PARAM.TO_CARD) || known(rule.toCardId))
    && (!params.includes(RULE_PARAM.TAG) || Object.values(COMBAT_TAGS).some(tag => tag === rule.tag))
    && validNestedEffects(rule, references, cardType, trigger)
}
