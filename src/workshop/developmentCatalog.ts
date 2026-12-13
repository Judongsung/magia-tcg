import { validProjectChain } from '../game/cards/projectLinks.ts'
import { validStatCostModifier } from '../game/cards/costModifier.ts'
import { CARD_TYPES } from '../constants/cards/definition.ts'
import { AURA_TYPE, EFFECT_SIDE, EFFECT_TARGET } from '../constants/cards/effects.ts'
import { DEVELOPMENT_UPDATE } from '../constants/development.ts'
import { FACTION_ORDER, OFFICIAL_CARD_FACTIONS } from '../constants/factions.ts'
import { CARD_DRAFT_LIMITS } from '../constants/workshop.ts'
import { validBoardPosition, validConditionRows, validDefinitionEffects, validTargetLinks } from '../game/cards/validateEffect.ts'
import type { CardDefinition } from '../game/cards/definition.ts'
import type { HeroDefinition } from '../game/heroes/definition.ts'
import type { GameText } from '../locales/types.ts'

export type CardCopy = Omit<GameText['cards'][string], 'keywordIds'>
export type HeroCopy = GameText['heroes'][string]

export type CardSource = { type: typeof DEVELOPMENT_UPDATE.CARD; definition: CardDefinition; copy: CardCopy }
export type HeroSource = { type: typeof DEVELOPMENT_UPDATE.HERO; definition: HeroDefinition; copy: HeroCopy }
export type CatalogSource = CardSource | HeroSource
export type CatalogEntry = CatalogSource & { revision: string }
export type CatalogUpdate = CatalogSource & { revision: string | null }

export interface DevelopmentCatalog {
  cards: (CardSource & { revision: string })[]
  heroes: (HeroSource & { revision: string })[]
}

const CATALOG_ID = /^[a-z0-9][a-z0-9-]{0,95}$/
const ID_SUFFIX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const CARD_FACTIONS = new Set(OFFICIAL_CARD_FACTIONS)
const CARD_REFERENCE_FIELDS = new Set(['cardId', 'excludeCardId', 'toCardId', 'nextProjectId', 'evolvesOnDeathTo'])
const CARD_REFERENCE_LIST = 'cardIds'

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isWholeNumber(value: unknown, minimum: number) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum
}

function validProject(rule: unknown) {
  if (!isRecord(rule)) return false

  return typeof rule.stat === 'string' && isWholeNumber(rule.goal, 1)
    && (rule.statSide === undefined || rule.statSide === EFFECT_SIDE.FRIENDLY || rule.statSide === EFFECT_SIDE.ENEMY)
    && (rule.nextProjectId === undefined || typeof rule.nextProjectId === 'string' && CATALOG_ID.test(rule.nextProjectId))
}

function validModifierLists(source: Record<string, unknown>) {
  return [source.valueModifiers, source.costModifiers].every(entries =>
    entries === undefined || (Array.isArray(entries) && entries.every(isRecord)))
    && (source.positionBonuses === undefined || (Array.isArray(source.positionBonuses) && source.positionBonuses.every(bonus =>
      isRecord(bonus) && validBoardPosition(bonus.slot ?? source.designatedSlot))))
}

function validCardShape(definition: Record<string, unknown>, copy: Record<string, unknown>, report?: (detail: string) => void) {
  const cardType = Object.values(CARD_TYPES).find(type => type === definition.type)

  return cardType !== undefined && isWholeNumber(definition.cost, CARD_DRAFT_LIMITS.MIN_COST)
    && (definition.selfCostModifier === undefined || validStatCostModifier(definition.selfCostModifier))
    && Array.isArray(definition.tags) && definition.tags.every(tag => typeof tag === 'string')
    && (definition.artUrl === undefined || typeof definition.artUrl === 'string')
    && (definition.designatedSlot === undefined || validBoardPosition(definition.designatedSlot))
    && (definition.type !== CARD_TYPES.UNIT || (isWholeNumber(definition.attack, CARD_DRAFT_LIMITS.MIN_ATTACK)
      && isWholeNumber(definition.health, CARD_DRAFT_LIMITS.MIN_HEALTH)))
    && (definition.type !== CARD_TYPES.EQUIPMENT || (isRecord(definition.equip) && typeof definition.equip.target === 'string'))
    && (definition.type !== CARD_TYPES.PROJECT || (validProject(definition.project) && isRecord(copy.project) && typeof copy.project.name === 'string'))
    && (definition.collectible === undefined || typeof definition.collectible === 'boolean')
    && validModifierLists(definition) && validConditionRows(definition.conditions) && validConditionRows(definition.admissionConditions)
    && (definition.auras === undefined || Array.isArray(definition.auras)
      && definition.auras.every(aura => isRecord(aura) && validConditionRows(aura.conditions)))
    && validDefinitionEffects(definition.effects, definition.id + '.effects', report, cardType) && typeof copy.text === 'string'
}

function validHeroShape(definition: Record<string, unknown>, copy: Record<string, unknown>, report?: (detail: string) => void) {
  const { power } = definition
  const powerCopy = copy.power

  return typeof definition.faction === 'string' && FACTION_ORDER.includes(definition.faction) && isWholeNumber(definition.maxHealth, 1)
    && isRecord(power) && isWholeNumber(power.cost, CARD_DRAFT_LIMITS.MIN_COST) && validDefinitionEffects(power.effects, definition.id + '.power.effects', report) && validConditionRows(power.conditions)
    && (power.passive === undefined || (isRecord(power.passive) && validModifierLists(power.passive) && validDefinitionEffects(power.passive.effects, definition.id + '.power.passive.effects', report)
      && (power.passive.auras === undefined || Array.isArray(power.passive.auras) && power.passive.auras.every(aura =>
        isRecord(aura) && aura.type === AURA_TYPE.GRANT_TAG && aura.target === EFFECT_TARGET.FRIENDLY_UNITS
        && typeof aura.tag === 'string' && Boolean(aura.tag) && (aura.filter === undefined || isRecord(aura.filter))
        && validConditionRows(aura.conditions)))))
    && (definition.opponentOnly === undefined || typeof definition.opponentOnly === 'boolean')
    && (definition.portraitUrl === undefined || typeof definition.portraitUrl === 'string')
    && isRecord(powerCopy) && typeof powerCopy.name === 'string' && typeof powerCopy.text === 'string'
    && (powerCopy.passiveText === undefined || typeof powerCopy.passiveText === 'string')
    && Array.isArray(copy.dialogues) && copy.dialogues.every(line => typeof line === 'string')
}

export function parseCatalogSource(type: unknown, definition: unknown, copy: unknown, report?: (detail: string) => void): CatalogSource | undefined {
  if (!isRecord(definition) || !isRecord(copy) || typeof definition.id !== 'string' || !CATALOG_ID.test(definition.id)
    || typeof definition.faction !== 'string' || !CARD_FACTIONS.has(definition.faction) || typeof copy.name !== 'string') return

  const valid = type === DEVELOPMENT_UPDATE.CARD ? validCardShape(definition, copy, report)
    : type === DEVELOPMENT_UPDATE.HERO && validHeroShape(definition, copy, report)

  if (valid) return { type, definition, copy } as CatalogSource
}

// Keep incomplete drafts editable while preventing broken references from reaching a battle.
export function validCatalogLinks(source: CatalogSource, cards: DevelopmentCatalog['cards']) {
  if (source.type === DEVELOPMENT_UPDATE.HERO) {
    const { power } = source.definition

    return validTargetLinks(power.effects) && validTargetLinks(power.passive?.effects ?? [])
  }
  const card = source.definition
  const nextId = card.project?.nextProjectId

  return validTargetLinks(card.effects) && (nextId === undefined
    || validProjectChain(card.id, nextId, new Map(cards.map(entry => [entry.definition.id, entry.definition]))))
}

export function canSaveCatalogSource(source: CatalogSource) {
  if (!source.copy.name.trim()) return false

  return source.type === DEVELOPMENT_UPDATE.CARD
    ? source.definition.type !== CARD_TYPES.PROJECT || Boolean(source.copy.project?.name.trim())
    : Boolean(source.copy.power.name.trim() && (!source.definition.power.passive || source.copy.power.passiveText?.trim()))
}

export function officialCatalogId(prefix: string, suffix: string) {
  const id = prefix + suffix

  if (ID_SUFFIX.test(suffix) && CATALOG_ID.test(id)) return id
}

export function reidentifyCatalogSource(source: CatalogSource, id: string): CatalogSource {
  if (source.type === DEVELOPMENT_UPDATE.HERO) return { ...source, definition: { ...source.definition, id } }

  const oldId = source.definition.id
  const remap = (value: unknown) => value === oldId ? id : value
  const definition = JSON.parse(JSON.stringify({ ...source.definition, id }, (key, value: unknown) => {
    if (CARD_REFERENCE_FIELDS.has(key)) return remap(value)
    if (key === CARD_REFERENCE_LIST && Array.isArray(value)) return value.map(remap)

    return value
  })) as CardDefinition

  return { ...source, definition }
}
