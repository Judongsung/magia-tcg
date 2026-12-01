import { useState } from 'react'
import { ADVENTURE_FIRST_ACT } from '../../constants/adventure.ts'
import { DECK_DIFFICULTY } from '../../constants/decks.ts'
import { ACT_ONE_ENCOUNTERS, type AdventureEncounter } from '../../data/adventure/encounters.ts'
import { decks } from '../../data/decks/index.ts'
import { heroes } from '../../data/heroes/index.ts'
import { encounterDeck } from '../../game/adventure/encounter.ts'
import { battleHeroHealth, type BattleDeck } from '../../game/decks/definition.ts'
import { deckSize } from '../../game/decks/rules.ts'
import type { GameText } from '../../locales/types.ts'
import { DeckHeroArt } from '../decks/DeckHeroArt.tsx'
import { DeckPicker } from '../decks/DeckPicker.tsx'
import { DeckSidebar } from '../decks/DeckSidebar.tsx'
import { deckName } from '../decks/deckName.ts'
import { FilterTabs } from '../shared/FilterTabs.tsx'
import './opponent-decks.css'

const OPPONENT_GROUP = { ADVENTURE: 'adventure', HELLFIRE: 'hellfire' } as const
type OpponentGroup = (typeof OPPONENT_GROUP)[keyof typeof OPPONENT_GROUP]

interface OpponentEntry {
  deck: BattleDeck
  stage?: AdventureEncounter['stage']
}

const OPPONENTS: Record<OpponentGroup, readonly OpponentEntry[]> = {
  [OPPONENT_GROUP.ADVENTURE]: ACT_ONE_ENCOUNTERS.map(encounter => ({
    deck: encounterDeck(encounter), stage: encounter.stage,
  })),
  [OPPONENT_GROUP.HELLFIRE]: decks.filter(deck => deck.hellfireOpponent).map(deck => ({ deck })),
}

export default function OpponentDeckBrowser({ text }: { text: GameText }) {
  const [group, setGroup] = useState<OpponentGroup>(OPPONENT_GROUP.ADVENTURE)
  const [selectedId, setSelectedId] = useState<string>()
  const entries = OPPONENTS[group]
  const selected = entries.find(({ deck }) => deck.id === selectedId) ?? entries[0]
  const hero = selected && heroes.find(hero => hero.id === selected.deck.heroId)
  const act = text.adventure.routeAct.replace('{act}', String(ADVENTURE_FIRST_ACT))
  const hellfire = text.deckDifficulties[DECK_DIFFICULTY.HELLFIRE]
  const tabs = [
    { id: OPPONENT_GROUP.ADVENTURE, name: text.title.roguelike },
    { id: OPPONENT_GROUP.HELLFIRE, name: hellfire },
  ]
  const options = entries.map(({ deck, stage }) => {
    const heroName = text.decks[deck.id]?.heroName ?? text.heroes[deck.heroId].name
    const name = stage ? `${text.adventure[stage]} · ${heroName}` : deckName(deck, text)

    return { id: deck.id, name, art: <DeckHeroArt deck={deck} />, select: () => setSelectedId(deck.id) }
  })

  return <div className="opponent-decks">
    <header className="opponent-decks__heading">
      <h2 id="heading-opponent-decks">{text.title.opponentDecks}</h2>
      <form method="dialog"><button className="menu-button menu-button--compact">{text.title.back}</button></form>
    </header>
    <FilterTabs label={text.freeBattle.deckGroup} options={tabs} selected={group} onSelect={next => {
      if (next === group) return

      setGroup(next)
      setSelectedId(undefined)
    }} />
    <div className="opponent-decks__body">
      <DeckPicker key={group} options={options} currentId={selected?.deck.id} text={text} />
      {selected && hero && <DeckSidebar key={selected.deck.id} deck={selected.deck} text={text} showPower
        sideLabel={selected.stage ? `${act} · ${text.adventure[selected.stage]}` : hellfire}
        deckDetails={<span>
          {text.adventure.deckCount.replace('{count}', String(deckSize(selected.deck.cards)))}
          {' · '}{text.adventure.playerHealth.replace('{health}', String(battleHeroHealth(hero, selected.deck)))}
        </span>} />}
    </div>
  </div>
}
