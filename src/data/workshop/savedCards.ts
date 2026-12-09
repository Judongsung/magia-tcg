import { officialCards } from '../cards/index.ts'
import { validCardRules } from './cardRules.ts'
import { createDraftLibrary } from './draftLibrary.ts'
import { migrateWorkshopEffects } from './effects/migrateWorkshopEffects.ts'
import { validBoardPosition } from '../../game/cards/validateEffect.ts'
import { ART_ZOOM } from '../../constants/artwork.ts'
import { isBoardEvent } from '../../constants/battle/hooks.ts'
import { EFFECT_SIDE, EFFECT_TARGET } from '../../constants/cards/effects.ts'
import { createAbility, validAbilities } from './effects/abilities.ts'
import { WORKSHOP_PROJECT_STATS } from './effects/effectSpecs.ts'
import { validConditions, validDraftEffects } from './effects/effectValidation.ts'
import type { DraftEffect } from './effects/effectDraft.ts'
import { INLINE_ART_PREFIX } from '../../constants/assets.ts'
import { GAME_STORAGE_PREFIX } from '../../constants/storage.ts'
import { ABILITY_KIND, CARD_DRAFT_LIMITS, CONTINUOUS_EFFECT, WORKSHOP_ABILITY_FIELD } from '../../constants/workshop.ts'
import { validCardAbilities, workshopCardReferences, DRAFT_CARD_FACTIONS, DRAFT_CARD_TYPES, type CardDraft, type CardDraftArtwork } from './cardDraft.ts'

const OFFICIAL_ART = new Set(officialCards.flatMap(card => card.artUrl ? [card.artUrl] : []))
const STORAGE_KEY = `${GAME_STORAGE_PREFIX}workshop.cards`
const STORED_FIELD = { KIND: 'kind', LEGACY_DELTA: 'delta', ABILITIES: 'abilities' } as const

interface LegacyCard extends Omit<CardDraft, 'abilities'> {
  effectRows?: DraftEffect[]
  costAura?: { side: typeof EFFECT_SIDE[keyof typeof EFFECT_SIDE]; type: CardDraft['type']; reduction: number; template?: string }
  exileOnDeath?: boolean
}

function migrateContinuousEffect(row: unknown): unknown {
  if (!row || typeof row !== 'object' || !(STORED_FIELD.KIND in row) || row.kind !== ABILITY_KIND.CONTINUOUS) return row
  if (!(STORED_FIELD.LEGACY_DELTA in row) || typeof row.delta !== 'number') return row
  if (WORKSHOP_ABILITY_FIELD.EFFECT in row || WORKSHOP_ABILITY_FIELD.RULE in row) return row

  const { delta, ...fields } = row

  return { ...fields, effect: delta < 0 ? CONTINUOUS_EFFECT.COST_DECREASE : CONTINUOUS_EFFECT.COST_INCREASE, amount: Math.abs(delta) }
}

function migrateCard(value: unknown): unknown {
  if (!value || typeof value !== 'object') return value
  if (STORED_FIELD.ABILITIES in value) return Array.isArray(value.abilities) ? { ...value, abilities: value.abilities.map(migrateContinuousEffect) } : value

  const { effectRows, costAura, exileOnDeath, ...fields } = value as LegacyCard

  if (!validDraftEffects(effectRows, fields.type) || (exileOnDeath !== undefined && typeof exileOnDeath !== 'boolean')) return value
  if (costAura !== undefined && (!costAura || !Number.isSafeInteger(costAura.reduction) || costAura.reduction < 1)) return value

  const abilities: CardDraft['abilities'] = (effectRows ?? []).map(row => ({ ...row, kind: ABILITY_KIND.TRIGGERED }))
  function legacyId(kind: string) {
    let id = fields.id + '/' + kind

    while (abilities.some(row => row.id === id)) id += '_'

    return id
  }

  if (costAura) abilities.push({ ...createAbility.continuous(legacyId(ABILITY_KIND.CONTINUOUS)),
    side: costAura.side, type: costAura.type, amount: costAura.reduction, template: costAura.template })
  if (exileOnDeath) abilities.push(createAbility.replacement(legacyId(ABILITY_KIND.REPLACEMENT)))

  return { ...fields, abilities }
}

export function isArtwork(value: unknown, allowOfficialCard = false): boolean {
  if (typeof value !== 'object' || value === null) return false

  const artwork = value as Partial<CardDraftArtwork>
  const crop = artwork.crop

  return typeof artwork.url === 'string' && (artwork.url.startsWith(INLINE_ART_PREFIX) || allowOfficialCard && OFFICIAL_ART.has(artwork.url))
    && typeof crop === 'object' && crop !== null
    && Number.isFinite(crop.x) && crop.x >= 0 && crop.x <= 1
    && Number.isFinite(crop.y) && crop.y >= 0 && crop.y <= 1
    && Number.isFinite(crop.zoom) && crop.zoom >= ART_ZOOM.MIN && crop.zoom <= ART_ZOOM.MAX
}

function isCardDraft(value: unknown): value is CardDraft {
  if (typeof value !== 'object' || value === null) return false

  const card = value as Partial<CardDraft>

  return typeof card.id === 'string' && Boolean(card.id)
    && (card.designatedSlot === undefined || validBoardPosition(card.designatedSlot))
    && typeof card.name === 'string' && typeof card.effectText === 'string'
    && (card.description === undefined || typeof card.description === 'string')
    && validConditions(card.admissionConditions, null)
    && (card.preventLethalOnce === undefined || typeof card.preventLethalOnce === 'boolean')
    && (card.equip === undefined || (card.equip?.target === EFFECT_TARGET.CHOSEN_FRIENDLY_UNIT
      && [card.equip.attack, card.equip.health].every(stat => stat === undefined || Number.isSafeInteger(stat))
      && (card.equip.filter === undefined || (card.equip.filter && typeof card.equip.filter === 'object'
        && (card.equip.filter.tag === undefined || typeof card.equip.filter.tag === 'string')))
      && (card.equip.grantTags === undefined || (Array.isArray(card.equip.grantTags) && card.equip.grantTags.every(tag => typeof tag === 'string')))))
    && (card.collectible === undefined || typeof card.collectible === 'boolean')
    && (card.includedInGame === undefined || typeof card.includedInGame === 'boolean')
    && card.type !== undefined && DRAFT_CARD_TYPES.includes(card.type)
    && card.faction !== undefined && DRAFT_CARD_FACTIONS.includes(card.faction)
    && card.cost !== undefined && Number.isInteger(card.cost) && card.cost >= CARD_DRAFT_LIMITS.MIN_COST
    && card.attack !== undefined && Number.isInteger(card.attack) && card.attack >= CARD_DRAFT_LIMITS.MIN_ATTACK
    && card.health !== undefined && Number.isInteger(card.health) && card.health >= CARD_DRAFT_LIMITS.MIN_HEALTH
    && Array.isArray(card.tags) && card.tags.every(tag => typeof tag === 'string' && tag.length > 0)
    && new Set(card.tags).size === card.tags.length
    && (card.artwork === undefined || isArtwork(card.artwork, true))
    && (card.projectStat === undefined || WORKSHOP_PROJECT_STATS.some(stat => stat === card.projectStat))
    && (card.projectGoal === undefined || (Number.isSafeInteger(card.projectGoal) && card.projectGoal >= 1))
    && validCardRules(card as CardDraft, null)
    && validConditions(card.conditions, null) && validAbilities(card.abilities, card.type, null)
}

export function parseWorkshopCard(value: unknown): CardDraft {
  const card = migrateCard(migrateWorkshopEffects(value))

  if (!isCardDraft(card)) throw new Error('Invalid workshop card')

  return { ...card, abilities: card.abilities.map(row =>
    row.kind === ABILITY_KIND.TRIGGERED && isBoardEvent(row.rule.trigger) ? { ...row, kind: ABILITY_KIND.CONTINUOUS } : row) }
}

const library = createDraftLibrary(STORAGE_KEY, parseWorkshopCard)
export const loadWorkshopCards = library.list

export function saveWorkshopCard(card: CardDraft) {
  if (!isCardDraft(card)) throw new Error('Invalid workshop card')

  const references = workshopCardReferences([...library.list().entries, card])

  if (!validCardAbilities(card, references)) throw new Error('Invalid workshop card abilities')

  return library.update(card.id, previous => previous ? { ...card, includedInGame: previous.includedInGame } : card)
}

export function setWorkshopCardIncluded(cardId: string, includedInGame: boolean) {
  return library.update(cardId, card => {
    if (!card) throw new Error(`Unknown workshop card: ${cardId}`)

    return { ...card, includedInGame }
  })
}

export function addWorkshopCard(card: CardDraft) {
  const draft = parseWorkshopCard(card)
  const cards = library.update(draft.id, previous => previous ?? draft)

  return { cards, added: cards.includes(draft) }
}

export function deleteWorkshopCard(cardId: string) {
  return library.update(cardId, () => undefined)
}
