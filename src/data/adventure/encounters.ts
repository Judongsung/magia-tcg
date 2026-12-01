import { ENCOUNTER_STAGE } from '../../constants/adventure.ts'
import { PRESET_DECK_ID } from '../../constants/decks.ts'
import type { AdventureDeck } from '../../game/decks/definition.ts'
import nielsBohrDeck from './opponent-decks/act-one-elite-niels-bohr.json' with { type: 'json' }

export type AdventureEncounter = {
  stage: (typeof ENCOUNTER_STAGE)[keyof typeof ENCOUNTER_STAGE]
  maxHealth: number
} & (
  | { presetId: string; deckSize: number; priorityCards?: readonly string[]; deck?: never }
  | { deck: Pick<AdventureDeck, 'id' | 'heroId' | 'faction' | 'cards'>; presetId?: never; deckSize?: never; priorityCards?: never }
)

export const ACT_ONE_ENCOUNTERS: readonly AdventureEncounter[] = [
  {
    stage: ENCOUNTER_STAGE.FIRST_BATTLE,
    presetId: PRESET_DECK_ID.EMPIRE,
    deckSize: 15,
    maxHealth: 15,
    priorityCards: [
      'emp-recruit',
      'emp-formation-trainee',
      'emp-guard',
      'emp-smith',
      'emp-rider',
      'emp-blade',
      'emp-guard-rotation',
      'emp-command',
    ],
  },
  {
    stage: ENCOUNTER_STAGE.SECOND_BATTLE,
    presetId: PRESET_DECK_ID.PRINCIPIA_AUTOMATA,
    deckSize: 20,
    maxHealth: 20,
    priorityCards: ['principia-prototype-drone', 'principia-modular-frame', 'principia-assembly-line'],
  },
  { stage: ENCOUNTER_STAGE.ELITE, deck: nielsBohrDeck, maxHealth: 25 },
  { stage: ENCOUNTER_STAGE.BOSS, presetId: PRESET_DECK_ID.HELLFIRE_ABRAHAM, deckSize: 30, maxHealth: 30 },
]
