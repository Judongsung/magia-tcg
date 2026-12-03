import { useSyncExternalStore } from 'react'
import { SAMPLE_SCENE, type SampleScene } from '../constants/battle/samples.ts'
import { CARD_TAG } from '../constants/cards/definition.ts'
import { cardsById } from '../data/cards/index.ts'
import { resolveAbilityText } from '../locales/abilityTemplate.ts'
import type { GameText } from '../locales/types.ts'
import { BattleScreen } from '../ui/battle/BattleScreen.tsx'
import { createBattleSample, createTomeBattleSample, SAMPLE_DECKS, TOME_SAMPLE_DECKS } from './battle.ts'
import { createIronMountainSample, IRON_MOUNTAIN_SAMPLE_CARD, IRON_MOUNTAIN_SAMPLE_DECKS,
  IRON_MOUNTAIN_SAMPLE_HERO, registerIronMountainSample, TIME_FREEZE_SAMPLE_CARD } from './ironMountain.ts'

interface BattlePreviewProps {
  scene: SampleScene
  text: GameText
  onBack: () => void
}

export default function BattlePreview({ scene, text, onBack }: BattlePreviewProps) {
  if (scene === SAMPLE_SCENE.IRON_MOUNTAIN) return <IronMountainPreview text={text} onBack={onBack} />

  const tome = scene === SAMPLE_SCENE.FORBIDDEN_TOME
  const pair = tome ? TOME_SAMPLE_DECKS : SAMPLE_DECKS
  const createSample = tome ? createTomeBattleSample : createBattleSample
  const createInitial = scene === SAMPLE_SCENE.OPENING ? undefined : () => createSample(pair)

  return <BattleScreen decks={pair} subtitle={text.battle.preview} createInitial={createInitial} text={text} onBack={onBack} />
}

const STORM_HERO_NAME = '폭풍 그림자'
const TIME_FREEZE_TEXT = { name: '시간 동결', text: '적에게 입힌 피해만큼 비용이 감소합니다. 이 카드를 사용하면 승리합니다.' }
const sampleCardRegistered = () => cardsById.has(IRON_MOUNTAIN_SAMPLE_CARD.id)

function registerSampleCard(onChange: () => void) {
  const unregister = registerIronMountainSample()

  onChange()

  return unregister
}

function IronMountainPreview({ text, onBack }: Omit<BattlePreviewProps, 'scene'>) {
  const ready = useSyncExternalStore(registerSampleCard, sampleCardRegistered)
  const card = IRON_MOUNTAIN_SAMPLE_CARD

  if (!ready) return <p role="status">{text.battle.preview}</p>

  const name = text.keywords[CARD_TAG.IRON_MOUNTAIN].name
  const keywords = card.tags.map(tag => `{${tag}}.`).join(' ')
  const copy = resolveAbilityText({ name, text: keywords }, card, text.keywords, card.id)
  const timeFreeze = resolveAbilityText(TIME_FREEZE_TEXT, TIME_FREEZE_SAMPLE_CARD, text.keywords, TIME_FREEZE_SAMPLE_CARD.id)
  const opponentDeck = IRON_MOUNTAIN_SAMPLE_DECKS[1]
  const sampleText: GameText = {
    ...text,
    cards: { ...text.cards, [card.id]: copy, [TIME_FREEZE_SAMPLE_CARD.id]: timeFreeze },
    heroes: { ...text.heroes, [IRON_MOUNTAIN_SAMPLE_HERO.id]: { name: STORM_HERO_NAME, dialogues: [], power: { name: '', text: '' } } },
    decks: { ...text.decks, [opponentDeck.id]: { ...text.decks[opponentDeck.id], name, heroName: STORM_HERO_NAME } },
  }

  return <BattleScreen decks={IRON_MOUNTAIN_SAMPLE_DECKS} subtitle={text.battle.preview} createInitial={createIronMountainSample}
    hiddenHealthOwner={1} text={sampleText} onBack={onBack} />
}
