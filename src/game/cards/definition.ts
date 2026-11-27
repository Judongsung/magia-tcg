type CardRule = Record<string, unknown>

export interface CardDefinition {
  id: string
  name: string
  faction: string
  type: 'unit' | 'spell' | 'equipment' | 'project'
  cost: number
  text: string
  effects: (CardRule & { type: string })[]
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
