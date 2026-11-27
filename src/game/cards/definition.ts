type CardRule = Record<string, unknown>

export interface CardEffect extends CardRule {
  type: string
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
  type: 'unit' | 'spell' | 'equipment' | 'project'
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
  costModifiers?: CardRule[]
  collectible?: boolean
  token?: boolean
  [mechanic: string]: unknown
}
