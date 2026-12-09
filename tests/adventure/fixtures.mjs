import { CARD_TYPES, DECK_CARD_TAGS } from '../../src/constants/cards/definition.ts'

export const victory = { winner: 0, reason: 'hero-defeated' }
export const unique = card => card.tags.includes(DECK_CARD_TAGS.UNIQUE)
export const lead = card => card.tags.includes(DECK_CARD_TAGS.LEAD)
export const project = card => card.type === CARD_TYPES.PROJECT
