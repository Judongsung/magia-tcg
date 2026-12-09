import { PLAYER_INDEX } from '../../../constants/battle/rules.ts'
import { createTestBattle } from '../../../game/battle/setup/testBattle.ts'
import type { CardDefinition } from '../../../game/cards/definition.ts'
import type { BattleDecks } from '../../../game/decks/definition.ts'
import type { GameText } from '../../../locales/types.ts'
import { BattleScreen } from '../../battle/BattleScreen.tsx'

export interface WorkshopBattleSetup {
  decks: BattleDecks
  text: GameText
  minimumMana: number
  extraHand: readonly string[]
  customCards?: readonly CardDefinition[]
}

export function WorkshopBattle({ setup, onBack }: { setup: WorkshopBattleSetup; onBack: () => void }) {
  function createInitial() {
    const state = createTestBattle(setup.decks, setup.customCards)
    const player = state.players[PLAYER_INDEX.PLAYER]

    player.hand.unshift(...setup.extraHand.map(cardId => ({ instanceId: state.nextInstanceId++, cardId })))
    player.mana = player.maxMana = Math.max(player.mana, setup.minimumMana)

    return state
  }

  return <BattleScreen decks={setup.decks} text={setup.text} subtitle={setup.text.workshopEffects.test}
    createInitial={createInitial} onBack={onBack} />
}
