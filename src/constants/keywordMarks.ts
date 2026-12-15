import { CARD_TAG } from './cards/definition.ts'
import { COMBAT_TAGS } from './battle/rules.ts'

export const LINK_KEYWORD = 'link'
export const DISCARD_AT_TURN_END_KEYWORD = 'discardAtTurnEnd'

export interface KeywordMarkShape {
  outline?: string
  fill?: string
}

export const KEYWORD_MARKS = {
  [COMBAT_TAGS.TAUNT]: { outline: 'M12 3 20 6v6c0 4-3.5 7.2-8 9-4.5-1.8-8-5-8-9V6Z' },
  [COMBAT_TAGS.SHIELD]: { outline: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18ZM12 7a5 5 0 1 0 0 10 5 5 0 1 0 0-10Z' },
  [COMBAT_TAGS.STEALTH]: { outline: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18Z', fill: 'M12 3a9 9 0 0 0 0 18Z' },
  [COMBAT_TAGS.IMMUNE]: { fill: 'M5 5h14v14H5Z' },
  [DISCARD_AT_TURN_END_KEYWORD]: {
    outline: 'M5 3h14M5 21h14M6.5 3v3c0 3 3.5 4.5 5.5 6-2 1.5-5.5 3-5.5 6v3M17.5 3v3c0 3-3.5 4.5-5.5 6 2 1.5 5.5 3 5.5 6v3',
    fill: 'M8 7h8l-4 4ZM7 20l5-4 5 4Z',
  },
  [LINK_KEYWORD]: { outline: 'M10 13a4 4 0 0 0 6 .4l3.5-3.5a4 4 0 0 0-5.7-5.7L11.7 6.3M14 11a4 4 0 0 0-6-.4l-3.5 3.5a4 4 0 0 0 5.7 5.7l2.1-2.1' },
  [CARD_TAG.UNIDENTIFIED]: { outline: 'M8 8a4 4 0 1 1 6 3.5c-1.6.9-2 1.8-2 3.5m0 3.8v.3' },
} satisfies Record<string, KeywordMarkShape>

export type KeywordMarkId = keyof typeof KEYWORD_MARKS
