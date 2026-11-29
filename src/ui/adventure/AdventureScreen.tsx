import { DECK_MODE } from '../../constants/decks.ts'
import { useId, useState } from 'react'
import {
  ADVENTURE_HEALTH,
  ADVENTURE_REWARDS,
  ACT_ONE_ENCOUNTERS,
  ENCOUNTER_STAGE,
  ADVENTURE_STEP,
} from '../../constants/adventure.ts'
import { adventureStartingCards } from '../../data/adventure/starting-decks/index.ts'
import { encounterDeck } from '../../game/adventure/encounter.ts'
import { heroes } from '../../data/heroes/index.ts'
import {
  chooseAdventureReward, chooseRestReward, finishAdventureBattle,
  isCardRewardStep, startAdventureRewards, type AdventureRewards,
} from '../../game/adventure/rewards.ts'
import type { AdventureDeck, BattleDecks } from '../../game/decks/definition.ts'
import { deckSize } from '../../game/decks/rules.ts'
import type { HeroDefinition } from '../../game/heroes/definition.ts'
import type { GameText } from '../../locales/types.ts'
import { BattleScreen } from '../battle/BattleScreen.tsx'
import { DeckSidebar } from '../decks/DeckSidebar.tsx'
import { HeroDetails } from '../shared/HeroDetails.tsx'
import { HeroPicker } from '../shared/HeroPicker.tsx'
import { heroesByFaction } from '../shared/factionOrder.ts'
import { RewardPicker } from './RewardPicker.tsx'
import { RestRewardPicker } from './RestRewardPicker.tsx'
import '../battle/free-battle.css'
import './adventure.css'

const PLAYER_DECK_PREFIX = 'adventure-'
const encounters = ACT_ONE_ENCOUNTERS.map(settings => {
  const deck = encounterDeck(settings)
  const hero = heroes.find(entry => entry.id === deck.heroId)

  if (!hero) throw new Error(`Unknown adventure opponent hero: ${deck.heroId}`)

  return { stage: settings.stage, deck, hero }
})

export default function AdventureScreen({ text, onBack }: { text: GameText; onBack: () => void }) {
  const [selectedHero, setSelectedHero] = useState<HeroDefinition | null>(null)
  const [run, setRun] = useState<AdventureRewards | null>(null)
  const [battle, setBattle] = useState<BattleDecks | null>(null)
  const healthTooltipId = useId()
  const hero = selectedHero ?? heroesByFaction[0]
  const labels = text.adventure

  const encounter = encounters[run?.battlesWonThisAct ?? 0]

  if (!hero) throw new Error('No heroes available for adventure')
  if (battle && run) {
    return <BattleScreen decks={battle} text={text} onBack={onBack} subtitle={labels[encounter.stage]}
      onFinish={result => {
        if (result.winner !== 0) {
          onBack()

          return
        }

        setRun(finishAdventureBattle(run, result, encounter.stage === ENCOUNTER_STAGE.BOSS))
        setBattle(null)
      }} />
  }

  const player: AdventureDeck = {
    mode: DECK_MODE.ADVENTURE, id: PLAYER_DECK_PREFIX + hero.id, heroId: hero.id, faction: hero.faction,
    cards: run?.cards ?? adventureStartingCards(hero.id),
    maxHealth: run?.maxHealth ?? ADVENTURE_HEALTH.STARTING,
    openingHandBonus: run?.openingHandBonus,
  }
  const step = run?.step
  const reward = step && isCardRewardStep(step) ? step : null
  const maxPicks = reward ? ADVENTURE_REWARDS[reward.kind].MAX_PICKS : 0
  const healthTip = labels.healthGrowth.replace('{amount}', String(ADVENTURE_HEALTH.PER_VICTORY))
    .replace('{cap}', String(ADVENTURE_HEALTH.CAP))
  let heading = text.freeBattle.chooseHero

  if (step?.kind === ADVENTURE_STEP.BATTLE) heading = labels.opponent
  else if (step?.kind === ADVENTURE_STEP.BETWEEN_ACTS || step?.kind === ADVENTURE_STEP.ENDED) heading = labels.actComplete
  else if (step) heading = labels[step.kind]

  return <main className="adventure-screen">
    <header className="adventure-header">
      <h1>{text.title.roguelike}</h1>
      <button className="menu-button" type="button" onClick={onBack}>{text.title.back}</button>
    </header>
    <div className="free-battle adventure-layout">
      <section className="free-battle__match" aria-label={heading}>
        <h2>{heading}</h2>
        {reward && <span>{labels.rewardLimit.replace('{count}', String(maxPicks))}</span>}
        {!run && <>
          <HeroPicker text={text} selectedId={selectedHero?.id} onSelect={setSelectedHero} />
          <button type="button" className="menu-button adventure-action" disabled={!selectedHero}
            onClick={() => selectedHero && setRun(startAdventureRewards(selectedHero.id))}>{labels.start}</button>
        </>}
        {run && reward && <RewardPicker key={reward.kind} text={text} options={reward.options}
          maxPicks={maxPicks} onConfirm={ids => setRun(chooseAdventureReward(run, ids))} />}
        {run && step?.kind === ADVENTURE_STEP.REST && <RestRewardPicker options={step.options} text={text}
          onConfirm={option => setRun(chooseRestReward(run, option))} />}
        {step?.kind === ADVENTURE_STEP.BATTLE && <>
          <div className="catalog-detail adventure-opponent">
            <p>{labels[encounter.stage]} · {labels.deckCount.replace('{count}', String(deckSize(encounter.deck.cards)))}</p>
            <HeroDetails hero={encounter.hero} deck={encounter.deck} text={text} />
          </div>
          <button type="button" className="menu-button adventure-action"
            onClick={() => setBattle([player, encounter.deck])}>{text.battle.startFromOpening}</button>
        </>}
      </section>
      <DeckSidebar deck={player} sideLabel={run ? text.freeBattle.player : labels.startingDeck} text={text} showPower
        deckDetails={<div className="adventure-health">
          <span tabIndex={0} aria-describedby={healthTooltipId}>{labels.playerHealth.replace('{health}', String(player.maxHealth))}</span>
          <div id={healthTooltipId} className="adventure-health__tip" role="tooltip">{healthTip}</div>
        </div>} />
    </div>
  </main>
}
