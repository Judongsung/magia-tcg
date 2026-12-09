import type { CardDefinition } from '../../../game/cards/definition.ts'
import { officialCardsById } from '../../../data/cards/index.ts'
import type { GameText } from '../../../locales/types.ts'
import { createTestBattle, TEST_BATTLE_DECKS } from '../../../game/battle/setup/testBattle.ts'
import { BattleScreen } from '../../battle/BattleScreen.tsx'

const TEST_SPELL_ID = 'tower-research-note'

export function WorkshopBattle({ card, customCards, text, onBack }: {
  card: CardDefinition; customCards: readonly CardDefinition[]; text: GameText; onBack: () => void
}) {
  function createInitial() {
    const state = createTestBattle(TEST_BATTLE_DECKS, customCards)
    const player = state.players[0]
    const spell = officialCardsById.get(TEST_SPELL_ID)!

    player.hand.unshift(
      { instanceId: state.nextInstanceId++, cardId: card.id },
      { instanceId: state.nextInstanceId++, cardId: spell.id },
    )
    player.mana = player.maxMana = Math.max(player.mana, card.cost + spell.cost)

    return state
  }

  return <BattleScreen decks={TEST_BATTLE_DECKS} createInitial={createInitial} text={text}
    subtitle={text.workshopEffects.test} onBack={onBack} />
}
