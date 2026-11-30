import { ART_ZOOM } from '../../constants/artwork.ts'
import { isBoardEvent } from '../../constants/battle/hooks.ts'
import { EFFECT_SIDE } from '../../constants/cards/effects.ts'
import { createAbility, validAbilities } from './effects/abilities.ts'
import { validConditions, validDraftEffects, type DraftEffect } from './effects/effectRules.ts'
import { INLINE_ART_PREFIX } from '../../constants/assets.ts'
import { ABILITY_KIND, CARD_DRAFT_LIMITS, CONTINUOUS_EFFECT, WORKSHOP_ABILITY_FIELD } from '../../constants/workshop.ts'
import { DRAFT_CARD_FACTIONS, DRAFT_CARD_TYPES, type CardDraft, type CardDraftArtwork } from './cardDraft.ts'

const STORAGE_KEY = 'magia-tcg.workshop.cards'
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

export function isArtwork(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false

  const artwork = value as Partial<CardDraftArtwork>
  const crop = artwork.crop

  return typeof artwork.url === 'string' && artwork.url.startsWith(INLINE_ART_PREFIX)
    && typeof crop === 'object' && crop !== null
    && Number.isFinite(crop.x) && crop.x >= 0 && crop.x <= 1
    && Number.isFinite(crop.y) && crop.y >= 0 && crop.y <= 1
    && Number.isFinite(crop.zoom) && crop.zoom >= ART_ZOOM.MIN && crop.zoom <= ART_ZOOM.MAX
}

function isCardDraft(value: unknown): value is CardDraft {
  if (typeof value !== 'object' || value === null) return false

  const card = value as Partial<CardDraft>

  return typeof card.id === 'string' && Boolean(card.id)
    && typeof card.name === 'string' && typeof card.effectText === 'string'
    && (card.collectible === undefined || typeof card.collectible === 'boolean')
    && (card.includedInGame === undefined || typeof card.includedInGame === 'boolean')
    && card.type !== undefined && DRAFT_CARD_TYPES.includes(card.type)
    && card.faction !== undefined && DRAFT_CARD_FACTIONS.includes(card.faction)
    && card.cost !== undefined && Number.isInteger(card.cost) && card.cost >= CARD_DRAFT_LIMITS.MIN_COST
    && card.attack !== undefined && Number.isInteger(card.attack) && card.attack >= CARD_DRAFT_LIMITS.MIN_ATTACK
    && card.health !== undefined && Number.isInteger(card.health) && card.health >= CARD_DRAFT_LIMITS.MIN_HEALTH
    && Array.isArray(card.tags) && card.tags.every(tag => typeof tag === 'string' && tag.length > 0)
    && new Set(card.tags).size === card.tags.length
    && (card.artwork === undefined || isArtwork(card.artwork))
    && (card.projectGoal === undefined || (Number.isSafeInteger(card.projectGoal) && card.projectGoal >= 1))
    && validConditions(card.conditions) && validAbilities(card.abilities, card.type)
}

export function parseWorkshopCard(value: unknown): CardDraft {
  const card = migrateCard(value)

  if (!isCardDraft(card)) throw new Error('Invalid workshop card')

  return { ...card, abilities: card.abilities.map(row =>
    row.kind === ABILITY_KIND.TRIGGERED && isBoardEvent(row.rule.trigger) ? { ...row, kind: ABILITY_KIND.CONTINUOUS } : row) }
}

export function loadWorkshopCards(): CardDraft[] {
  const raw = localStorage.getItem(STORAGE_KEY)

  if (raw === null) return []

  const records: unknown = JSON.parse(raw)

  if (!Array.isArray(records)) throw new Error('Invalid saved workshop card list')

  const cards = records.map(parseWorkshopCard)

  if (new Set(cards.map(card => card.id)).size !== cards.length) throw new Error('Duplicate saved workshop card ID')

  return cards
}

function writeWorkshopCards(cards: CardDraft[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(cards))

  return cards
}

export function saveWorkshopCard(card: CardDraft) {
  if (!isCardDraft(card)) throw new Error('Invalid workshop card')

  const saved = loadWorkshopCards()
  const cards = saved.some(entry => entry.id === card.id)
    ? saved.map(entry => entry.id === card.id ? { ...card, includedInGame: entry.includedInGame } : entry)
    : [...saved, card]

  return writeWorkshopCards(cards)
}

export function setWorkshopCardIncluded(cardId: string, includedInGame: boolean) {
  const cards = loadWorkshopCards()
  const index = cards.findIndex(card => card.id === cardId)

  if (index < 0) throw new Error(`Unknown workshop card: ${cardId}`)

  cards[index] = { ...cards[index], includedInGame }

  return writeWorkshopCards(cards)
}

export function addWorkshopCard(card: CardDraft) {
  const cards = loadWorkshopCards()

  if (cards.some(entry => entry.id === card.id)) return { cards, added: false }

  return { cards: writeWorkshopCards([...cards, card]), added: true }
}

export function deleteWorkshopCard(cardId: string) {
  return writeWorkshopCards(loadWorkshopCards().filter(card => card.id !== cardId))
}
