import { SAMPLE_SCENE, type SampleScene } from '../constants/battle/samples.ts'
import type { BattleDecks } from '../game/decks/definition.ts'
import type { GameText } from '../locales/types.ts'
import { BattleScreen } from '../ui/battle/BattleScreen.tsx'
import { createBattleSample, createTomeBattleSample, SAMPLE_DECKS, TOME_SAMPLE_DECKS } from './battle.ts'

interface BattlePreviewProps {
  decks?: BattleDecks
  scene: SampleScene
  text: GameText
  onBack: () => void
}

export default function BattlePreview({ decks, scene, text, onBack }: BattlePreviewProps) {
  const tome = scene === SAMPLE_SCENE.FORBIDDEN_TOME
  const pair = decks ?? (tome ? TOME_SAMPLE_DECKS : SAMPLE_DECKS)
  const createSample = tome ? createTomeBattleSample : createBattleSample
  const createInitial = scene === SAMPLE_SCENE.OPENING ? undefined : () => createSample(pair)

  return <BattleScreen decks={pair} subtitle={text.battle.preview} createInitial={createInitial} text={text} onBack={onBack} />
}
