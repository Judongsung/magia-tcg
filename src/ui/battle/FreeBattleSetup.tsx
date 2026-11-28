import { useState } from 'react'
import { FACTION_ORDER } from '../../constants/factions.ts'
import { loadDeckLibrary, saveUserDeck, saveUserDeckOrder } from '../../data/decks/edits.ts'
import { heroes } from '../../data/heroes/index.ts'
import type { BattleDecks, UserDeck } from '../../game/decks/definition.ts'
import { createUserDeck, isUserDeck } from '../../game/decks/userDeck.ts'
import { moveUserDeck } from '../../game/decks/userDeckOrder.ts'
import type { GameText } from '../../locales/types.ts'
import { DeckPortrait } from '../decks/DeckPortrait.tsx'
import { DeckEditor } from '../decks/DeckEditor.tsx'
import { DeckSidebar } from '../decks/DeckSidebar.tsx'
import { DeckPicker } from '../decks/DeckPicker.tsx'
import { DeckHeroArt } from '../decks/DeckHeroArt.tsx'
import { HeroPowerDetails } from '../decks/HeroPowerDetails.tsx'
import { FilterTabs } from '../shared/FilterTabs.tsx'
import { deckName } from '../decks/deckName.ts'
import './free-battle.css'

const sides = ['player', 'opponent'] as const
type Side = typeof sides[number]

function factionRank(faction: string) {
  const index = FACTION_ORDER.indexOf(faction)
  return index < 0 ? FACTION_ORDER.length : index
}

const heroChoices = [...heroes].sort((a, b) => factionRank(a.faction) - factionRank(b.faction))

export function FreeBattleSetup({ text, onBack, onPreview }: { text: GameText; onBack: () => void; onPreview: (decks: BattleDecks, fromOpening: boolean) => void }) {
  const labels = text.freeBattle
  const [{ library, loadFailed }, setLibrary] = useState(() =>
    loadDeckLibrary(deck => labels.editedDeckName.replace('{name}', deckName(deck, text))))
  const playerDecks = library.filter(deck => isUserDeck(deck) || (deck.official && !deck.retiredOfficial))
  const opponentDecks = library.filter(deck => deck.aiOpponent || deck.systemOpponent)
  const [chosenId, setChosenId] = useState(() => ({
    player: playerDecks[0]?.id,
    opponent: (opponentDecks.find(deck => deck.id !== playerDecks[0]?.id) ?? opponentDecks[0])?.id,
  }))
  const chosen = {
    player: playerDecks.find(deck => deck.id === chosenId.player),
    opponent: opponentDecks.find(deck => deck.id === chosenId.opponent),
  }
  const [side, setSide] = useState<Side>('player')
  const [screen, setScreen] = useState<'match' | 'pick' | 'hero'>('match')
  const [draft, setDraft] = useState<UserDeck | null>(null)
  const [group, setGroup] = useState<'preset' | 'user'>('preset')
  const [orderError, setOrderError] = useState(false)
  const picking = screen === 'pick'
  const current = chosen[side]
  const eligibleDecks = side === 'player' ? playerDecks : opponentDecks
  const options = group === 'user' ? eligibleDecks.filter(isUserDeck) : eligibleDecks.filter(deck => !isUserDeck(deck))
    .sort((a, b) => factionRank(a.faction) - factionRank(b.faction))

  function reorderDecks(from: string, to: string) {
    const ordered = moveUserDeck(library.filter(isUserDeck), from, to)

    try {
      saveUserDeckOrder(ordered)
      setLibrary(previous => ({ ...previous, library: [...previous.library.filter(deck => !isUserDeck(deck)), ...ordered] }))
      setOrderError(false)
    } catch (error) {
      console.error('Could not save deck order', error)
      setOrderError(true)
    }
  }

  if (draft) {
    return <DeckEditor deck={draft} sideLabel={labels[side]} text={text} onBack={() => setDraft(null)}
      onSave={edited => {
        saveUserDeck(edited)
        setLibrary(previous => ({
          ...previous,
          library: previous.library.some(deck => deck.id === edited.id)
            ? previous.library.map(deck => deck.id === edited.id ? edited : deck)
            : [...previous.library, edited],
        }))
        setChosenId(previous => ({ ...previous, [side]: edited.id }))
        setDraft(null)
        setGroup('user')
        setScreen('pick')
      }} />
  }

  return (
    <section className="free-battle">
      <div className="free-battle__match">
        <h2 id="heading-freeBattle">{text.title.freeBattle}</h2>
        {loadFailed && <p role="status">{labels.loadError}</p>}
        {orderError && <p role="status">{labels.saveError}</p>}
        {screen === 'hero' ? <>
          <h3 className="free-battle__picker-title">{labels.chooseHero}</h3>
          <DeckPicker key="heroes" text={text} options={heroChoices.map(hero => ({
            id: hero.id,
            name: `${text.catalog.factions[hero.faction]} · ${text.heroes[hero.id].name}`,
            art: <DeckHeroArt deck={{ heroId: hero.id }} />,
            preview: <HeroPowerDetails heroId={hero.id} text={text} />,
            select: () => setDraft(createUserDeck(hero, labels.newDeckName.replace('{hero}', text.heroes[hero.id].name))),
          }))} />
        </> : picking && current ? <>
          <h3 className="free-battle__picker-title">{labels[side]} · {labels.change}</h3>
          <FilterTabs<'preset' | 'user'> label={labels.deckGroup} selected={group} onSelect={setGroup}
            options={[{ id: 'preset', name: labels.presets }, { id: 'user', name: labels.userDecks }]} />
          <DeckPicker key={group} currentId={current.id} text={text} onAdd={group === 'user' ? () => setScreen('hero') : undefined}
            onReorder={group === 'user' && options.length > 1 ? reorderDecks : undefined}
            options={options.map(deck => ({
              id: deck.id, name: deckName(deck, text), art: <DeckHeroArt deck={deck} />,
              preview: <HeroPowerDetails heroId={deck.heroId} text={text} />,
              select: () => setChosenId(previous => ({ ...previous, [side]: deck.id })),
            }))} />
        </> : chosen.player && chosen.opponent ? (
          <div className="free-battle__portraits">
            {sides.map(slot => chosen[slot] && (
              <DeckPortrait key={slot} deck={chosen[slot]} text={text} sideLabel={labels[slot]}
                selected={side === slot} onInspect={() => setSide(slot)} />
            ))}
            <span className="free-battle__versus" aria-hidden="true">{labels.versus}</span>
          </div>
        ) : <p>{labels.noDecks}</p>}
        {screen === 'match' && <button className="menu-button free-battle__start" type="button" disabled={!chosen.player || !chosen.opponent}
          onClick={() => { if (chosen.player && chosen.opponent) onPreview([chosen.player, chosen.opponent], true) }}>
          {text.battle.startFromOpening}
        </button>}
      </div>
      <div className="free-battle__rail" data-preview={screen === 'match'}>
        {current && <DeckSidebar key={`${side}-${current.id}`} deck={current} sideLabel={labels[side]} text={text} showPower={screen !== 'hero'} />}
        {screen === 'match' && <button className="menu-button" type="button" disabled={!chosen.player || !chosen.opponent}
            onClick={() => { if (chosen.player && chosen.opponent) onPreview([chosen.player, chosen.opponent], false) }}>
          {text.battle.preview}
        </button>}
        {screen !== 'match' ? (
          <button type="button" className="menu-button" disabled={!picking || group !== 'user' || !current || !isUserDeck(current)}
            onClick={() => { if (picking && current && isUserDeck(current)) setDraft(current) }}>{labels.edit}</button>
        ) : (
          <button type="button" className="menu-button" disabled={!current} onClick={() => {
            setGroup(current && isUserDeck(current) ? 'user' : 'preset')
            setScreen('pick')
          }}>
            {labels.change}
          </button>
        )}
        <button type="button" className="menu-button" onClick={screen === 'hero' ? () => setScreen('pick') : picking ? () => setScreen('match') : onBack}>
          {text.title.previous}
        </button>
      </div>
    </section>
  )
}
