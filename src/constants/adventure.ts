export const ADVENTURE_ACT_COUNT = 3
export const ADVENTURE_HEALTH = { starting: 15, perVictory: 5, cap: 30, bonus: 5 } as const
export const REST_AFTER_VICTORIES = 2
export const OPENING_HAND_REWARD = 1
export const REST_REWARDS = ['health', 'openingHand', 'cards', 'foreign', 'remove', 'unique'] as const

export interface AdventureEncounter {
  stage: 'firstBattle' | 'secondBattle' | 'elite' | 'boss'
  presetId: string
  deckSize: number
  maxHealth: number
  priorityCards?: readonly string[]
}

export const ACT_ONE_ENCOUNTERS: readonly AdventureEncounter[] = [
  {
    stage: 'firstBattle', presetId: 'deck-empire', deckSize: 15, maxHealth: 15,
    priorityCards: ['emp-recruit', 'emp-formation-trainee', 'emp-guard', 'emp-smith', 'emp-rider', 'emp-blade', 'emp-guard-rotation', 'emp-command'],
  },
  {
    stage: 'secondBattle', presetId: 'deck-principia-automata', deckSize: 20, maxHealth: 20,
    priorityCards: ['principia-prototype-drone', 'principia-modular-frame', 'principia-assembly-line'],
  },
  { stage: 'elite', presetId: 'deck-suwume', deckSize: 25, maxHealth: 25 },
  { stage: 'boss', presetId: 'hellfire-abraham', deckSize: 30, maxHealth: 30 },
]

export const ADVENTURE_REWARDS = {
  lead: { offer: 3, pick: 1 },
  cards: { offer: 10, pick: 3, extraUniquePercent: 1 },
  remove: { offer: 10, pick: 2 },
  unique: { offer: 5, pick: 1 },
} as const
