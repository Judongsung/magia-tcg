import type { CardDefinition } from '../../game/cards/definition.ts'
import { cardsById } from '../../data/cards/index.ts'
import type { GameText } from '../../locales/types.ts'
import { createBattleSample, SAMPLE_DECKS } from '../../samples/battle.ts'
import { BattleScreen } from '../battle/BattleScreen.tsx'

const TEST_SPELL_ID = 'tower-research-note'

export function WorkshopBattle({ card, text, onBack }: { card: CardDefinition; text: GameText; onBack: () => void }) {
  function createInitial() {
    const state = createBattleSample(SAMPLE_DECKS)
    const player = state.players[0]
    const spell = cardsById.get(TEST_SPELL_ID)!

    player.hand.unshift(
      { instanceId: state.nextInstanceId++, cardId: card.id },
      { instanceId: state.nextInstanceId++, cardId: spell.id },
    )
    player.mana = player.maxMana = Math.max(player.mana, card.cost + spell.cost)

    return state
  }

  return <BattleScreen decks={SAMPLE_DECKS} createInitial={createInitial} text={text}
    subtitle={text.workshopEffects.test} onBack={onBack} />
}
