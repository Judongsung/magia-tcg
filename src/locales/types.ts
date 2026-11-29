import type { CardDefinition } from '../game/cards/definition.ts'
import type { DeckDefinition, DeckIssue } from '../game/decks/definition.ts'
import type { RestReward } from '../game/adventure/rewards.ts'

export type RuleTextPart = string | { keywordId: string; name: string }

interface NamedText {
  name: string
  text: string
  textParts?: RuleTextPart[]
}

interface EffectText {
  text?: string
  textParts?: RuleTextPart[]
  options?: Record<string, { name: string; text?: string; nameParts?: RuleTextPart[]; textParts?: RuleTextPart[] }>
}

export interface AbilityText extends NamedText {
  effects?: Record<string, EffectText>
}

export interface GameText {
  adventure: { start: string; lead: string; cards: string; confirm: string; rewardLimit: string; opponent: string; startingDeck: string
    firstBattle: string; secondBattle: string; elite: string; boss: string; actComplete: string; claimReward: string; deckCount: string
    rest: string; unique: string; remove: string; playerHealth: string; healthGrowth: string; uniqueUnavailable: string
    restRewards: Record<RestReward, NamedText> }
  tutorial: {
    title: string; chapter: string; progress: string; start: string; replay: string; completed: string; unfinished: string
    chapterComplete: string; list: string; next: string; leave: string; restart: string; hint: string
    reset: string; confirmReset: string; readError: string; saveError: string
    chapters: Record<string, { title: string; subtitle: string; steps: Record<string, { title: string; text: string; hint: string }> }>
  }
  freeBattle: {
    player: string; opponent: string; change: string; edit: string; viewCards: string
    presets: string; userDecks: string; deckGroup: string; reorder: string; addDeck: string
    chooseHero: string; deckName: string; newDeckName: string; editedDeckName: string
    cardCount: string; versus: string; noDecks: string; hiddenDeck: string
    done: string; removeCard: string; saveError: string; loadError: string; issues: Record<DeckIssue, string>
  }
  decks: Record<string, { name: string; playstyle: string; archetypeTags: string[]; heroName?: string }>
  deckDifficulties: Record<DeckDefinition['difficulty'], string>
  catalog: {
    name: string; heroes: string; faction: string; all: string; factions: Record<string, string>
    search: string; showGenerated: string; noMatches: string
    enlargeArt: string; closeArt: string; zoomIn: string; zoomOut: string; zoomLevel: string
    mana: string; common: string; collectible: string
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
    tutorial: string
    encyclopedia: string
    settings: string
    largeText: string
    back: string
  }
  keywords: Record<string, NamedText>
  cards: Record<string, AbilityText & { keywordIds: string[]; project?: { name: string } }>
  heroes: Record<string, { name: string; dialogues: string[]; power: AbilityText }>
  battle: Record<string, string>
}
