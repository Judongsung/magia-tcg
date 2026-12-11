import { FACTION_ORDER } from '../../constants/factions.ts'
import { CARD_TYPES } from '../../constants/cards/definition.ts'
import { MAX_EFFECT_CARD_COUNT } from '../../constants/workshop.ts'
import { CARD_ZONE, CONDITION, CREATED_CARD_SOURCE, EFFECT, EFFECT_TARGET, REPEAT_MODE, TRIGGER } from '../../constants/cards/effects.ts'
import { cardBuffZone } from '../../game/cards/effectSpecs.ts'
import type { CardDefinition, CardEffect } from '../../game/cards/definition.ts'
import { validConditionRows, validEffectTree } from '../../game/cards/validateEffect.ts'
import { officialCardsById } from '../../catalog/cards/index.ts'
import { EFFECT_MODIFIERS } from '../../game/cards/effectModifiers.ts'
import {
  EFFECT_SPECS, RULE_PARAM, SECONDARY_TARGETS, WORKSHOP_STATS,
  WORKSHOP_STATUSES, availableTargets, availableTriggers, numericMinimum,
} from './effectSpecs.ts'

export function validConditions(value: unknown, references: CardReferences = officialCardsById): boolean {
  return validConditionRows(value) && (value ?? []).every(c =>
    (!('template' in c) || c.template === undefined || typeof c.template === 'string')
    && (c.filter?.tag === undefined || typeof c.filter.tag === 'string')
    && (c.type !== CONDITION.HERO_STATUS || WORKSHOP_STATUSES.some(id => id === c.status))
    && (c.type !== CONDITION.PLAYER_FACTION || FACTION_ORDER.some(id => id === c.faction))
    && (c.type !== CONDITION.PROJECT_STARTED || typeof c.cardId === 'string' && Boolean(c.cardId) && (!references || references.get(c.cardId)?.type === CARD_TYPES.PROJECT))
    && (c.type !== CONDITION.GAME_STAT || WORKSHOP_STATS.some(id => id === c.stat)))
}

export type CardReferences = ReadonlyMap<string, Pick<CardDefinition, 'type' | 'project'>> | null

export function validDraftEffects(value: unknown, cardType: CardDefinition['type'], references: CardReferences = officialCardsById): boolean {
  if (value === undefined) return true
  if (!Array.isArray(value)) return false

  const ids = new Set<string>()
  const checks = {
    sourceCardType: cardType,
    conditions: (value: unknown) => validConditions(value, references),
    fields: (rule: CardEffect, trigger: string | undefined, branch: boolean) => validDraftFields(rule, references, cardType, branch, trigger),
  }

  return value.every(row => {
    if (!row || typeof row.id !== 'string' || !row.id || ids.has(row.id)) return false
    if (row.template !== undefined && typeof row.template !== 'string') return false

    ids.add(row.id)
    const rule = row.rule as CardEffect | undefined
    if (!rule || !Object.hasOwn(EFFECT_SPECS, rule.type)) return false

    return availableTriggers(cardType).includes(rule.trigger ?? '') && validEffectTree(rule, checks)
  })
}

function validTargets(rule: CardEffect, cardType: CardDefinition['type'], trigger: string | undefined, branchTarget: boolean) {
  const { targets, defaultTarget } = EFFECT_SPECS[rule.type]
  const usesBranchTarget = branchTarget && rule.target === EFFECT_TARGET.BRANCH_TARGET

  if (targets.length && !usesBranchTarget && !availableTargets(targets, trigger, cardType, rule).includes(rule.target ?? defaultTarget ?? '')) return false

  return rule.secondaryTarget === undefined || availableTargets(SECONDARY_TARGETS, trigger, cardType).includes(rule.secondaryTarget)
}

function validDraftFields(rule: CardEffect, references: CardReferences, cardType: CardDefinition['type'], branchTarget: boolean, trigger?: string): boolean {
  const spec = EFFECT_SPECS[rule.type]
  const params = spec.params ?? []
  const modifiers = EFFECT_MODIFIERS[rule.type]
  const known = (id?: string) => typeof id === 'string' && Boolean(id) && (!references || references.has(id))
  const drawFilter = rule.repeatWhile?.type === REPEAT_MODE.DRAWN_CARD ? rule.repeatWhile.filter : undefined

  return (rule.filter?.cardId === undefined || known(rule.filter.cardId))
    && (drawFilter?.cardId === undefined || known(drawFilter.cardId))
    && (drawFilter?.excludeCardId === undefined || known(drawFilter.excludeCardId))
    && (rule.filter?.excludeCardId === undefined || known(rule.filter.excludeCardId))
    && (rule.filter?.collectible === undefined || typeof rule.filter.collectible === 'boolean')
    && (rule.filter?.excludeTag === undefined || typeof rule.filter.excludeTag === 'string')
    && (rule.type === EFFECT.ADD_VALUE_MODIFIER || rule.modifier === undefined)
    && (rule.activeZone === undefined || rule.trigger === TRIGGER.FRIENDLY_UNIT_DEATH && (rule.activeZone === CARD_ZONE.HAND || rule.activeZone === CARD_ZONE.BOARD))
    && !(rule.type === EFFECT.BUFF && cardBuffZone(rule.target) && rule.duration != null)
    && (rule.type !== EFFECT.BUFF || rule.duration == null || Number.isSafeInteger(rule.duration) && rule.duration > 0)
    && (rule.playedCardType === undefined || rule.trigger === TRIGGER.FRIENDLY_CARD_PLAYED && Object.values(CARD_TYPES).includes(rule.playedCardType))
    && (modifiers?.flags ?? []).every(key => rule[key] === undefined || typeof rule[key] === 'boolean')
    && (modifiers?.numbers ?? []).every(key => rule[key] === undefined || Number.isSafeInteger(rule[key]) && rule[key]! >= 0 && rule[key]! <= MAX_EFFECT_CARD_COUNT)
    && validTargets(rule, cardType, trigger, branchTarget)
    && spec.numbers.every(field => {
      const amount = rule[field]

      return amount === undefined || (typeof amount === 'number' && amount >= (numericMinimum(field, rule) ?? Number.MIN_SAFE_INTEGER)
        && amount <= (spec.maxCount ?? Number.MAX_SAFE_INTEGER))
    })
    && (rule.type !== EFFECT.SEARCH_CARD || rule.amount === undefined
      || (Number.isSafeInteger(rule.amount) && rule.amount >= 1 && rule.amount <= MAX_EFFECT_CARD_COUNT))
    && (!spec.referencesCard || known(rule.cardId) || rule.cardSource === CREATED_CARD_SOURCE.SELF
      || (rule.type === EFFECT.SEARCH_CARD && rule.cardId === undefined))
    && (rule.type !== EFFECT.SUMMON || !references || references.get(rule.cardId!)?.type === CARD_TYPES.UNIT)
    && (!(params.includes(RULE_PARAM.CARDS) || (rule.type === EFFECT.SEARCH_CARD && rule.cardIds !== undefined))
      || (Array.isArray(rule.cardIds) && rule.cardIds.length > 0 && rule.cardIds.every(id => known(id))))
    && (!params.includes(RULE_PARAM.TO_CARD) || known(rule.toCardId))
}
