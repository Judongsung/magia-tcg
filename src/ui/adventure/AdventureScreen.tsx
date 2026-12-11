import { DECK_MODE } from '../../constants/decks.ts'
import { useId, useRef, useState } from 'react'
import {
  ADVENTURE_HEALTH,
  ADVENTURE_REWARDS,
  ADVENTURE_STEP,
} from '../../constants/adventure.ts'
import { ACT_ONE_ENCOUNTERS } from '../../game/adventure/encounters.ts'
import { adventureHeroes, adventureStartingCards } from '../../catalog/adventure/starting-decks/index.ts'
import type { AdventureCheckpoint } from '../../storage/adventure/save.ts'
import { encounterDeck } from '../../game/adventure/encounter.ts'
import { findHero } from '../../game/heroes/registry.ts'
import {
  chooseAdventureReward, chooseRestReward, finishAdventureBattle,
  isCardRewardStep, startAdventureRewards, type AdventureRewards,
} from '../../game/adventure/rewards.ts'
import { randomSeed } from '../../game/battle/random.ts'
import { createBattle } from '../../game/battle/index.ts'
import type { BattleResult } from '../../game/battle/types.ts'
import type { AdventureDeck, BattleDecks } from '../../game/decks/definition.ts'
import { deckSize } from '../../game/decks/rules.ts'
import type { HeroDefinition } from '../../game/heroes/definition.ts'
import type { GameText } from '../../locales/types.ts'
import { BattleScreen } from '../battle/BattleScreen.tsx'
import { DeckSidebar } from '../decks/sidebar/DeckSidebar.tsx'
import { HeroDetails } from '../heroes/HeroDetails.tsx'
import { HeroPicker } from '../heroes/HeroPicker.tsx'
import { factionOrder } from '../shared/factionOrder.ts'
import { AdventureProgress } from './AdventureProgress.tsx'
import { RewardPicker } from './RewardPicker.tsx'
import { RestRewardPicker } from './RestRewardPicker.tsx'
import './adventure.css'

const PLAYER_DECK_PREFIX = 'adventure-'
const heroOptions = adventureHeroes.toSorted(factionOrder)
const encounters = ACT_ONE_ENCOUNTERS.map(settings => {
  const deck = encounterDeck(settings)
  const hero = findHero(deck.heroId)

  if (!hero) throw new Error(`Unknown adventure opponent hero: ${deck.heroId}`)

  return { stage: settings.stage, deck, hero }
})

export default function AdventureScreen({ text, initialCheckpoint, notice, onCheckpoint, onBack }: {
  text: GameText; initialCheckpoint: AdventureCheckpoint | null; notice?: string
  onCheckpoint: (checkpoint: AdventureCheckpoint | null) => boolean; onBack: () => void
}) {
  const [selectedHero, setSelectedHero] = useState<HeroDefinition | null>(null)
  const [checkpoint, setCheckpoint] = useState(initialCheckpoint)
  const [battleActive, setBattleActive] = useState(Boolean(initialCheckpoint?.battle))
  const pendingResult = useRef<{ next: AdventureCheckpoint | null; saved: boolean } | null>(null)
  const healthTooltipId = useId()
  const run = checkpoint?.run
  const battle = checkpoint?.battle
  const hero = run ? findHero(run.heroId) : selectedHero ?? heroOptions[0]
  const labels = text.adventure
  const encounter = encounters[run?.battlesWonThisAct ?? 0]
  const opponent = battle?.opponent ?? encounter.deck

  if (!hero) throw new Error('No heroes available for adventure')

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

  function advance(next: AdventureRewards) {
    const updated = { run: next }

    if (onCheckpoint(next.step.kind === ADVENTURE_STEP.ENDED ? null : updated)) setCheckpoint(updated)
  }

  function startBattle() {
    if (!run) return
    if (battle) {
      setBattleActive(true)

      return
    }

    const { id, mode, heroId, faction, cards, maxHealth, strategyId, difficulty } = encounter.deck
    const opponentDeck = { id, mode, heroId, faction, cards, maxHealth, difficulty, ...(strategyId && { strategyId }) }
    const updated = { run, battle: { seed: randomSeed(), opponent: opponentDeck } }

    if (onCheckpoint(updated)) {
      setCheckpoint(updated)
      setBattleActive(true)
    }
  }

  function saveBattleResult(result: BattleResult) {
    if (!run || pendingResult.current) return

    const next = result.winner === 0 ? { run: finishAdventureBattle(run, result, encounter.stage) } : null

    pendingResult.current = { next, saved: onCheckpoint(next) }
  }

  function leaveResult() {
    const result = pendingResult.current

    if (!result) return
    if (!result.saved && !onCheckpoint(result.next)) return

    pendingResult.current = null
    setCheckpoint(result.next)
    setBattleActive(false)
    if (!result.next) onBack()
  }

  if (battleActive && battle && run) {
    const decks: BattleDecks = [player, { ...opponent, difficulty: opponent.difficulty ?? encounter.deck.difficulty }]

    return <BattleScreen decks={decks} text={text} onBack={() => setBattleActive(false)} subtitle={labels[encounter.stage]}
      historyContext={{ mode: DECK_MODE.ADVENTURE, runSeed: run.seed, act: run.act, stage: encounter.stage }}
      createInitial={() => createBattle(decks, { seed: battle.seed, deferOpponentChoices: true })}
      headerContent={<>
        <AdventureProgress run={run} encounters={encounters} text={text} />
        {notice && <p role="alert">{notice}</p>}
      </>}
      resultNotice={notice} onResult={saveBattleResult} onFinish={leaveResult} />
  }

  if (step?.kind === ADVENTURE_STEP.BATTLE) heading = labels.opponent
  else if (step?.kind === ADVENTURE_STEP.BETWEEN_ACTS || step?.kind === ADVENTURE_STEP.ENDED) heading = labels.actComplete
  else if (step) heading = labels[step.kind]

  return <main className="adventure-screen">
    <header className="adventure-header">
      <h1>{text.title.roguelike}</h1>
      {run && <AdventureProgress run={run} encounters={encounters} text={text} />}
      <button className="menu-button menu-button--compact" type="button" onClick={onBack}>{text.title.back}</button>
    </header>
    <div className="adventure-layout">
      <section className="adventure-layout__main" aria-label={heading}>
        <h2>{heading}</h2>
        {notice && <p role="alert">{notice}</p>}
        {step?.kind === ADVENTURE_STEP.BETWEEN_ACTS && <p>{labels.actCompleteNotice}</p>}
        {reward && <span>{labels.rewardLimit.replace('{count}', String(maxPicks))}</span>}
        {!run && <>
          <HeroPicker options={heroOptions} text={text} selectedId={selectedHero?.id} onSelect={setSelectedHero} />
          <button type="button" className="menu-button adventure-action" disabled={!selectedHero}
            onClick={() => selectedHero && advance(startAdventureRewards(selectedHero.id))}>{labels.start}</button>
        </>}
        {run && reward && <RewardPicker key={reward.kind} text={text} options={reward.options}
          maxPicks={maxPicks} onConfirm={ids => advance(chooseAdventureReward(run, ids))} />}
        {run && step?.kind === ADVENTURE_STEP.REST && <RestRewardPicker options={step.options} text={text}
          onConfirm={option => advance(chooseRestReward(run, option))} />}
        {step?.kind === ADVENTURE_STEP.BATTLE && <>
          <div className="catalog-detail adventure-opponent">
            <p>{labels[encounter.stage]} · {labels.deckCount.replace('{count}', String(deckSize(opponent.cards)))}</p>
            <HeroDetails hero={findHero(opponent.heroId) ?? encounter.hero} deck={opponent} text={text} />
          </div>
          <button type="button" className="menu-button adventure-action"
            onClick={startBattle}>{text.battle.startFromOpening}</button>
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
