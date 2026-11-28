import type { BattleDecks } from '../game/decks/definition.ts'
import type { GameText } from '../locales/types.ts'
import { BattleScreen } from '../ui/battle/BattleScreen.tsx'
import { createBattleSample, SAMPLE_DECKS } from './battle.ts'

interface BattlePreviewProps {
  decks?: BattleDecks
  fromOpening: boolean
  text: GameText
  onBack: () => void
}

export default function BattlePreview({ decks = SAMPLE_DECKS, fromOpening, text, onBack }: BattlePreviewProps) {
  return <BattleScreen decks={decks} subtitle={text.battle.preview} createInitial={fromOpening ? undefined : () => createBattleSample(decks)}
    text={text} onBack={onBack} />
}
