import { useState } from 'react'
import { DECK_DIFFICULTY, DECK_SELECTION_KEY } from '../../constants/decks.ts'
import { cardsById } from '../../data/cards/index.ts'
import { findHero } from '../../data/heroes/index.ts'
import { factionOrder, playableHeroesByFaction, workshopHeroesByFaction } from '../shared/factionOrder.ts'
import { loadDeckLibrary, saveUserDeck, saveUserDeckOrder } from '../../data/decks/edits.ts'
import { loadDeckSelection, saveDeckSelection, type DeckSelection } from '../../data/decks/selection.ts'
import { loadIncludedWorkshopCards, type IncludedWorkshopCards } from '../../data/workshop/includedCards.ts'
import { HeroPicker } from '../heroes/HeroPicker.tsx'
import type { BattleDecks, DeckDefinition, UserDeck } from '../../game/decks/definition.ts'
import { createUserDeck, isUserDeck } from '../../game/decks/userDeck.ts'
import { isBattleDeckReady } from '../../game/decks/rules.ts'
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
import '../free-battle/free-battle.css'

const DECK_SIDE = {
  PLAYER: 'player',
  OPPONENT: 'opponent',
} as const

const DECK_GROUP = {
  CHALLENGE: 'challenge',
  PRESET: 'preset',
  USER: 'user',
} as const

const HERO_GROUP = { OFFICIAL: 'official', WORKSHOP: 'workshop' } as const
type HeroGroup = (typeof HERO_GROUP)[keyof typeof HERO_GROUP]

const SETUP_VIEW = {
  MATCH: 'match',
  PICK: 'pick',
  HERO: 'hero',
} as const

const DECK_SIDES = [DECK_SIDE.PLAYER, DECK_SIDE.OPPONENT] as const
type Side = typeof DECK_SIDES[number]
type DeckGroup = (typeof DECK_GROUP)[keyof typeof DECK_GROUP] | DeckDefinition['difficulty']

export function BattleSetup({ text: baseText, heading, challengeOpponents, initialSelection, onBackToTitle, onStart }: {
  text: GameText; onBackToTitle: () => void
  heading: string
  challengeOpponents?: readonly DeckDefinition[]
  initialSelection?: DeckSelection
  onStart: (decks: BattleDecks, cards: IncludedWorkshopCards) => void
}) {
  const [battleCards] = useState(() => loadIncludedWorkshopCards(baseText))
  const [workshopCardIds] = useState(() => new Set(battleCards.customCards.map(card => card.id)))
  const [definitions] = useState(() => {
    const merged = new Map(cardsById)

    for (const card of battleCards.customCards) merged.set(card.id, card)

    return merged
  })
  const text = battleCards.text
  const labels = text.freeBattle
  const [{ library, loadFailed }, setLibrary] = useState(() =>
    loadDeckLibrary(deck => labels.editedDeckName.replace('{name}', deckName(deck, text))))
  const playerDecks = library.filter(deck => {
    const hero = findHero(deck.heroId)

    return !hero?.opponentOnly && (isUserDeck(deck) || (hero && deck.official && !deck.retiredOfficial))
  })
  const opponentDecks = challengeOpponents ?? library.filter(deck => deck.aiOpponent)
  const selectionKey = challengeOpponents ? DECK_SELECTION_KEY.CHALLENGE : DECK_SELECTION_KEY.FREE_BATTLE
  const [selection, setSelection] = useState<{ ids: DeckSelection; storageFailed: boolean }>(() => {
    if (initialSelection) return { ids: initialSelection, storageFailed: false }

    try {
      return { ids: loadDeckSelection(selectionKey), storageFailed: false }
    } catch (error) {
      console.error('Could not load deck selection', error)

      return { ids: {}, storageFailed: true }
    }
  })
  const player = playerDecks.find(deck => deck.id === selection.ids.player) ?? playerDecks[0]
  const opponent = opponentDecks.find(deck => deck.id === selection.ids.opponent)
    ?? opponentDecks.find(deck => deck.playerPresetId && deck.playerPresetId === selection.ids.opponent)
    ?? opponentDecks.find(deck => deck.id !== player?.id && deck.playerPresetId !== player?.id) ?? opponentDecks[0]
  const chosen = { player, opponent }
  const playerHero = findHero(player?.heroId)
  const opponentHero = findHero(opponent?.heroId)
  const matchDecks: BattleDecks | undefined = player && opponent && playerHero && opponentHero
    && isBattleDeckReady(player, definitions)
    && isBattleDeckReady(opponent, definitions, true)
    ? [player, opponent] : undefined
  const [side, setSide] = useState<Side>(DECK_SIDE.PLAYER)
  const [screen, setScreen] = useState<(typeof SETUP_VIEW)[keyof typeof SETUP_VIEW]>(SETUP_VIEW.MATCH)
  const [draft, setDraft] = useState<UserDeck | null>(null)
  const [group, setGroup] = useState<DeckGroup>(DECK_GROUP.PRESET)
  const [heroGroup, setHeroGroup] = useState<HeroGroup>(HERO_GROUP.OFFICIAL)
  const [orderError, setOrderError] = useState(false)
  const matching = screen === SETUP_VIEW.MATCH
  const picking = screen === SETUP_VIEW.PICK
  const current = chosen[side]
  const currentHero = side === DECK_SIDE.PLAYER ? playerHero : opponentHero
  const eligibleDecks = side === DECK_SIDE.PLAYER ? playerDecks : opponentDecks
  const choosingUserDeck = group === DECK_GROUP.USER
  const pickingChallenge = side === DECK_SIDE.OPPONENT && challengeOpponents !== undefined
  const editable = picking && choosingUserDeck && current && currentHero && !currentHero.opponentOnly && isUserDeck(current)
  const heroOptions = heroGroup === HERO_GROUP.OFFICIAL ? playableHeroesByFaction : workshopHeroesByFaction()
  const options = pickingChallenge ? opponentDecks : choosingUserDeck ? eligibleDecks.filter(isUserDeck) : eligibleDecks
    .filter(deck => !isUserDeck(deck) && (group === DECK_GROUP.PRESET || deck.difficulty === group))
    .sort(factionOrder)
  const presetTabs = side === DECK_SIDE.PLAYER ? [{ id: DECK_GROUP.PRESET, name: labels.presets }]
    : Object.values(DECK_DIFFICULTY).map(id => ({ id, name: text.deckDifficulties[id] }))
  const tabs = pickingChallenge ? [{ id: DECK_GROUP.CHALLENGE, name: text.title.challenge }]
    : [...presetTabs, { id: DECK_GROUP.USER, name: labels.userDecks }]

  function selectDeck(id: string) {
    const ids = { player: player?.id, opponent: opponent?.id, [side]: id }

    try {
      saveDeckSelection(ids, selectionKey)
      setSelection({ ids, storageFailed: false })
    } catch (error) {
      console.error('Could not save deck selection', error)
      setSelection({ ids, storageFailed: true })
    }
  }

  function openDeckPicker(slot: Side, deck: DeckDefinition) {
    const group = slot === DECK_SIDE.PLAYER ? DECK_GROUP.PRESET : challengeOpponents ? DECK_GROUP.CHALLENGE : deck.difficulty

    setSide(slot)
    setGroup(isUserDeck(deck) ? DECK_GROUP.USER : group)
    setScreen(SETUP_VIEW.PICK)
  }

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

  function saveDeck(edited: UserDeck) {
    saveUserDeck(edited, definitions)
    setLibrary(previous => ({
      ...previous,
      library: previous.library.some(deck => deck.id === edited.id)
        ? previous.library.map(deck => deck.id === edited.id ? edited : deck)
        : [...previous.library, edited],
    }))
    selectDeck(edited.id)
    setDraft(null)
    setGroup(DECK_GROUP.USER)
    setScreen(SETUP_VIEW.PICK)
  }

  const setup = (
    <section className="free-battle">
      <div className="free-battle__match">
        <h2 id="heading-freeBattle">{heading}</h2>
        {battleCards.loadFailed && <p role="status">{text.workshop.readError}</p>}
        {loadFailed && <p role="status">{labels.loadError}</p>}
        {orderError && <p role="status">{labels.saveError}</p>}
        {selection.storageFailed && <p role="status">{labels.selectionError}</p>}
        {screen === SETUP_VIEW.HERO ? <>
          <h3 className="free-battle__picker-title">{labels.chooseHero}</h3>
          <FilterTabs<HeroGroup> label={labels.chooseHero} selected={heroGroup} onSelect={setHeroGroup}
            options={[{ id: HERO_GROUP.OFFICIAL, name: labels.official }, { id: HERO_GROUP.WORKSHOP, name: text.title.workshop }]} />
          {heroOptions.length ? <HeroPicker key={heroGroup} options={heroOptions} text={text} previewPower onSelect={hero =>
            setDraft(createUserDeck(hero, labels.newDeckName.replace('{hero}', text.heroes[hero.id].name)))} />
            : <p role="status">{labels.noWorkshopHeroes}</p>}
        </> : picking && current ? <>
          <h3 className="free-battle__picker-title">{labels[side]} · {labels.selectDeck}</h3>
          <FilterTabs<DeckGroup> label={labels.deckGroup} selected={group} onSelect={setGroup}
            options={tabs} />
          <DeckPicker key={group} currentId={current.id} text={text} onAdd={choosingUserDeck ? () => setScreen(SETUP_VIEW.HERO) : undefined}
            onReorder={choosingUserDeck && options.length > 1 ? reorderDecks : undefined}
            options={options.map(deck => ({
              id: deck.id, name: deckName(deck, text), art: <DeckHeroArt deck={deck} />,
              preview: text.heroes[deck.heroId] && <HeroPowerDetails heroId={deck.heroId} text={text} />,
              select: () => selectDeck(deck.id),
            }))} />
        </> : chosen.player && chosen.opponent ? (
          <div className="free-battle__portraits">
            {DECK_SIDES.map(slot => {
              const deck = chosen[slot]

              if (!deck) return null

              return <DeckPortrait key={slot} deck={deck} text={text} sideLabel={labels[slot]}
                selected={side === slot} onInspect={() => setSide(slot)}>
                <button type="button" className="menu-button free-battle__deck-choice"
                  aria-label={`${labels[slot]} · ${labels.selectDeck}`} onClick={() => openDeckPicker(slot, deck)}>
                  {labels.selectDeck}
                </button>
              </DeckPortrait>
            })}
            <span className="free-battle__versus" aria-hidden="true">{labels.versus}</span>
          </div>
        ) : <p>{labels.noDecks}</p>}
        {matching && player && opponent && !matchDecks && <p className="free-battle__deck-notice" role="status">
          {playerHero && opponentHero ? labels.incompleteDecks : labels.unavailableDeckHero}
        </p>}
      </div>
      <div className="free-battle__rail">
        {current && <DeckSidebar key={`${side}-${current.id}`} deck={current} sideLabel={labels[side]} text={text} definitions={definitions}
          showPower={screen !== SETUP_VIEW.HERO && !!currentHero}
          deckDescription={pickingChallenge ? text.decks[current.id]?.playstyle : undefined}
          hideCards={pickingChallenge || current.difficulty === DECK_DIFFICULTY.HELLFIRE} />}
        {current && !currentHero && picking && <p className="free-battle__deck-notice" role="status">{labels.unavailableDeckHero}</p>}
        {!matching ? (
          <button type="button" className="menu-button" disabled={!editable}
            onClick={() => { if (editable) setDraft(current) }}>{labels.edit}</button>
        ) : (
          <button type="button" className="menu-button" disabled={!matchDecks} onClick={() => { if (matchDecks) onStart(matchDecks, battleCards) }}>
            {labels.startMatch}
          </button>
        )}
        <button type="button" className="menu-button" disabled={matching}
          onClick={() => setScreen(picking ? SETUP_VIEW.MATCH : SETUP_VIEW.PICK)}>
          {text.title.previous}
        </button>
      </div>
    </section>
  )

  return <>
    <div className="free-battle__toolbar">
      <button className="menu-button menu-button--compact" type="button" onClick={onBackToTitle}>{text.title.back}</button>
    </div>
    <div className="free-battle__surface title-panel">
      {draft ? <DeckEditor deck={draft} sideLabel={labels[side]} text={text} definitions={definitions} workshopCardIds={workshopCardIds}
        onBack={() => setDraft(null)} onSave={saveDeck} /> : setup}
    </div>
  </>
}
