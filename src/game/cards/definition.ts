import type { CARD_TYPES } from '../../constants/cards/definition.ts'
import type { STAT } from '../../constants/battle/stats.ts'
import type { BATTLE_VALUE } from '../../constants/battle/values.ts'
import type { BATTLE_END_REASON } from '../../constants/battle/rules.ts'
import type { AURA_ATTACK_SOURCE, CARD_ZONE, CREATED_CARD_SOURCE, EFFECT_SIDE, REPEAT_MODE, TURN_REACTION_TRIGGERS, UnitStat } from '../../constants/cards/effects.ts'

import type { ResultField, ResultUse } from '../../constants/cards/results.ts'
import type { ValueModifier } from './valueModifier.ts'

type CardRule = Record<string, unknown>

export interface CardFilter {
  inFormation?: boolean
  cardId?: string
  excludeCardId?: string
  faction?: string
  tag?: string
  excludeTag?: string
  type?: string
  collectible?: boolean
  minCost?: number
  maxCost?: number
  damaged?: boolean
  equipped?: boolean
  connected?: boolean
  status?: string
}

export interface StatCostModifier {
  stat: (typeof STAT)[keyof typeof STAT]
  multiplier: number
}

export interface CostModifier {
  side?: string
  operation: string
  amount: number | StatCostModifier
  filter?: CardFilter
  priority?: number
}

export interface CardCondition {
  type: string
  side?: string
  stat?: string
  min?: number
  max?: number
  not?: boolean
  faction?: string
  cardId?: string
  status?: string
  filter?: CardFilter
}

export interface SummonTransform {
  baseAttack?: number
  baseHealth?: number
  statBonus?: StatBonus
  grantTags?: string[]
  suppressIntrinsicAuras?: boolean
}

export interface StatBonus {
  attack: number
  health: number
}

export function equipmentBonus(card: CardDefinition, bonus?: StatBonus) {
  const equip = card.equip
  if (!equip) throw new Error(`Missing equipment stats for ${card.id}`)
  if (!bonus) return equip

  return {
    ...equip,
    attack: (equip.attack ?? 0) + bonus.attack,
    health: (equip.health ?? 0) + bonus.health,
  }
}

export function baseUnitStats(card: CardDefinition, transform?: SummonTransform, bonus?: StatBonus) {
  if (card.attack === undefined || card.health === undefined) throw new Error(`Missing unit stats for ${card.id}`)

  const attack = transform?.baseAttack ?? Math.max(0, card.attack + (bonus?.attack ?? 0))
  const health = transform?.baseHealth ?? Math.max(1, card.health + (bonus?.health ?? 0))
  const summonBonus = transform?.statBonus

  if (!summonBonus) return { attack, health }

  return {
    attack: Math.max(0, attack + summonBonus.attack),
    health: Math.max(1, health + summonBonus.health),
  }
}

export interface CardEffectOption extends CardRule {
  id: string
  effects: CardEffect[]
  conditions?: CardCondition[]
}

export interface TaggedDamageMultiplier {
  base: number
  value: typeof BATTLE_VALUE.EFFECT_DAMAGE
  tag: string
}

export interface ResultReference {
  resultIndex: number
  field: ResultField
  status?: string
  min?: number
  max?: number
  multiplier?: number | TaggedDamageMultiplier
  offset?: number
}

export type ResultReferences = Partial<Record<ResultUse, ResultReference>>

export interface CardEffect extends CardRule {
  resultRefs?: ResultReferences
  repeatWhile?: { type: typeof REPEAT_MODE.CONDITIONS; conditions: CardCondition[] }
    | { type: typeof REPEAT_MODE.DRAWN_CARD; filter: CardFilter }
  sourceInFormation?: boolean
  slot?: number
  originFilter?: CardFilter
  eventFilter?: CardFilter
  turnLimit?: { count: number; upgrade?: { conditions: CardCondition[]; count: number } }
  effects?: CardEffect[]
  reactionTrigger?: (typeof TURN_REACTION_TRIGGERS)[number]
  type: string
  playedCardType?: CardDefinition['type']
  trigger?: string
  activeZone?: typeof CARD_ZONE.HAND | typeof CARD_ZONE.BOARD
  amount?: number
  operation?: CostModifier['operation']
  modifier?: ValueModifier
  amountPerFriendlyUnit?: CardFilter
  amountIfTargetHasStatus?: { status: string; amount: number }
  attack?: number
  health?: number
  targetKey?: string
  selection?: { min: number; max?: number }
  optionalTarget?: boolean
  cardId?: string
  cardIds?: string[]
  cardSource?: typeof CREATED_CARD_SOURCE[keyof typeof CREATED_CARD_SOURCE]
  zone?: string
  side?: string
  to?: string
  fromZones?: string[]
  combineSearchZones?: boolean
  comparison?: { source: UnitStat; target: UnitStat }
  costIncrease?: number
  costReduction?: number
  minimumCost?: number
  oncePerGameKey?: string
  filter?: CardFilter
  conditions?: CardCondition[]
  secondaryTargetKey?: string
  optionalSecondaryTarget?: boolean
  distinctSecondaryTarget?: boolean
  requiresTargetKey?: string
  summonTransform?: SummonTransform
  tag?: string
  status?: string
  stacks?: number
  duration?: number | null
  applierSide?: string
  tagPool?: string[]
  discardAtTurnEnd?: boolean
  excludeSource?: boolean
  untilLeavesHand?: boolean
  onlyIfEquipped?: boolean
  bypassAdmission?: boolean
  copySourceStats?: boolean
  replaceIfBoardFull?: boolean
  autoPlace?: boolean
  temporaryExile?: boolean
  allowExileRecovery?: boolean
  shuffle?: boolean
  toCardId?: string
  nextUseCostReduction?: number
  nextUseMinimumCost?: number
  offerCount?: number
  multiplier?: number
  ifTargetHasStatus?: { status: string; applyStatus: string; stacks?: number; duration?: number | null }
  choiceId?: string
  textKey?: string
  target?: string
  secondaryTarget?: string
  options?: CardEffectOption[]
  branches?: (CardRule & { effects: CardEffect[] })[]
}

export interface CardArtCrop {
  x: number
  y: number
  zoom: number
}

export interface PositionBonus {
  slot?: number
  attack?: number
  tag?: string
  adjacentReduction?: number
  afterAttackTag?: string
}

export interface ProjectRule {
  stat: string
  goal: number
  nextProjectId?: string
  cardId?: string
  statSide?: (typeof EFFECT_SIDE)[keyof typeof EFFECT_SIDE]
  retroactive?: boolean
  boardUnitLimit?: number
  grantTagsToFriendlyUnits?: string[]
  uniqueSummons?: { filter: CardFilter; firstPerTurnStatus: { status: string; stacks: number } }
  completionConditions?: CardCondition[]
}

export interface CardDefinition {
  id: string
  faction: string
  type: (typeof CARD_TYPES)[keyof typeof CARD_TYPES]
  cost: number
  discoveryOrder?: number
  effects: CardEffect[]
  tags: string[]
  artUrl?: string
  artCrop?: CardArtCrop & { origin?: Pick<CardArtCrop, 'x' | 'y'> }
  attack?: number
  health?: number
  project?: ProjectRule
  equip?: {
    target: string
    targetKey?: string
    attack?: number
    health?: number
    grantTags?: string[]
    filter?: CardFilter
  }
  auras?: {
    type: string
    target: string
    attack?: number
    attackFrom?: typeof AURA_ATTACK_SOURCE
    health?: number
    tag?: string
    conditions?: CardCondition[]
    filter?: CardFilter
    sourceInFormation?: boolean
    reduction?: number
    attackScale?: number
    healthScale?: number
  }[]
  forcedPlayFromHand?: boolean
  preventLethalOnce?: boolean
  extraAttackOnCombatKill?: boolean
  ignoresTaunt?: boolean
  ignoresStealth?: boolean
  blocksEnemyExileReturn?: boolean
  skipEnterOnExileReturn?: boolean
  positionBonuses?: PositionBonus[]
  designatedSlot?: number
  equipmentAttachedBuff?: { attack?: number; health?: number; once?: boolean }
  heroAttackWinGoal?: number
  victoryReason?: typeof BATTLE_END_REASON.GEHENNA | typeof BATTLE_END_REASON.VICTORY_SPELL
  heavyMachineArmorReserveOnDeath?: number
  evolvesOnDeathTo?: string
  deathReplacement?: string
  conditions?: CardCondition[]
  admissionConditions?: CardCondition[]
  additionalCosts?: CardRule[]
  valueModifiers?: ValueModifier[]
  costModifiers?: CostModifier[]
  selfCostModifier?: StatCostModifier
  collectible?: boolean
  token?: boolean
  [mechanic: string]: unknown
}
