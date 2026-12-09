import { CARD_TAG, CARD_TYPES } from '../../constants/cards/definition.ts'
import { STAT } from '../../constants/battle/stats.ts'
import { availableTriggers } from './effects/effectSpecs.ts'
import { AURA_TYPE, TRIGGER, COST_OPERATION, EFFECT, EFFECT_TARGET } from '../../constants/cards/effects.ts'
import { officialCardsById } from '../cards/index.ts'
import { validAbilities, hasContinuousEffect, hasEffectRule, type DraftAbility } from './effects/abilities.ts'
import { FACTION, FACTION_ORDER } from '../../constants/factions.ts'
import { ABILITY_KIND, CARD_DRAFT_LIMITS, CONTINUOUS_EFFECT, type ContinuousEffect } from '../../constants/workshop.ts'
import type { CardArtCrop, CardDefinition } from '../../game/cards/definition.ts'
import { validConditions, type CardReferences } from './effects/effectValidation.ts'
import type { DraftCondition, DraftEffect } from './effects/effectDraft.ts'

export const DRAFT_CARD_TYPES = Object.values(CARD_TYPES)
export const DRAFT_CARD_FACTIONS = [...FACTION_ORDER, FACTION.SYSTEM]

export interface CardDraftArtwork {
  url: string
  crop: CardArtCrop
}

export interface CardDraft extends Pick<CardDefinition, 'id' | 'type' | 'faction' | 'cost' | 'collectible' | 'designatedSlot'> {
  name: string
  effectText: string
  description?: string
  equip?: CardDefinition['equip']
  preventLethalOnce?: boolean
  admissionConditions?: DraftCondition[]
  conditions?: DraftCondition[]
  abilities: DraftAbility[]
  projectStat?: string
  projectGoal?: number
  tags: string[]
  attack: number
  health: number
  artwork?: CardDraftArtwork
  includedInGame?: boolean
}

export function createCardDraft(): CardDraft {
  return {
    id: crypto.randomUUID(),
    name: '',
    effectText: '',
    abilities: [],
    tags: [],
    type: CARD_TYPES.UNIT,
    faction: FACTION.NEUTRAL,
    cost: CARD_DRAFT_LIMITS.MIN_COST,
    attack: CARD_DRAFT_LIMITS.MIN_ATTACK,
    health: CARD_DRAFT_LIMITS.MIN_HEALTH,
  }
}

export function workshopCardReferences(drafts: readonly CardDraft[]) {
  const references = new Map<string, Pick<CardDefinition, 'type'>>(officialCardsById)

  for (const draft of drafts) references.set(draft.id, draft)

  return references
}

export function supportsAbility(type: CardDraft['type'], kind: DraftAbility['kind']) {
  return type === CARD_TYPES.UNIT || kind === ABILITY_KIND.TRIGGERED
    || type === CARD_TYPES.EQUIPMENT && kind === ABILITY_KIND.CONTINUOUS
}

export function changeCardType(draft: CardDraft, type: CardDraft['type']): Partial<CardDraft> {
  const triggers = availableTriggers(type)
  const unit = type === CARD_TYPES.UNIT
  const abilities = draft.abilities.filter(row => supportsAbility(type, row.kind)
    && (unit || row.kind !== ABILITY_KIND.CONTINUOUS || !hasEffectRule(row)))
    .map(row => row.kind !== ABILITY_KIND.TRIGGERED || triggers.includes(row.rule.trigger!)
      ? row : { ...row, rule: { ...row.rule, trigger: TRIGGER.PLAY } })

  return {
    type, abilities,
    tags: unit ? draft.tags : draft.tags.filter(tag => tag !== CARD_TAG.UNIDENTIFIED),
    ...(!unit && { admissionConditions: undefined, designatedSlot: undefined }),
    ...(type !== CARD_TYPES.EQUIPMENT && { equip: undefined, preventLethalOnce: undefined }),
    ...(type !== CARD_TYPES.PROJECT && { projectStat: undefined, projectGoal: undefined }),
  }
}

export function validCardAbilities(draft: CardDraft, references?: CardReferences) {
  const compatible = draft.abilities.every(row => supportsAbility(draft.type, row.kind)
    && (draft.type === CARD_TYPES.UNIT || row.kind !== ABILITY_KIND.CONTINUOUS || !hasEffectRule(row)))
  const host = draft.equip?.filter?.cardId

  return compatible && (host === undefined || references === null || (references ?? officialCardsById).get(host)?.type === CARD_TYPES.UNIT)
    && validConditions(draft.conditions, references) && validConditions(draft.admissionConditions, references)
    && validAbilities(draft.abilities, draft.type, references)
}

export function draftCardDefinition(draft: CardDraft): CardDefinition {
  const { abilities, artwork } = draft
  const unit = draft.type === CARD_TYPES.UNIT
  const continuous = supportsAbility(draft.type, ABILITY_KIND.CONTINUOUS)
  const replacement = abilities.find(row => row.kind === ABILITY_KIND.REPLACEMENT)

  const card: CardDefinition = {
    id: draft.id,
    type: draft.type,
    faction: draft.faction,
    cost: draft.cost,
    collectible: draft.collectible,
    tags: draft.tags,
    conditions: battleConditions(draft.conditions),
    effects: abilities.flatMap(row => hasEffectRule(row) && supportsAbility(draft.type, row.kind) ? [battleEffect(row.rule)] : []),
    ...(unit && replacement && { deathReplacement: replacement.destination }),
    ...(unit && draft.admissionConditions && { admissionConditions: battleConditions(draft.admissionConditions) }),
    ...(draft.type === CARD_TYPES.EQUIPMENT && {
      equip: draft.equip ?? { target: EFFECT_TARGET.CHOSEN_FRIENDLY_UNIT },
      preventLethalOnce: draft.preventLethalOnce,
    }),
    ...(draft.type === CARD_TYPES.PROJECT && { project: { stat: draft.projectStat ?? STAT.SPELLS, goal: draft.projectGoal ?? 1 } }),
    ...(artwork && {
      artUrl: artwork.url,
      artCrop: { ...artwork.crop, origin: { x: artwork.crop.x, y: artwork.crop.y } },
    }),
    ...(draft.type === CARD_TYPES.UNIT ? { attack: draft.attack, health: draft.health, designatedSlot: draft.designatedSlot } : {}),
  }

  const modifiers = continuous ? draftCostModifiers(abilities) : []

  const auras = draftAuras(abilities)

  const positionBonuses = abilities.flatMap(row => row.kind === ABILITY_KIND.POSITION ? [row.bonus] : [])

  if (unit && positionBonuses.length) card.positionBonuses = positionBonuses
  if (unit && auras.length) card.auras = auras
  const valueModifiers = draftValueModifiers(abilities)

  if (continuous && valueModifiers.length) card.valueModifiers = valueModifiers
  if (modifiers.length) card.costModifiers = modifiers

  return card
}

const SIGNED_COST = {
  [CONTINUOUS_EFFECT.COST_INCREASE]: (amount: number) => amount,
  [CONTINUOUS_EFFECT.COST_DECREASE]: (amount: number) => -amount,
} satisfies Record<Exclude<ContinuousEffect, typeof CONTINUOUS_EFFECT.VALUE_MODIFIER>, (amount: number) => number>

export function draftCostModifiers(abilities: DraftAbility[]) {
  return abilities.filter(hasContinuousEffect).filter(row => row.effect !== CONTINUOUS_EFFECT.VALUE_MODIFIER).map(row => ({
    side: row.side, operation: COST_OPERATION.ADD, amount: SIGNED_COST[row.effect](row.amount), filter: { type: row.type },
  }))
}

export function draftValueModifiers(abilities: DraftAbility[]) {
  return abilities.filter(hasContinuousEffect).flatMap(row => row.effect === CONTINUOUS_EFFECT.VALUE_MODIFIER ? [row.modifier] : [])
}

export function draftAuras(abilities: DraftAbility[]) {
  return abilities.flatMap(row => row.kind === ABILITY_KIND.AURA ? [{
    type: row.auraType ?? AURA_TYPE.GRANT_TAG, target: row.target ?? EFFECT_TARGET.SELF,
    ...(row.tag && { tag: row.tag }), ...(row.attack !== undefined && { attack: row.attack }),
    ...(row.health !== undefined && { health: row.health }), ...(row.reduction !== undefined && { reduction: row.reduction }),
    ...(row.includeImmune !== undefined && { includeImmune: row.includeImmune }),
    ...(row.sourceInFormation !== undefined && { sourceInFormation: row.sourceInFormation }),
    ...(row.filterTag && { filter: { tag: row.filterTag } }),
    ...(row.conditions.length && { conditions: battleConditions(row.conditions) }),
  }] : [])
}

export function battleConditions(conditions?: DraftCondition[]) {
  return conditions?.map(({ template: _template, ...condition }) => condition)
}

export function battleEffect(rule: DraftEffect['rule']): DraftEffect['rule'] {
  const effect = { ...rule, conditions: battleConditions(rule.conditions) }
  if (effect.effects) effect.effects = effect.effects.map(battleEffect)

  // The original discount rolls against the hand at resolution, after earlier effects.
  if (effect.type === EFFECT.REDUCE_RANDOM_HAND_COST && effect.target === EFFECT_TARGET.RANDOM_HAND_CARD) delete effect.target
  if (effect.options) effect.options = effect.options.map(option => ({ ...option, effects: option.effects.map(battleEffect) }))
  if (effect.branches) effect.branches = effect.branches.map(branch => ({ ...branch, effects: branch.effects.map(battleEffect) }))

  return effect
}
