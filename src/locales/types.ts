import type { CardDefinition } from '../game/cards/definition.ts'
import type { DeckDefinition, DeckIssue } from '../game/decks/definition.ts'

interface NamedText {
  name: string
  text: string
}

interface EffectText {
  text?: string
  options?: Record<string, { name: string; text?: string }>
}

export interface AbilityText extends NamedText {
  effects?: Record<string, EffectText>
}

export interface GameText {
  freeBattle: {
    player: string; opponent: string; change: string; edit: string; viewCards: string
    prevPage: string; nextPage: string; addDeck: string
    chooseHero: string; deckName: string; newDeckName: string; editedDeckName: string
    cardCount: string; versus: string; noDecks: string
    done: string; removeCard: string; saveError: string; loadError: string; issues: Record<DeckIssue, string>
  }
  decks: Record<string, { name: string; playstyle: string; archetypeTags: string[]; heroName?: string }>
  deckDifficulties: Record<DeckDefinition['difficulty'], string>
  catalog: {
    name: string; faction: string; all: string; factions: Record<string, string>
    enlargeArt: string; closeArt: string; mana: string; common: string; collectible: string
    generated: string; noEffect: string; keywords: string; recipes: string; noRecipes: string
  }
  cardFrame: {
    types: Record<CardDefinition['type'], string>
    cost: string
    attack: string
    health: string
    tags: Record<string, string>
  }
  title: {
    name: string
    start: string
    roguelike: string
    freeBattle: string
    previous: string
    help: string
    encyclopedia: string
    settings: string
    startNotice: string
    helpText: string
    largeText: string
    back: string
  }
  keywords: Record<string, NamedText>
  cards: Record<string, AbilityText & { project?: { name: string } }>
  heroes: Record<string, { name: string; dialogues: string[]; power: AbilityText }>
  battle: Record<string, string>
}
