import { CARD_TYPES } from '../../constants/cards.ts'
import { STAT } from '../../constants/battleStats.ts'
import { COST_OPERATION, EFFECT, EFFECT_TARGET } from '../../constants/effects.ts'
import { hasContinuousEffect, hasEffectRule, type ContinuousAbility, type DraftAbility } from './abilities.ts'
import { FACTION, FACTION_ORDER } from '../../constants/factions.ts'
import { ABILITY_KIND, CARD_DRAFT_LIMITS, CONTINUOUS_EFFECT, type ContinuousEffect } from '../../constants/workshop.ts'
import type { CardArtCrop, CardDefinition } from '../../game/cards/definition.ts'
import type { DraftCondition, DraftEffect } from './effectRules.ts'

export const DRAFT_CARD_TYPES = Object.values(CARD_TYPES)
export const DRAFT_CARD_FACTIONS = [...FACTION_ORDER, FACTION.SYSTEM]

export interface CardDraftArtwork {
  url: string
  crop: CardArtCrop
}

export interface CardDraft extends Pick<CardDefinition, 'id' | 'type' | 'faction' | 'cost'> {
  name: string
  effectText: string
  conditions?: DraftCondition[]
  abilities: DraftAbility[]
  projectGoal?: number
  tags: string[]
  attack: number
  health: number
  artwork?: CardDraftArtwork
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

export function draftCardDefinition(draft: CardDraft): CardDefinition {
  const { abilities, artwork } = draft
  const unit = draft.type === CARD_TYPES.UNIT
  const replacement = abilities.find(row => row.kind === ABILITY_KIND.REPLACEMENT)

  const card: CardDefinition = {
    id: draft.id,
    type: draft.type,
    faction: draft.faction,
    cost: draft.cost,
    tags: draft.tags,
    conditions: battleConditions(draft.conditions),
    effects: abilities.flatMap(row => hasEffectRule(row) && (unit || row.kind === ABILITY_KIND.TRIGGERED) ? [battleEffect(row.rule)] : []),
    ...(unit && replacement && { deathReplacement: replacement.destination }),
    ...(draft.type === CARD_TYPES.EQUIPMENT && { equip: { target: EFFECT_TARGET.CHOSEN_FRIENDLY_UNIT } }),
    ...(draft.type === CARD_TYPES.PROJECT && { project: { stat: STAT.SPELLS, goal: draft.projectGoal ?? 1 } }),
    ...(artwork && {
      artUrl: artwork.url,
      artCrop: { ...artwork.crop, origin: { x: artwork.crop.x, y: artwork.crop.y } },
    }),
    ...(draft.type === CARD_TYPES.UNIT ? { attack: draft.attack, health: draft.health } : {}),
  }

  if (unit) {
    for (const ability of abilities) {
      if (hasContinuousEffect(ability)) CONTINUOUS_HANDLERS[ability.effect](card, ability)
    }
  }

  return card
}

function addCostModifier(card: CardDefinition, ability: ContinuousAbility, amount: number) {
  card.costModifiers ??= []
  card.costModifiers.push({ side: ability.side, operation: COST_OPERATION.ADD, amount, filter: { type: ability.type } })
}

const CONTINUOUS_HANDLERS = {
  [CONTINUOUS_EFFECT.COST_INCREASE]: (card, ability) => addCostModifier(card, ability, ability.amount),
  [CONTINUOUS_EFFECT.COST_DECREASE]: (card, ability) => addCostModifier(card, ability, -ability.amount),
} satisfies Record<ContinuousEffect, (card: CardDefinition, ability: ContinuousAbility) => void>

function battleConditions(conditions?: DraftCondition[]) {
  return conditions?.map(({ template: _template, ...condition }) => condition)
}

function battleEffect(rule: DraftEffect['rule']): DraftEffect['rule'] {
  const effect = { ...rule, conditions: battleConditions(rule.conditions) }

  // The original discount rolls against the hand at resolution, after earlier effects.
  if (effect.type === EFFECT.REDUCE_RANDOM_HAND_COST && effect.target === EFFECT_TARGET.RANDOM_HAND_CARD) delete effect.target
  if (effect.options) effect.options = effect.options.map(option => ({ ...option, effects: option.effects.map(battleEffect) }))
  if (effect.branches) effect.branches = effect.branches.map(branch => ({ ...branch, effects: branch.effects.map(battleEffect) }))

  return effect
}
