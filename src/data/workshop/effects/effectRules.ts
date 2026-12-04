import { newValueModifier, validValueModifier } from '../../../game/cards/valueModifier.ts'
import { EFFECT_MODIFIERS } from './modifiers.ts'
import { FACTION_ORDER } from '../../../constants/factions.ts'
import { COMBAT_TAGS } from '../../../constants/battle/rules.ts'
import { CARD_TYPES } from '../../../constants/cards/definition.ts'
import { MAX_EFFECT_CARD_COUNT } from '../../../constants/workshop.ts'
import { STAT } from '../../../constants/battle/stats.ts'
import { STATUS } from '../../../constants/battle/mechanics.ts'
import { CARD_ZONE, CONDITION, EFFECT, EFFECT_SIDE, EFFECT_TARGET, TARGET_PREFIX, TRIGGER } from '../../../constants/cards/effects.ts'
import type { CardCondition, CardDefinition, CardEffect } from '../../../game/cards/definition.ts'
import { officialCards, cardsById } from '../../cards/index.ts'

export const EFFECT_FIELD = {
  AMOUNT: 'amount', ATTACK: 'attack', HEALTH: 'health', STACKS: 'stacks', MINIMUM_COST: 'minimumCost',
  DURATION: 'duration', MULTIPLIER: 'multiplier', OFFER_COUNT: 'offerCount', BASE_AMOUNT: 'baseAmount',
  PER_CARD: 'perCard', LEFT_ATTACK: 'leftAttack', RIGHT_HEALTH: 'rightHealth', COOLING_DURATION: 'coolingDuration',
} as const
const F = EFFECT_FIELD
const T = EFFECT_TARGET
const UNIT_TARGETS = [T.CHOSEN_ENEMY_UNIT, T.CHOSEN_FRIENDLY_UNIT, T.ENEMY_UNITS, T.FRIENDLY_UNITS,
  T.SELF, T.RANDOM_ENEMY_UNIT, T.RANDOM_FRIENDLY_UNIT, T.RANDOM_UNIT, T.OTHER_FRIENDLY_UNIT, T.OTHER_UNIT, T.OTHER_FRIENDLY_UNITS, T.CONNECTED_ALLIES,
  T.DAMAGED_FRIENDLY_UNITS, T.CHOSEN_DAMAGED_FRIENDLY_UNIT, T.RECOVERABLE_FRIENDLY, T.POISONED_FRIENDLY,
  T.POISONED_ENEMY, T.CONNECTED_ENEMY, T.EVENT_SOURCE_UNIT, T.EQUIPPED_HOST]
const HERO_TARGETS = [T.FRIENDLY_HERO, T.ENEMY_HERO, T.RANDOM_HERO]
const CHARACTERS = [...UNIT_TARGETS, ...HERO_TARGETS, T.RANDOM_ENEMY, T.CHOSEN_ENEMY, T.ENEMY_OR_DAMAGED_HERO]
const HAND = [T.RANDOM_HAND_CARD, T.CHOSEN_HAND_CARD]
const MOVABLE = [...UNIT_TARGETS, ...HAND, T.SELF_CARD, T.GRAVEYARD_UNIT, T.RANDOM_GRAVEYARD_CARD, T.EXILED_CARD, T.ENEMY_EQUIPMENT, T.FRIENDLY_EQUIPMENT]
export const WORKSHOP_STATUSES = Object.values(STATUS)
export const WORKSHOP_ZONES = [CARD_ZONE.HAND, CARD_ZONE.DECK]
export const WORKSHOP_CONDITIONS = Object.values(CONDITION)
export const WORKSHOP_TAGS = [...new Set(officialCards.flatMap(card => card.tags))].sort()
export const WORKSHOP_STATS = Object.values(STAT)
export const BRANCH_KIND = { UNIT: 'unit', HERO: 'hero' } as const
export const RULE_PARAM = {
  EFFECTS: 'effects',
  TO: 'to', FROM_ZONES: 'fromZones', TO_CARD: 'toCardId', CARDS: 'cardIds', STATUS: 'status', TAG: 'tag',
  SECONDARY: 'secondaryTarget', SIDE: 'side', ZONE: 'zone', OPTIONS: 'options', BRANCHES: 'branches',
} as const

type NumericField = typeof EFFECT_FIELD[keyof typeof EFFECT_FIELD]
interface EffectSpec {
  targets: string[]
  numbers: NumericField[]
  referencesCard?: boolean
  maxCount?: number
  params?: (typeof RULE_PARAM[keyof typeof RULE_PARAM])[]
}

const P = RULE_PARAM
const simple: EffectSpec = { targets: [], numbers: [] }
const count = { targets: [], numbers: [F.AMOUNT], maxCount: MAX_EFFECT_CARD_COUNT }
const definitions: Record<typeof EFFECT[keyof typeof EFFECT], EffectSpec> = {
  [EFFECT.REACT_TO_CARDS_THIS_TURN]: { ...simple, params: [P.EFFECTS] },
  [EFFECT.SCHEDULE_TURN_START]: { ...simple, params: [P.SIDE, P.EFFECTS] },
  [EFFECT.CHANGE_MANA]: { ...simple, numbers: [F.AMOUNT] },
  [EFFECT.SHUFFLE_BOARD]: { ...simple, params: [P.SIDE] },
  [EFFECT.REQUEST_VICTORY]: simple,
  [EFFECT.RANDOM_ATTACK_RAMPAGE]: { targets: UNIT_TARGETS, numbers: [] },
  [EFFECT.ADD_VALUE_MODIFIER]: simple,
  [EFFECT.DAMAGE]: { targets: CHARACTERS, numbers: [F.AMOUNT] },
  [EFFECT.HEAL]: { targets: HERO_TARGETS, numbers: [F.AMOUNT] },
  [EFFECT.REPAIR]: { targets: UNIT_TARGETS, numbers: [F.AMOUNT] },
  [EFFECT.DRAW]: count,
  [EFFECT.CAST_SOURCE_FROM_HAND]: simple,
  [EFFECT.DRAW_TO_HAND_LIMIT]: simple,
  [EFFECT.GAIN_EMPTY_MANA_CRYSTAL]: { ...simple, numbers: [F.AMOUNT] },
  [EFFECT.BUFF]: { targets: UNIT_TARGETS, numbers: [F.ATTACK, F.HEALTH] },
  [EFFECT.APPLY_STATUS]: { targets: CHARACTERS, numbers: [F.STACKS], params: [P.STATUS] },
  [EFFECT.CREATE_CARD]: { ...count, referencesCard: true, params: [P.ZONE, P.SIDE] },
  [EFFECT.CREATE_RANDOM_CARD]: { ...count, params: [P.ZONE, P.SIDE] },
  [EFFECT.SUMMON]: { ...count, referencesCard: true, params: [P.SIDE] },
  [EFFECT.SEARCH_CARD]: { ...simple, referencesCard: true, params: [P.FROM_ZONES, P.TO] },
  [EFFECT.REVEAL_ENEMY_HAND]: simple,
  [EFFECT.GRANT_TAG]: { targets: UNIT_TARGETS, numbers: [], params: [P.TAG] },
  [EFFECT.CONNECT]: { targets: UNIT_TARGETS, numbers: [], params: [P.SECONDARY] },
  [EFFECT.REMOVE_STATUS]: { targets: CHARACTERS, numbers: [], params: [P.STATUS] },
  [EFFECT.REMOVE_NEGATIVE_STATUSES]: { targets: CHARACTERS, numbers: [] },
  [EFFECT.EXTEND_STATUS]: { targets: CHARACTERS, numbers: [F.DURATION], params: [P.STATUS] },
  [EFFECT.DAMAGE_FROM_STATUS]: { targets: CHARACTERS, numbers: [F.MULTIPLIER], params: [P.STATUS] },
  [EFFECT.MOVE_CARD]: { targets: MOVABLE, numbers: [], params: [P.TO] },
  [EFFECT.EXILE]: { targets: MOVABLE, numbers: [] },
  [EFFECT.DESTROY_EQUIPMENT]: { targets: [T.ENEMY_EQUIPMENT,T.FRIENDLY_EQUIPMENT], numbers: [] },
  [EFFECT.SACRIFICE_UNIT]: { targets: [T.CHOSEN_FRIENDLY_UNIT,T.SELF,T.OTHER_FRIENDLY_UNIT], numbers: [] },
  [EFFECT.CONSUME_SOURCE_CARD]: simple,
  [EFFECT.CONSUME_HAND_CARD]: { ...count, referencesCard: true },
  [EFFECT.CONSUME_HAND_FUEL_FOR_DAMAGE]: { targets: CHARACTERS, numbers: [F.BASE_AMOUNT,F.PER_CARD], params: [P.CARDS] },
  [EFFECT.BRANCH_BY_TARGET_KIND]: { targets: [T.ENEMY_OR_DAMAGED_HERO], numbers: [], params: [P.BRANCHES] },
  [EFFECT.REDUCE_RANDOM_HAND_COST]: { targets: HAND, numbers: [F.AMOUNT,F.MINIMUM_COST] },
  [EFFECT.DISCOVER_CARD]: { ...simple, numbers: [F.OFFER_COUNT], maxCount: MAX_EFFECT_CARD_COUNT },
  [EFFECT.CREATE_CARD_IF_TARGET_SURVIVES]: { ...count, targets: UNIT_TARGETS, referencesCard: true, params: [P.ZONE,P.SIDE] },
  [EFFECT.CHOOSE_ONE]: { ...simple, params: [P.OPTIONS] },
  [EFFECT.RANDOM_EFFECT]: { ...count, params: [P.OPTIONS] },
  [EFFECT.TRANSFORM_ZONE_CARDS]: { ...simple, params: [P.FROM_ZONES,P.TO_CARD] },
  [EFFECT.TRANSFORM_SELF_INTO_TARGET]: { targets: UNIT_TARGETS, numbers: [] },
  [EFFECT.ABSORB_FRIENDLY_UNITS]: simple,
  [EFFECT.DIRECTIONAL_BLESSING]: { ...simple, numbers: [F.LEFT_ATTACK,F.RIGHT_HEALTH,F.COOLING_DURATION] },
  [EFFECT.BUFF_ALL_BY_ENGINEER_HEART_COUNT]: simple,
  [EFFECT.TEMPORARY_EXILE_FACING_ENGINEER_HEARTS]: simple,
  [EFFECT.ENGINEER_HEART_CODE_CYCLE]: simple,
  [EFFECT.REVIVE_ENGINEER_HEARTS]: count,
  [EFFECT.ENGINEER_HEART_UNITED_STAR]: simple,
}
export const EFFECT_SPECS: Record<string, EffectSpec> = definitions
const CARD_SOURCE_EFFECTS = new Set<string>([EFFECT.CAST_SOURCE_FROM_HAND, EFFECT.CONSUME_SOURCE_CARD, EFFECT.TRANSFORM_SELF_INTO_TARGET,
  EFFECT.ABSORB_FRIENDLY_UNITS, EFFECT.DIRECTIONAL_BLESSING, EFFECT.ENGINEER_HEART_CODE_CYCLE, EFFECT.ENGINEER_HEART_UNITED_STAR])
const CARD_SOURCE_TARGETS = new Set<string>([T.SELF, T.SELF_CARD, T.EVENT_SOURCE_UNIT, T.EQUIPPED_HOST, T.CONNECTED_ALLIES])
export const HERO_EFFECT_SPECS: typeof EFFECT_SPECS = Object.fromEntries(Object.entries(EFFECT_SPECS)
  .filter(([id]) => !CARD_SOURCE_EFFECTS.has(id))
  .map(([id, spec]) => [id, { ...spec, targets: spec.targets.filter(target => !CARD_SOURCE_TARGETS.has(target)) }]))
export const SECONDARY_TARGETS = UNIT_TARGETS

export function numericMinimum(field: NumericField, type?: string) {
  if (field === F.ATTACK || field === F.HEALTH || type === EFFECT.CHANGE_MANA) return undefined

  return field === F.MINIMUM_COST ? 0 : 1
}

export interface DraftCondition extends CardCondition {
  template?: string
}

export interface DraftEffect {
  id: string
  rule: CardEffect & { conditions?: DraftCondition[] }
  template?: string
}

export function availableTriggers(type: CardDefinition['type']): string[] {
  const common = [TRIGGER.PLAY, TRIGGER.DRAW, TRIGGER.EXILE]

  if (type === CARD_TYPES.PROJECT) return [...common, TRIGGER.PROJECT]
  if (type === CARD_TYPES.EQUIPMENT) return [...common, TRIGGER.EQUIP, TRIGGER.UNEQUIP]

  return type === CARD_TYPES.UNIT ? [...common, TRIGGER.ENTER, TRIGGER.DEATH, TRIGGER.TURN_START, TRIGGER.TURN_END,
    TRIGGER.KILLED_BY_ATTACK, TRIGGER.ATTACK_TARGETED, TRIGGER.ATTACK_RESOLVED, TRIGGER.COMBAT_SURVIVED, TRIGGER.ATTACK_SURVIVED,
    TRIGGER.TAKE_DAMAGE, TRIGGER.FRIENDLY_CARD_PLAYED, TRIGGER.FRIENDLY_SPELL_PLAYED] : common
}

const SOURCE_EVENTS = new Set<string>([TRIGGER.ATTACK_TARGETED, TRIGGER.ATTACK_RESOLVED, TRIGGER.ATTACK_SURVIVED,
  TRIGGER.COMBAT_SURVIVED, TRIGGER.KILLED_BY_ATTACK, TRIGGER.TAKE_DAMAGE])

export function availableTargets(targets: readonly string[], trigger?: string, cardType?: CardDefinition['type']) {
  return targets.filter(target => (target !== T.SELF || !cardType || cardType === CARD_TYPES.UNIT)
    && (target !== T.EVENT_SOURCE_UNIT || SOURCE_EVENTS.has(trigger ?? ''))
    && (target !== T.EQUIPPED_HOST || trigger === TRIGGER.EQUIP || trigger === TRIGGER.UNEQUIP))
}

export function referenceCards(type: string, catalog: readonly CardDefinition[] = officialCards) {
  return type === EFFECT.SUMMON ? catalog.filter(card => card.type === CARD_TYPES.UNIT) : catalog
}

export function newRule(type: string, trigger: string = TRIGGER.PLAY): CardEffect {
  const spec = EFFECT_SPECS[type]
  const rule: CardEffect = { type, trigger }

  if (spec.targets.length) rule.target = spec.targets[0]
  if (rule.target?.startsWith(TARGET_PREFIX.CHOSEN)) rule.targetKey = crypto.randomUUID()
  for (const field of spec.numbers) rule[field] = 1
  if (spec.referencesCard) rule.cardId = referenceCards(type)[0].id
  const params = spec.params ?? []

  if (params.includes(P.ZONE)) rule.zone = CARD_ZONE.HAND
  if (params.includes(P.SIDE)) rule.side = EFFECT_SIDE.FRIENDLY
  if (params.includes(P.STATUS)) rule.status = STATUS.POISON
  if (params.includes(P.TAG)) rule.tag = COMBAT_TAGS.SHIELD
  if (params.includes(P.TO)) rule.to = CARD_ZONE.HAND
  if (params.includes(P.FROM_ZONES)) rule.fromZones = [CARD_ZONE.DECK]
  if (params.includes(P.TO_CARD)) rule.toCardId = officialCards[0].id
  if (params.includes(P.CARDS)) rule.cardIds = [officialCards[0].id]
  if (params.includes(P.SECONDARY)) rule.secondaryTarget = T.OTHER_FRIENDLY_UNITS
  if (params.includes(P.OPTIONS)) rule.options = [newOption(), newOption()]
  if (params.includes(P.EFFECTS)) rule.effects = [nestedRule(EFFECT.DRAW)]
  if (params.includes(P.BRANCHES)) rule.branches = [
    { kind: BRANCH_KIND.UNIT, side: EFFECT_SIDE.ENEMY, effects: [nestedRule(EFFECT.DAMAGE, T.BRANCH_TARGET)] },
    { kind: BRANCH_KIND.HERO, side: EFFECT_SIDE.FRIENDLY, effects: [nestedRule(EFFECT.HEAL, T.BRANCH_TARGET)] },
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
  return { type, side: EFFECT_SIDE.FRIENDLY, min: 1, ...(type === CONDITION.GAME_STAT && { stat: STAT.TURN_ATTACKS }),
    ...(type === CONDITION.HERO_STATUS && { status: STATUS.TECHNOLOGY }),
    ...(type === CONDITION.PROJECT_STARTED && { cardId: officialCards.find(card => card.project)!.id }),
    ...(type === CONDITION.PLAYER_FACTION && { faction: FACTION_ORDER[0] }) }
}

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

export function nestedEffectTrigger(type: string) {
  return type === EFFECT.REACT_TO_CARDS_THIS_TURN ? TRIGGER.FRIENDLY_CARD_PLAYED : TRIGGER.TURN_START
}

function validRule(rule: CardEffect, references: CardReferences, cardType: CardDefinition['type'], branchTarget = false, trigger = rule?.trigger): boolean {
  if (!rule || !Object.hasOwn(EFFECT_SPECS, rule.type)) return false

  const spec = EFFECT_SPECS[rule.type]
  const params = spec.params ?? []
  const modifiers = EFFECT_MODIFIERS[rule.type]
  const validChildren = (children: CardEffect[], branch: boolean) => Array.isArray(children) && children.length > 0
    && children.every(child => child && child.trigger === undefined && validRule(child, references, cardType, branch, trigger))

  const known = (id?: string) => typeof id === 'string' && Boolean(id) && (!references || references.has(id))

  return (rule.type === EFFECT.ADD_VALUE_MODIFIER ? validValueModifier(rule.modifier) : rule.modifier === undefined)
    && (rule.type !== EFFECT.BUFF || rule.duration == null || Number.isSafeInteger(rule.duration) && rule.duration > 0)
    && (rule.playedCardType === undefined || rule.trigger === TRIGGER.FRIENDLY_CARD_PLAYED && Object.values(CARD_TYPES).includes(rule.playedCardType))
    && validConditions(rule.conditions, references)
    && (modifiers?.flags ?? []).every(key => rule[key] === undefined || typeof rule[key] === 'boolean')
    && (modifiers?.numbers ?? []).every(key => rule[key] === undefined || Number.isSafeInteger(rule[key]) && rule[key]! >= 0 && rule[key]! <= MAX_EFFECT_CARD_COUNT)
    && (rule.options === undefined || params.includes(P.OPTIONS))
    && (params.includes(P.EFFECTS) ? Array.isArray(rule.effects) && rule.effects.length > 0
      && rule.effects.every(child => child && child.trigger === undefined && validRule(child, references, cardType, false, nestedEffectTrigger(rule.type)))
      : rule.effects === undefined)
    && (rule.branches === undefined || params.includes(P.BRANCHES))
    && (spec.targets.length ? availableTargets(spec.targets, trigger, cardType).includes(rule.target ?? '') || (branchTarget && rule.target === T.BRANCH_TARGET) : rule.target === undefined)
    && (rule.secondaryTarget === undefined || (params.includes(P.SECONDARY) && availableTargets(SECONDARY_TARGETS, trigger, cardType).includes(rule.secondaryTarget)))
    && (rule.amountPerFriendlyUnit === undefined || (rule.type === EFFECT.DAMAGE && typeof rule.amountPerFriendlyUnit?.tag === 'string'))
    && (!rule.target?.startsWith(TARGET_PREFIX.CHOSEN) || typeof rule.targetKey === 'string')
    && spec.numbers.every(field => Number.isSafeInteger(rule[field]) && rule[field]! >= (numericMinimum(field, rule.type) ?? Number.MIN_SAFE_INTEGER)
      && rule[field]! <= (spec.maxCount ?? Number.MAX_SAFE_INTEGER))
    && (rule.type !== EFFECT.SEARCH_CARD || rule.amount === undefined
      || (Number.isSafeInteger(rule.amount) && rule.amount >= 1 && rule.amount <= MAX_EFFECT_CARD_COUNT))
    && (!spec.referencesCard || known(rule.cardId) || (rule.type === EFFECT.SEARCH_CARD && rule.cardId === undefined))
    && (rule.type !== EFFECT.SUMMON || !references || references.get(rule.cardId!)?.type === CARD_TYPES.UNIT)
    && (!params.includes(P.STATUS) || WORKSHOP_STATUSES.some(id => id === rule.status))
    && (!params.includes(P.ZONE) || WORKSHOP_ZONES.some(id => id === rule.zone))
    && (!params.includes(P.SIDE) || rule.side === undefined || Object.values(EFFECT_SIDE).some(id => id === rule.side))
    && (!params.includes(P.TO) || Object.values(CARD_ZONE).some(id => id === rule.to))
    && (!params.includes(P.FROM_ZONES) || (Array.isArray(rule.fromZones) && rule.fromZones.length > 0
      && rule.fromZones.every(zone => sourceZones(rule.type).includes(zone))))
    && (!params.includes(P.CARDS) || (Array.isArray(rule.cardIds) && rule.cardIds.length > 0 && rule.cardIds.every(id => known(id))))
    && (!params.includes(P.TO_CARD) || known(rule.toCardId))
    && (!params.includes(P.TAG) || Object.values(COMBAT_TAGS).some(tag => tag === rule.tag))
    && (!params.includes(P.SECONDARY) || SECONDARY_TARGETS.some(id => id === rule.secondaryTarget))
    && (rule.type !== EFFECT.CHOOSE_ONE || typeof rule.choiceId === 'string')
    && (!params.includes(P.OPTIONS) || (Array.isArray(rule.options) && rule.options.length > 0
      && rule.options.every(option => option && typeof option.id === 'string' && validConditions(option.conditions, references) && validChildren(option.effects, false))))
    && (!params.includes(P.BRANCHES) || (Array.isArray(rule.branches) && rule.branches.length > 0
      && rule.branches.every(branch => branch && Object.values(BRANCH_KIND).some(kind => kind === branch.kind)
        && Object.values(EFFECT_SIDE).some(side => side === branch.side) && validChildren(branch.effects, true))))
}

export function sourceZones(type: string): string[] {
  return type === EFFECT.TRANSFORM_ZONE_CARDS ? WORKSHOP_ZONES : [CARD_ZONE.HAND, CARD_ZONE.DECK, CARD_ZONE.GRAVEYARD, CARD_ZONE.EXILE]
}
