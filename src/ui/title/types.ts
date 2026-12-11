import { TITLE_MENU } from '../../constants/title.ts'
import type { DeckSelection } from '../../storage/decks/selection.ts'

export type TitleMenuItem = (typeof TITLE_MENU)[keyof typeof TITLE_MENU]
export type BattleSetupMode = typeof TITLE_MENU.FREE_BATTLE | typeof TITLE_MENU.CHALLENGE
export interface BattleSetupView {
  mode: BattleSetupMode
  selection?: DeckSelection
}
