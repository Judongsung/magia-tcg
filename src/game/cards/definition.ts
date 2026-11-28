import type { CARD_TYPES } from '../../constants/cards.ts'

type CardRule = Record<string, unknown>

export interface CardEffect extends CardRule {
  type: string
  trigger?: string
  amount?: number
  drawOnSuccess?: number
  attack?: number
  health?: number
  targetKey?: string
  optionalTarget?: boolean
  cardId?: string
  cardIds?: string[]
  zone?: string
  side?: string
  to?: string
  fromZones?: string[]
  fallbackDraw?: number
  costReduction?: number
  minimumCost?: number
  oncePerGameKey?: string
  filter?: CardRule & { tag?: string; type?: string; collectible?: boolean }
  choiceId?: string
  textKey?: string
  target?: string
  secondaryTarget?: string
  options?: (CardRule & { id: string; effects: CardEffect[] })[]
  branches?: (CardRule & { effects: CardEffect[] })[]
}

export interface CardDefinition {
  id: string
  faction: string
  type: (typeof CARD_TYPES)[keyof typeof CARD_TYPES]
  cost: number
  effects: CardEffect[]
  tags: string[]
  artUrl?: string
  artCrop?: { x: number; y: number; zoom: number }
  attack?: number
  health?: number
  project?: CardRule
  equip?: CardRule
  auras?: CardRule[]
  conditions?: CardRule[]
  admissionConditions?: CardRule[]
  additionalCosts?: CardRule[]
  costModifiers?: CardRule[]
  collectible?: boolean
  token?: boolean
  [mechanic: string]: unknown
}
