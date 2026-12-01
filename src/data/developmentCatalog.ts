import type { DEVELOPMENT_UPDATE } from '../constants/development.ts'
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
