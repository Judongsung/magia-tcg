import { useId, useMemo, useRef, useState } from 'react'
import { DECK_DIFFICULTY, DECK_SELECTION_KEY } from '../../constants/decks.ts'
import { cardsById } from '../../game/cards/registry.ts'
import { findHero } from '../../game/heroes/registry.ts'
import { factionOrder, playableHeroesByFaction, workshopHeroesByFaction } from '../shared/factionOrder.ts'
import { deleteUserDeck, loadDeckLibrary, saveUserDeck, saveUserDeckOrder } from '../../storage/decks/edits.ts'
import { loadDeckSelection, saveDeckSelection, type DeckSelection } from '../../storage/decks/selection.ts'
import { loadIncludedWorkshopCards, type IncludedWorkshopCards } from '../../workshop/includedCards.ts'
import { HeroPicker } from '../heroes/HeroPicker.tsx'
import type { BattleDecks, DeckDefinition, UserDeck } from '../../game/decks/definition.ts'
import { createUserDeck, isUserDeck } from '../../game/decks/userDeck.ts'
import { isBattleDeckReady } from '../../game/decks/rules.ts'
import { moveUserDeck } from '../../game/decks/userDeckOrder.ts'
import type { GameText } from '../../locales/types.ts'
import { DeckPortrait } from './portrait/DeckPortrait.tsx'
import { DeckEditor } from './editor/DeckEditor.tsx'
import { DeckSidebar } from './sidebar/DeckSidebar.tsx'
import { DeckPicker } from './picker/DeckPicker.tsx'
import { DeckHeroArt } from './portrait/DeckHeroArt.tsx'
import { HeroPowerDetails } from './portrait/HeroPowerDetails.tsx'
import { FilterTabs } from '../shared/FilterTabs.tsx'
import { TitlePanel } from '../title/TitlePanel.tsx'
import { deckName } from '../decks/deckName.ts'
import './free-battle.css'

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
  const battleCards = useMemo(() => loadIncludedWorkshopCards(baseText), [baseText])
  const workshopCardIds = useMemo(() => new Set(battleCards.customCards.map(card => card.id)), [battleCards])
  const definitions = useMemo(() => {
    const merged = new Map(cardsById)

    for (const card of battleCards.customCards) merged.set(card.id, card)

    return merged
  }, [battleCards])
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
  const [checkedIds, setCheckedIds] = useState<ReadonlySet<string> | null>(null)
  const [listPreviewId, setListPreviewId] = useState<string>()
  const [deleteError, setDeleteError] = useState(false)
  const deleteDialog = useRef<HTMLDialogElement>(null)
  const cancelDelete = useRef<HTMLButtonElement>(null)
  const deleteTitleId = useId()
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
  const editingList = checkedIds !== null
  const checkedDecks = checkedIds ? options.filter(isUserDeck).filter(deck => checkedIds.has(deck.id)) : []
  const inspected = editingList
    ? options.find(deck => deck.id === listPreviewId) ?? options.find(deck => deck.id === current?.id) ?? options[0]
    : current
  const inspectedHero = editingList ? findHero(inspected?.heroId) : currentHero

  function rememberSelection(ids: DeckSelection) {
    try {
      saveDeckSelection(ids, selectionKey)
      setSelection({ ids, storageFailed: false })
    } catch (error) {
      console.error('Could not save deck selection', error)
      setSelection({ ids, storageFailed: true })
    }
  }

  function selectDeck(id: string) {
    rememberSelection({ player: player?.id, opponent: opponent?.id, [side]: id })
  }

  function toggleDeckCheck(id: string) {
    const next = new Set(checkedIds)

    if (next.has(id)) next.delete(id)
    else next.add(id)
    setCheckedIds(next)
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

  function deleteCheckedDecks() {
    const removed = new Set<string>()

    for (const deck of checkedDecks) {
      try {
        deleteUserDeck(deck)
        removed.add(deck.id)
      } catch (error) {
        console.error('Could not delete user deck', deck.id, error)
      }
    }
    deleteDialog.current?.close()
    setDeleteError(removed.size !== checkedDecks.length)
    if (!removed.size) return

    const remains = (deck: DeckDefinition) => !removed.has(deck.id)
    const remainingLibrary = library.filter(remains)
    const activeIndex = options.findIndex(deck => deck.id === current?.id)
    const replacement = options.slice(activeIndex + 1).find(remains) ?? options.slice(0, activeIndex).findLast(remains)
    const ids: DeckSelection = {
      player: player && remains(player) ? player.id : undefined,
      opponent: opponent && remains(opponent) ? opponent.id : undefined,
    }

    setLibrary(previous => ({ ...previous, library: previous.library.filter(remains) }))
    if (!options.some(remains)) {
      setCheckedIds(null)
      setGroup(presetTabs[0].id)
    } else {
      setCheckedIds(new Set(checkedDecks.filter(remains).map(deck => deck.id)))
    }
    if (current && !remains(current)) ids[side] = replacement?.id
    rememberSelection(ids)

    try {
      saveUserDeckOrder(remainingLibrary.filter(isUserDeck))
      setOrderError(false)
      for (const key of Object.values(DECK_SELECTION_KEY)) {
        if (key === selectionKey) continue

        const saved = loadDeckSelection(key)
        const next = {
          player: saved.player && removed.has(saved.player) ? undefined : saved.player,
          opponent: saved.opponent && removed.has(saved.opponent) ? undefined : saved.opponent,
        }

        if (next.player !== saved.player || next.opponent !== saved.opponent) saveDeckSelection(next, key)
      }
    } catch (error) {
      console.error('Could not update saved deck references', error)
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
        {deleteError && <p role="alert">{labels.deleteError}</p>}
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
          <div className="free-battle__deck-picker">
            <div className="free-battle__picker-tabs">
              <FilterTabs<DeckGroup> label={labels.deckGroup} selected={group} onSelect={next => {
                if (next !== group) setCheckedIds(null)
                setGroup(next)
              }} options={tabs} />
              {editingList ? <span className="free-battle__reorder-label">{labels.reorder}</span>
                : choosingUserDeck && <button type="button" className="menu-button menu-button--compact"
                  disabled={!options.length} onClick={() => {
                    setDeleteError(false)
                    setListPreviewId(undefined)
                    setCheckedIds(new Set())
                  }}>{labels.editDeckList}</button>}
            </div>
            <DeckPicker scrollKey={`${group}-${editingList}`} currentId={inspected?.id} text={text}
              onAdd={choosingUserDeck && !editingList ? () => setScreen(SETUP_VIEW.HERO) : undefined}
              checklist={checkedIds ? { checkedIds, toggle: toggleDeckCheck } : undefined}
              onReorder={editingList && options.length > 1 ? reorderDecks : undefined}
              options={options.map(deck => ({
                id: deck.id, name: deckName(deck, text), art: <DeckHeroArt deck={deck} />,
                preview: !editingList && text.heroes[deck.heroId] && <HeroPowerDetails heroId={deck.heroId} text={text} />,
                select: () => editingList ? setListPreviewId(deck.id) : selectDeck(deck.id),
              }))} />
          </div>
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
        {inspected && <DeckSidebar key={`${side}-${inspected.id}`} deck={inspected} sideLabel={labels[side]} text={text} definitions={definitions}
          showPower={screen !== SETUP_VIEW.HERO && !!inspectedHero}
          deckDescription={pickingChallenge ? text.decks[inspected.id]?.playstyle : undefined}
          hideCards={pickingChallenge || inspected.difficulty === DECK_DIFFICULTY.HELLFIRE} />}
        {inspected && !inspectedHero && picking && <p className="free-battle__deck-notice" role="status">{labels.unavailableDeckHero}</p>}
        {editingList ? (
          <button type="button" className="menu-button" disabled={!checkedDecks.length} onClick={() => {
            deleteDialog.current?.showModal()
            cancelDelete.current?.focus()
          }}>{labels.deleteSelectedDecks.replace('{count}', String(checkedDecks.length))}</button>
        ) : !matching ? (
          <button type="button" className="menu-button" disabled={!editable}
            onClick={() => { if (editable) setDraft(current) }}>{labels.edit}</button>
        ) : (
          <button type="button" className="menu-button" disabled={!matchDecks} onClick={() => { if (matchDecks) onStart(matchDecks, battleCards) }}>
            {labels.startMatch}
          </button>
        )}
        <button type="button" className="menu-button" disabled={matching}
          onClick={() => {
            if (editingList) setCheckedIds(null)
            else setScreen(picking ? SETUP_VIEW.MATCH : SETUP_VIEW.PICK)
          }}>
          {editingList ? labels.done : text.title.previous}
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
    <TitlePanel role="alertdialog" aria-labelledby={deleteTitleId} ref={deleteDialog}
      onClose={event => event.stopPropagation()}>
      <h2 id={deleteTitleId}>{labels.confirmDeleteDecks}</h2>
      <ul className="free-battle__delete-list">
        {checkedDecks.map(deck => <li key={deck.id}>{deckName(deck, text)}</li>)}
      </ul>
      <form method="dialog" className="title-panel__actions title-panel__actions--row">
        <button type="button" className="menu-button" onClick={deleteCheckedDecks}>{text.title.deleteSavedDataConfirm}</button>
        <button type="submit" className="menu-button" ref={cancelDelete}>{text.title.cancel}</button>
      </form>
    </TitlePanel>
  </>
}
