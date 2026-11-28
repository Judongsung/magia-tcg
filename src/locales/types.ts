import type { CardDefinition } from '../game/cards/definition.ts'

export interface NamedText {
  name: string
  text: string
}

export interface EffectText {
  text?: string
  options?: Record<string, { name: string; text?: string }>
}

export interface AbilityText extends NamedText {
  effects?: Record<string, EffectText>
}

export interface GameText {
  catalog: { name: string; faction: string; showEffects: string; factions: Record<string, string> }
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
