import { FACTION_ORDER } from '../../constants/factions.ts'
import { COMBAT_TAGS, GRANTABLE_TAGS } from '../../constants/battle/rules.ts'
import { STAT } from '../../constants/battle/stats.ts'
import { DEFAULT_REPEAT_COUNT } from '../../constants/workshop.ts'
import { STATUS } from '../../constants/battle/mechanics.ts'
import { CARD_ZONE, CONDITION, CREATED_CARD_SOURCE, DEFAULT_CONDITION_MINIMUM, EFFECT, EFFECT_SIDE, EFFECT_TARGET, TARGET_PREFIX, TRIGGER } from '../../constants/cards/effects.ts'
import type { CardCondition, CardEffect } from '../../game/cards/definition.ts'
import { newValueModifier } from '../../game/cards/valueModifier.ts'
import { officialCards } from '../../catalog/cards/index.ts'
import { BRANCH_KIND, EFFECT_SPECS, RULE_PARAM, referenceCards } from './effectSpecs.ts'

export interface DraftCondition extends CardCondition {
  template?: string
}

export interface DraftEffect {
  id: string
  rule: CardEffect & { conditions?: DraftCondition[] }
  template?: string
}

export function searchCardReferences(rule: Pick<CardEffect, 'cardId' | 'cardIds'>) {
  return rule.cardId ? [rule.cardId] : rule.cardIds ?? []
}

export function searchCardSelection(ids: string[]): Pick<CardEffect, 'cardId' | 'cardIds'> {
  return { cardId: ids.length === 1 ? ids[0] : undefined, cardIds: ids.length > 1 ? ids : undefined }
}

export function newRule(type: string, trigger?: string): CardEffect {
  const spec = EFFECT_SPECS[type]
  const rule: CardEffect = { type, trigger: trigger ?? spec.trigger ?? TRIGGER.PLAY }

  if (type === EFFECT.REPEAT) rule.amount = DEFAULT_REPEAT_COUNT
  if (spec.targets.length) rule.target = spec.targets[0]
  if (rule.target?.startsWith(TARGET_PREFIX.CHOSEN)) rule.targetKey = crypto.randomUUID()
  for (const field of spec.numbers) rule[field] = 1
  if (spec.referencesCard) rule.cardId = referenceCards(type)[0].id
  const params = spec.params ?? []

  if (params.includes(RULE_PARAM.ZONE)) rule.zone = CARD_ZONE.HAND
  if (params.includes(RULE_PARAM.CARD_SOURCE)) rule.cardSource = CREATED_CARD_SOURCE.SPECIFIED
  if (params.includes(RULE_PARAM.SIDE)) rule.side = EFFECT_SIDE.FRIENDLY
  if (params.includes(RULE_PARAM.STATUS)) rule.status = STATUS.POISON
  if (params.includes(RULE_PARAM.TAG_POOL)) rule.tagPool = [...GRANTABLE_TAGS]
  if (params.includes(RULE_PARAM.TAG)) rule.tag = COMBAT_TAGS.SHIELD
  if (params.includes(RULE_PARAM.TO)) rule.to = CARD_ZONE.HAND
  if (params.includes(RULE_PARAM.FROM_ZONES)) rule.fromZones = [CARD_ZONE.DECK]
  if (params.includes(RULE_PARAM.TO_CARD)) rule.toCardId = officialCards[0].id
  if (params.includes(RULE_PARAM.CARDS)) rule.cardIds = [officialCards[0].id]
  if (params.includes(RULE_PARAM.SECONDARY) && !spec.optionalSecondary) rule.secondaryTarget = EFFECT_TARGET.OTHER_FRIENDLY_UNITS
  if (params.includes(RULE_PARAM.OPTIONS)) rule.options = [newOption(), newOption()]
  if (params.includes(RULE_PARAM.EFFECTS) && !spec.optionalEffects) rule.effects = [nestedRule(EFFECT.DRAW)]
  if (params.includes(RULE_PARAM.REACTION_TRIGGER)) rule.reactionTrigger = TRIGGER.FRIENDLY_CARD_PLAYED
  if (params.includes(RULE_PARAM.BRANCHES)) rule.branches = [
    { kind: BRANCH_KIND.UNIT, side: EFFECT_SIDE.ENEMY, effects: [nestedRule(EFFECT.DAMAGE, EFFECT_TARGET.BRANCH_TARGET)] },
    { kind: BRANCH_KIND.HERO, side: EFFECT_SIDE.FRIENDLY, effects: [nestedRule(EFFECT.HEAL, EFFECT_TARGET.BRANCH_TARGET)] },
  ]
  if (type === EFFECT.ADD_VALUE_MODIFIER) rule.modifier = newValueModifier()
  if (type === EFFECT.CHOOSE_ONE) rule.choiceId = crypto.randomUUID()
  if (type === EFFECT.REDUCE_RANDOM_HAND_COST) rule.minimumCost = 0

  return rule
}

export function nestedRule(type: string, target?: string) {
  const rule = newRule(type)

  delete rule.trigger
  if (target) {
    rule.target = target
    delete rule.targetKey
  }

  return rule
}

export function newOption() {
  return { id: crypto.randomUUID(), effects: [nestedRule(EFFECT.DRAW)] }
}

export function newCondition(type: string = CONDITION.UNIT_COUNT): DraftCondition {
  return { type, side: EFFECT_SIDE.FRIENDLY, min: DEFAULT_CONDITION_MINIMUM, ...(type === CONDITION.GAME_STAT && { stat: STAT.TURN_ATTACKS }),
    ...(type === CONDITION.HERO_STATUS && { status: STATUS.TECHNOLOGY }),
    ...(type === CONDITION.PROJECT_STARTED && { cardId: officialCards.find(card => card.project)!.id }),
    ...(type === CONDITION.PLAYER_FACTION && { faction: FACTION_ORDER[0] }) }
}
