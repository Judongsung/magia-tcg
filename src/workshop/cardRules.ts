import { validProjectChain } from '../game/cards/projectLinks.ts'
import { validStatCostModifier } from '../game/cards/costModifier.ts'
import { BATTLE_END_REASON, BATTLE_RULES } from '../constants/battle/rules.ts'
import { UNIQUE_SUMMONS_STAT } from '../constants/battle/stats.ts'
import { CARD_TYPES } from '../constants/cards/definition.ts'
import { EFFECT_SIDE } from '../constants/cards/effects.ts'
import type { CardDefinition, ProjectRule } from '../game/cards/definition.ts'
import type { CardDraft } from './cardDraft.ts'
import { WORKSHOP_STATUSES } from './effects/effectSpecs.ts'
import { validConditions, type CardReferences } from './effects/effectValidation.ts'

export const UNIT_FLAGS = ['forcedPlayFromHand', 'ignoresTaunt', 'ignoresStealth', 'blocksEnemyExileReturn', 'skipEnterOnExileReturn'] as const
export const UNIT_AMOUNTS = ['heavyMachineArmorReserveOnDeath'] as const
export const VICTORY_REASONS = [BATTLE_END_REASON.GEHENNA, BATTLE_END_REASON.VICTORY_SPELL] as const
const TRAITS = [...UNIT_FLAGS, ...UNIT_AMOUNTS, 'equipmentAttachedBuff', 'evolvesOnDeathTo',
  'extraAttackOnCombatKill', 'heroAttackWinGoal', 'victoryReason', 'selfCostModifier'] as const

export type CardTraits = Pick<CardDefinition, typeof TRAITS[number]>
export type ProjectOptions = Omit<ProjectRule, 'stat' | 'goal'>

export function cardTraits(card: CardTraits) {
  return Object.fromEntries(TRAITS.map(key => [key, card[key]])) as CardTraits
}

export function projectOptions(project?: ProjectRule): ProjectOptions | undefined {
  if (!project) return

  const { stat: _stat, goal: _goal, ...options } = project

  return options
}

function optionalNumber(value?: number, minimum = 1) {
  return value === undefined || (Number.isSafeInteger(value) && value >= minimum)
}

export function validCardRules(draft: CardDraft, references: CardReferences) {
  const traits = draft.traits ?? {}
  const buff = traits.equipmentAttachedBuff
  const project = draft.projectOptions
  const summons = project?.uniqueSummons
  const status = summons?.firstPerTurnStatus
  const unitReference = (id?: string) => id === undefined || (typeof id === 'string' && Boolean(id)
    && (!references || references.get(id)?.type === CARD_TYPES.UNIT))

  if (typeof traits !== 'object' || Array.isArray(traits)) return false
  if (traits.selfCostModifier !== undefined && !validStatCostModifier(traits.selfCostModifier)) return false
  if (traits.victoryReason !== undefined && !VICTORY_REASONS.includes(traits.victoryReason)) return false
  if (!unitReference(traits.evolvesOnDeathTo)) return false
  if (![...UNIT_FLAGS.map(key => traits[key]), traits.extraAttackOnCombatKill].every(value => value === undefined || typeof value === 'boolean')) return false
  if (![...UNIT_AMOUNTS.map(key => traits[key]), traits.heroAttackWinGoal].every(value => optionalNumber(value))) return false
  if (buff !== undefined && (!buff || typeof buff !== 'object' || Array.isArray(buff)
    || !optionalNumber(buff.attack, 0) || !optionalNumber(buff.health, 0)
    || (buff.once !== undefined && typeof buff.once !== 'boolean'))) return false
  if ((draft.projectStat === UNIQUE_SUMMONS_STAT) !== Boolean(summons)) return false
  if (project === undefined) return true
  if (draft.type !== CARD_TYPES.PROJECT || !project || typeof project !== 'object' || Array.isArray(project)) return false
  if (summons !== undefined && (!status || !WORKSHOP_STATUSES.some(id => id === status.status)
    || !Number.isSafeInteger(status.stacks) || status.stacks < 1 || !summons.filter
    || (summons.filter.tag !== undefined && typeof summons.filter.tag !== 'string')
    || (summons.filter.inFormation !== undefined && typeof summons.filter.inFormation !== 'boolean'))) return false

  return unitReference(project.cardId) && validProjectChain(draft.id, project.nextProjectId, references)
    && validConditions(project.completionConditions, references)
    && (project.retroactive === undefined || typeof project.retroactive === 'boolean')
    && (project.statSide === undefined || Object.values(EFFECT_SIDE).includes(project.statSide))
    && optionalNumber(project.boardUnitLimit) && (project.boardUnitLimit ?? 1) <= BATTLE_RULES.BOARD_SLOTS
    && (project.grantTagsToFriendlyUnits === undefined || Array.isArray(project.grantTagsToFriendlyUnits)
      && project.grantTagsToFriendlyUnits.every(tag => typeof tag === 'string' && tag.length > 0))
}
