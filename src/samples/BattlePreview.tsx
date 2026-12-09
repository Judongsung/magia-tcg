import { SAMPLE_SCENE, type SampleScene } from '../constants/battle/samples.ts'
import type { GameText } from '../locales/types.ts'
import { BattleScreen } from '../ui/battle/BattleScreen.tsx'
import { createTestBattle, TEST_BATTLE_DECKS } from '../game/battle/setup/testBattle.ts'
import { createTomeBattleSample, TOME_SAMPLE_DECKS } from './tome.ts'
import { createIronMountainSample, ironMountainPreview } from './ironMountain.ts'

interface BattlePreviewProps {
  scene: SampleScene
  text: GameText
  onBack: () => void
}

export default function BattlePreview({ scene, text, onBack }: BattlePreviewProps) {
  if (scene === SAMPLE_SCENE.IRON_MOUNTAIN) {
    return <BattleScreen decks={ironMountainPreview.decks} createInitial={createIronMountainSample}
      hiddenHealthOwner={ironMountainPreview.hiddenHealthOwner} subtitle={text.battle.preview} text={text} onBack={onBack} />
  }

  const tome = scene === SAMPLE_SCENE.FORBIDDEN_TOME
  const pair = tome ? TOME_SAMPLE_DECKS : TEST_BATTLE_DECKS
  const createSample = tome ? createTomeBattleSample : createTestBattle
  const createInitial = scene === SAMPLE_SCENE.OPENING ? undefined : () => createSample(pair)

  return <BattleScreen decks={pair} subtitle={text.battle.preview} createInitial={createInitial} text={text} onBack={onBack} />
}
