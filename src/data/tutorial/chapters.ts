import { BATTLE_ACTION, MANA_TOKEN_ID } from '../../constants/battle/rules.ts'
import { TUTORIAL_WIN_ACTION } from '../../constants/tutorial.ts'
import type { PlayerIndex } from '../../game/battle/types.ts'

export type TutorialStep =
  | { id: string; action: typeof BATTLE_ACTION.MANA_TOKEN | typeof BATTLE_ACTION.SUMMON | typeof BATTLE_ACTION.CAST; cardId: string; targetOwner?: PlayerIndex }
  | { id: string; action: typeof BATTLE_ACTION.POWER | typeof BATTLE_ACTION.END_TURN | typeof BATTLE_ACTION.ATTACK | typeof TUTORIAL_WIN_ACTION }

export interface TutorialChapter {
  id: string
  number: number
  mana: number
  enemyHealth?: number
  hand: string[]
  units: { owner: PlayerIndex; slot: number; cardId: string; health?: number }[]
  steps: TutorialStep[]
}

export const TUTORIAL_CHAPTERS: TutorialChapter[] = [
  {
    id: 'mana', number: 1, mana: 1, hand: [MANA_TOKEN_ID, 'emp-guard'], units: [],
    steps: [
      { id: 'token', action: BATTLE_ACTION.MANA_TOKEN, cardId: MANA_TOKEN_ID },
      { id: 'summon', action: BATTLE_ACTION.SUMMON, cardId: 'emp-guard' },
      { id: 'end', action: BATTLE_ACTION.END_TURN },
    ],
  },
  {
    id: 'combat', number: 2, mana: 3, enemyHealth: 20, hand: ['tower-spark'],
    units: [
      { owner: 0, slot: 2, cardId: 'tower-apprentice' },
      { owner: 1, slot: 2, cardId: 'emp-guard', health: 2 },
    ],
    steps: [
      { id: 'remove-taunt', action: BATTLE_ACTION.CAST, cardId: 'tower-spark', targetOwner: 1 },
      { id: 'power', action: BATTLE_ACTION.POWER },
      { id: 'attack', action: BATTLE_ACTION.ATTACK },
    ],
  },
  {
    id: 'lethal', number: 3, mana: 2, enemyHealth: 6, hand: ['emp-incheok-fist'],
    units: [
      { owner: 0, slot: 1, cardId: 'emp-rider' },
      { owner: 0, slot: 3, cardId: 'tower-apprentice' },
    ],
    steps: [
      { id: 'buff', action: BATTLE_ACTION.CAST, cardId: 'emp-incheok-fist', targetOwner: 0 },
      { id: 'lethal-attacks', action: TUTORIAL_WIN_ACTION },
    ],
  },
]
